import type { SupabaseClient } from "@supabase/supabase-js";
import { SearchProfileSchema, type AtsConfig, type AtsKind, type SearchProfile } from "../shared/jobs.js";
import { ADAPTERS } from "../server/ats.js";
import { adzuna, jsearch, jsearchCompanies, type SourcedJob } from "../server/aggregators.js";
import { triage } from "../server/triage.js";
import { adminClient, ownerUserId } from "../server/admin.js";
import { json, requireUser, secretMatches } from "../server/http.js";
import { scoreFit } from "../server/score.js";
import { addNotices, runNotices, tryNotify } from "../server/notify.js";
import { jobsNotice } from "../shared/notices.js";
import { fillDescriptions } from "../server/linkedinEmail.js";
import { SAVED_VIA } from "../shared/linkedinEmail.js";
import { keepPay, listedPay, reasonTunesScoring } from "../shared/jobs-util.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const config = { maxDuration: 300 };

/** Roles older than this (posted date, else date found) are skipped on the way in and deleted if not in the pipeline. */
const MAX_AGE_DAYS = 21;
/** Cap on full (Opus) scores per run; triage decides which held roles get them. */
const MAX_SCORES_PER_RUN = 12;
/** Held roles need at least this triage score to get a full score. */
const MIN_TRIAGE_FOR_SCORE = 5;
/** Cap on JSearch requests per run (free tier: 200 a month). */
const JSEARCH_QUERIES = Number(process.env.JSEARCH_QUERIES_PER_RUN ?? 3);
/**
 * Watchlist companies without a readable job board, or whose board keeps refusing us, are searched by name
 * on JSearch, this many a run, oldest-searched first. 3 title searches + 2 company searches a day is about 150 of the 200 free monthly requests.
 */
const JSEARCH_COMPANY_QUERIES = Number(process.env.JSEARCH_COMPANY_QUERIES_PER_RUN ?? 2);
/** A board not read for this long (at least one daily scan failed) counts as refusing us. */
const BOARD_STALE_MS = 36 * 3_600_000;
const SCORE_CONCURRENCY = 4;
/** Stop starting new scores after this long, so the run finishes inside maxDuration. */
const SCORE_DEADLINE_MS = 230_000;
/** Stop starting description lookups after this long, to leave time for scoring. */
const LOOKUP_DEADLINE_MS = 130_000;

type RunStats = {
  companies_scanned: number;
  found: number;
  added: number;
  duplicates: number;
  too_old: number;
  scored: number;
  triaged: number;
  released: number;
  pruned: number;
  sources: Record<string, number>;
  errors: string[];
};

/**
 * The automated job feed. Vercel Cron calls GET daily (see vercel.json); the app's "Run now" calls POST.
 * 1. Deletes roles older than 21 days that were not added to the pipeline.
 * 2. Scans watchlist and suggested companies' job boards, plus job-site APIs (JSearch, Adzuna) when keys are set.
 * 3. Holds back roles never seen before (same company + title from any source counts as seen).
 * 4. Triages held roles cheaply, then fully scores the most promising.
 * 5. Releases the best few (daily limit in Preferences) into the review queue.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secretMatches(request.headers.get("authorization"), secret && `Bearer ${secret}`)) return json(401, { error: "Bad cron secret." });
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  try {
    return json(200, await runFeed(db, await ownerUserId(db), "schedule"));
  } catch (err) {
    return json(500, { error: (err as Error).message });
  }
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  try {
    return json(200, await runFeed(db, user.id, "manual"));
  } catch (err) {
    return json((err as { status?: number }).status ?? 500, { error: (err as Error).message });
  }
}

async function runFeed(db: SupabaseClient, userId: string, trigger: "schedule" | "manual") {
  const started = Date.now();

  // One run at a time: a run started in the last 5 minutes that has not finished blocks another.
  const { data: running } = await db
    .from("feed_runs")
    .select("id")
    .eq("user_id", userId)
    .is("finished_at", null)
    .gt("started_at", new Date(started - 5 * 60_000).toISOString())
    .limit(1);
  if (running?.length) throw Object.assign(new Error("A feed run is already in progress. Give it a few minutes."), { status: 409 });

  const { data: run, error: runErr } = await db.from("feed_runs").insert({ user_id: userId, trigger }).select("id").single();
  if (runErr) throw new Error(runErr.message.includes("feed_runs") ? "Run the job feed migration in Supabase first." : runErr.message);

  const stats: RunStats = {
    companies_scanned: 0,
    found: 0,
    added: 0,
    duplicates: 0,
    too_old: 0,
    scored: 0,
    triaged: 0,
    released: 0,
    pruned: 0,
    sources: {},
    errors: [],
  };
  try {
    // 1. Clean up.
    const pruned = await db.rpc("ch_prune_stale_matches", { p_user: userId, p_days: MAX_AGE_DAYS });
    if (pruned.error) stats.errors.push(`Cleanup: ${pruned.error.message}`);
    else stats.pruned = pruned.data as number;

    const { data: profileRow } = await db.from("search_profile").select("*").eq("user_id", userId).maybeSingle();
    const parsed = SearchProfileSchema.safeParse(profileRow ?? {});
    const profile = parsed.success && parsed.data.target_titles.length && parsed.data.locations.length ? parsed.data : null;
    if (!profile) stats.errors.push("Set target titles and locations in Preferences. Job-site search and scoring are skipped until then.");

    // 2-3. Scan and ingest (held back).
    // Boards and job-site APIs don't share limits, so scan them side by side.
    await Promise.all([scanWatchlist(db, userId, stats), profile ? scanJobSites(db, userId, profile, stats) : null]);

    // 4-5. Triage, score, release.
    if (profile && !process.env.ANTHROPIC_API_KEY) stats.errors.push("Scoring skipped: ANTHROPIC_API_KEY is not set.");
    else if (profile) {
      await triageHeld(db, userId, profile, stats);
      await fillDescriptions(db, userId, MIN_TRIAGE_FOR_SCORE, started + LOOKUP_DEADLINE_MS).catch((err: Error) =>
        stats.errors.push(`Looking up LinkedIn roles: ${err.message}`),
      );
      await scoreBest(db, userId, profile, stats, started);
      const limits = { daily: (profileRow?.daily_new_limit as number | undefined) ?? 5, min: (profileRow?.release_min_score as number | undefined) ?? 6 };
      await release(db, userId, limits, stats, run.id);
      const failed = await tryNotify(() => runNotices(db, userId));
      if (failed) stats.errors.push(failed);
    }
  } catch (err) {
    stats.errors.push((err as Error).message);
  }

  await db
    .from("feed_runs")
    .update({ ...stats, errors: stats.errors, finished_at: new Date().toISOString() })
    .eq("id", run.id);
  return stats;
}

async function scanWatchlist(db: SupabaseClient, userId: string, stats: RunStats) {
  const { data: companies, error } = await db
    .from("companies")
    .select("id, name, ats, ats_config")
    .eq("user_id", userId)
    .eq("watchlist", true)
    .in("ats", ["greenhouse", "lever", "ashby", "workday"]);
  if (error) throw new Error(error.message);
  const targets = (companies ?? []).filter((c) => c.ats_config) as { id: string; name: string; ats: AtsKind; ats_config: AtsConfig }[];

  // Other boards run a few at a time. Workday rate-limits hard (all its tenants share
  // one limit for our address), so Workday boards run one after another with a pause.
  const queue = targets.filter((c) => c.ats !== "workday");
  const workdayQueue = targets.filter((c) => c.ats === "workday");
  const lanes: { q: typeof targets; gap: number }[] = [
    ...Array.from({ length: Math.min(4, queue.length) }, () => ({ q: queue, gap: 0 })),
    ...(workdayQueue.length ? [{ q: workdayQueue, gap: 4000 }] : []),
  ];
  await Promise.all(
    lanes.map(async ({ q, gap }) => {
      for (let c = q.shift(), first = true; c; c = q.shift(), first = false) {
        if (gap && !first) await sleep(gap);
        try {
          const { jobs } = await ADAPTERS[c.ats](c.ats_config);
          stats.companies_scanned++;
          stats.found += jobs.length;
          await db.from("companies").update({ last_scanned_at: new Date().toISOString() }).eq("id", c.id);
          if (!jobs.length) continue;
          stats.sources[c.ats] = (stats.sources[c.ats] ?? 0) + jobs.length;
          await ingest(db, userId, jobs.map((j) => ({ ...j, company_id: c.id, company_name: c.name, source: c.ats })), stats);
        } catch (err) {
          stats.errors.push(`${c.name}: ${(err as Error).message}`);
        }
      }
    }),
  );
}

async function ingest(db: SupabaseClient, userId: string, rows: object[], stats: RunStats) {
  const { data, error } = await db.rpc("ch_ingest_matches", { p_user: userId, p_rows: rows, p_max_age_days: MAX_AGE_DAYS, p_status: "held" });
  if (error) throw new Error(error.message.includes("p_status") ? "Run the job feed v2 migration in Supabase first." : error.message);
  const r = data as { added: number; duplicates: number; too_old: number };
  stats.added += r.added;
  stats.duplicates += r.duplicates;
  stats.too_old += r.too_old;
}

/** Job-site APIs (each runs only when its key is set). */
async function scanJobSites(db: SupabaseClient, userId: string, profile: SearchProfile, stats: RunStats) {
  const sources: [string, () => Promise<SourcedJob[]>][] = [
    // Company searches share JSearch's one-request-a-second limit, so they run after the title searches.
    ["jsearch", () => inSequence([() => jsearch(profile, JSEARCH_QUERIES), () => searchUnboardedCompanies(db, userId, profile)])],
    ["adzuna", () => adzuna(profile)],
  ];
  await Promise.all(
    sources.map(async ([name, run]) => {
      try {
        const jobs = await run();
        if (!jobs.length) return;
        stats.found += jobs.length;
        stats.sources[name] = jobs.length;
        await ingest(db, userId, jobs, stats);
      } catch (err) {
        stats.errors.push(`${name === "jsearch" ? "JSearch" : "Adzuna"}: ${(err as Error).message}`);
        const partial = (err as { partial?: SourcedJob[] }).partial;
        if (partial?.length) {
          stats.found += partial.length;
          stats.sources[name] = partial.length;
          await ingest(db, userId, partial, stats).catch((e) => stats.errors.push(`${name}: ${(e as Error).message}`));
        }
      }
    }),
  );
}

/** Runs searches one after another; a failure in one keeps the others' results (as `partial`). */
async function inSequence(steps: (() => Promise<SourcedJob[]>)[]): Promise<SourcedJob[]> {
  const out: SourcedJob[] = [];
  const failures: string[] = [];
  for (const step of steps) {
    try {
      out.push(...(await step()));
    } catch (err) {
      failures.push((err as Error).message);
      out.push(...((err as { partial?: SourcedJob[] }).partial ?? []));
    }
  }
  if (failures.length) throw Object.assign(new Error(failures.join("; ")), { partial: out });
  return out;
}

/**
 * Watchlist companies with no readable job board, or whose board has stopped answering (Workday's bot check),
 * searched by name on the job sites (see jsearchCompanies).
 */
async function searchUnboardedCompanies(db: SupabaseClient, userId: string, profile: SearchProfile): Promise<SourcedJob[]> {
  if (!process.env.JSEARCH_API_KEY || JSEARCH_COMPANY_QUERIES <= 0) return [];
  const stale = `"${new Date(Date.now() - BOARD_STALE_MS).toISOString()}"`;
  const { data, error } = await db
    .from("companies")
    .select("id, name")
    .eq("user_id", userId)
    .eq("watchlist", true)
    .or(`ats.is.null,ats.eq.other,last_scanned_at.lt.${stale},and(last_scanned_at.is.null,created_at.lt.${stale})`)
    .order("last_scanned_at", { ascending: true, nullsFirst: true })
    .limit(JSEARCH_COMPANY_QUERIES);
  if (error) throw new Error(error.message);
  const companies = data ?? [];
  if (!companies.length) return [];
  const stamp = () =>
    db.from("companies").update({ last_scanned_at: new Date().toISOString() }).in("id", companies.map((c) => c.id));
  try {
    const jobs = await jsearchCompanies(profile, companies);
    await stamp();
    return jobs;
  } catch (err) {
    // Move on to the next companies tomorrow even if one search timed out.
    await stamp();
    throw err;
  }
}

async function recentDismissals(db: SupabaseClient, userId: string) {
  const { data } = await db
    .from("job_seen")
    .select("title, company_name, dismiss_reason")
    .eq("user_id", userId)
    .not("dismissed_at", "is", null)
    .order("dismissed_at", { ascending: false })
    .limit(30);
  return (data ?? [])
    .filter((d) => reasonTunesScoring(d.dismiss_reason as string | null))
    .slice(0, 20)
    .map((d) => ({ title: d.title ?? "", company: d.company_name ?? "", reason: d.dismiss_reason as string | null }));
}

/** Cheap first pass over every held role not yet triaged. */
async function triageHeld(db: SupabaseClient, userId: string, profile: SearchProfile, stats: RunStats) {
  const { data, error } = await db
    .from("job_matches")
    .select("id, title, company_name, location, comp_min, comp_max, description")
    .eq("user_id", userId)
    .eq("status", "held")
    .is("triage_score", null)
    .order("found_at", { ascending: false })
    .limit(120);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  for (let i = 0; i < rows.length; i += 40) {
    const batch = rows.slice(i, i + 40);
    try {
      const scores = await triage(
        profile,
        batch.map((r) => ({
          id: r.id,
          title: r.title,
          company: r.company_name,
          location: r.location,
          comp: r.comp_min || r.comp_max ? `$${Math.round((r.comp_min ?? r.comp_max) / 1000)}k-$${Math.round((r.comp_max ?? r.comp_min) / 1000)}k base` : null,
          snippet: r.description,
        })),
      );
      await Promise.all([...scores].map(([id, score]) => db.from("job_matches").update({ triage_score: score }).eq("id", id)));
      stats.triaged += scores.size;
    } catch (err) {
      stats.errors.push(`Triage: ${(err as Error).message}`);
      return;
    }
  }
}

/** Full scores: unscored roles already in the queue first, then the most promising held roles. */
async function scoreBest(db: SupabaseClient, userId: string, profile: SearchProfile, stats: RunStats, started: number) {
  const cols = "id, title, company_name, url, location, comp_min, comp_max, description";
  const [queued, held] = await Promise.all([
    db.from("job_matches").select(cols).eq("user_id", userId).eq("status", "new").is("fit_score", null).gt("description", "").limit(20),
    db
      .from("job_matches")
      .select(cols)
      .eq("user_id", userId)
      .eq("status", "held")
      .is("fit_score", null)
      .gte("triage_score", MIN_TRIAGE_FOR_SCORE)
      .gt("description", "")
      .order("triage_score", { ascending: false })
      .order("found_at", { ascending: false })
      .limit(MAX_SCORES_PER_RUN * 2),
  ]);
  if (queued.error || held.error) throw new Error((queued.error ?? held.error)!.message);
  const queue = [...(queued.data ?? []), ...(held.data ?? [])].filter((m) => (m.description?.length ?? 0) >= 40).slice(0, MAX_SCORES_PER_RUN);
  if (!queue.length) return;
  const dismissals = await recentDismissals(db, userId);

  let failures = 0;
  await Promise.all(
    Array.from({ length: Math.min(SCORE_CONCURRENCY, queue.length) }, async () => {
      for (let m = queue.shift(); m && Date.now() - started < SCORE_DEADLINE_MS; m = queue.shift()) {
        try {
          const { fit } = await scoreFit({
            profile,
            dismissals,
            posting: {
              title: m.title,
              company: m.company_name,
              url: m.url ?? undefined,
              location: m.location ?? undefined,
              pay: listedPay(m),
              description: m.description!.slice(0, 60000),
            },
          });
          const { error: upErr } = await db
            .from("job_matches")
            .update({ fit_score: fit.fit_score, fit_summary: fit.headline, fit_detail: fit, ...keepPay(fit.parsed, m) })
            .eq("id", m.id);
          if (upErr) throw new Error(upErr.message);
          stats.scored++;
        } catch (err) {
          if (++failures <= 3) stats.errors.push(`Scoring "${m.title}": ${(err as Error).message}`);
        }
      }
    }),
  );
}

/** Midnight today in Central time, as an ISO string. */
function centralMidnight(): string {
  const now = new Date();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - now.getTime(); // Central's offset from UTC, in ms (negative)
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset).toISOString();
}

/** Moves the best held roles into the review queue, up to the daily limit, only at or above the minimum score. */
async function release(db: SupabaseClient, userId: string, limits: { daily: number; min: number }, stats: RunStats, runId: string) {
  const { count } = await db
    .from("job_matches")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("released_at", centralMidnight())
    // Roles he saved on LinkedIn come on top of the daily limit.
    .or(`via.is.null,via.neq."${SAVED_VIA}"`);
  const room = limits.daily - (count ?? 0);
  if (room <= 0) return;
  const { data, error } = await db
    .from("job_matches")
    .select("id, title, company_name, fit_score")
    .eq("user_id", userId)
    .eq("status", "held")
    .gte("fit_score", limits.min)
    .order("fit_score", { ascending: false })
    .order("triage_score", { ascending: false, nullsFirst: false })
    .order("found_at", { ascending: false })
    .limit(room);
  if (error) throw new Error(error.message);
  const ids = (data ?? []).map((r) => r.id);
  if (!ids.length) return;
  const { error: upErr } = await db.from("job_matches").update({ status: "new", released_at: new Date().toISOString() }).in("id", ids);
  if (upErr) throw new Error(upErr.message);
  stats.released = ids.length;
  const roles = data.map((r) => ({ id: r.id as string, title: r.title as string, company: r.company_name as string, fit: r.fit_score as number | null }));
  await tryNotify(() => addNotices(db, userId, [jobsNotice(runId, roles)]));
}
