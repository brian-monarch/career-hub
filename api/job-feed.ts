import type { SupabaseClient } from "@supabase/supabase-js";
import { SearchProfileSchema, type AtsConfig, type AtsKind } from "../shared/jobs.js";
import { ADAPTERS } from "../server/ats.js";
import { adminClient, ownerUserId } from "../server/admin.js";
import { json, requireUser } from "../server/http.js";
import { scoreFit } from "../server/score.js";

export const config = { maxDuration: 300 };

/** Roles older than this (posted date, else date found) are skipped on the way in and deleted if not in the pipeline. */
const MAX_AGE_DAYS = 21;
/** Cap on Claude calls per run; anything left is scored on the next run. */
const MAX_SCORES_PER_RUN = 40;
const SCORE_CONCURRENCY = 4;
/** Stop starting new scores after this long, so the run finishes inside maxDuration. */
const SCORE_DEADLINE_MS = 230_000;

type RunStats = {
  companies_scanned: number;
  found: number;
  added: number;
  duplicates: number;
  too_old: number;
  scored: number;
  pruned: number;
  errors: string[];
};

/**
 * The automated job feed. Vercel Cron calls GET daily (see vercel.json); the app's "Run now" calls POST.
 * 1. Deletes roles older than 21 days that were not added to the pipeline.
 * 2. Scans every watchlist company's public job board for product-leadership roles.
 * 3. Adds only roles never seen before (same company + title from any source counts as seen).
 * 4. Scores new roles against the search preferences with Claude.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return json(401, { error: "Bad cron secret." });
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

  const stats: RunStats = { companies_scanned: 0, found: 0, added: 0, duplicates: 0, too_old: 0, scored: 0, pruned: 0, errors: [] };
  try {
    // 1. Clean up.
    const pruned = await db.rpc("ch_prune_stale_matches", { p_user: userId, p_days: MAX_AGE_DAYS });
    if (pruned.error) stats.errors.push(`Cleanup: ${pruned.error.message}`);
    else stats.pruned = pruned.data as number;

    // 2-3. Scan and ingest.
    await scanWatchlist(db, userId, stats);

    // 4. Score.
    await scoreNew(db, userId, stats, started);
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

  // A few boards at a time keeps Workday from rate limiting.
  const queue = [...targets];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        try {
          const { jobs } = await ADAPTERS[c.ats](c.ats_config);
          stats.companies_scanned++;
          stats.found += jobs.length;
          await db.from("companies").update({ last_scanned_at: new Date().toISOString() }).eq("id", c.id);
          if (!jobs.length) continue;
          const rows = jobs.map((j) => ({ ...j, company_id: c.id, company_name: c.name, source: c.ats }));
          const { data, error: ingestErr } = await db.rpc("ch_ingest_matches", { p_user: userId, p_rows: rows, p_max_age_days: MAX_AGE_DAYS });
          if (ingestErr) throw new Error(ingestErr.message);
          const r = data as { added: number; duplicates: number; too_old: number };
          stats.added += r.added;
          stats.duplicates += r.duplicates;
          stats.too_old += r.too_old;
        } catch (err) {
          stats.errors.push(`${c.name}: ${(err as Error).message}`);
        }
      }
    }),
  );
}

async function scoreNew(db: SupabaseClient, userId: string, stats: RunStats, started: number) {
  const { data: profileRow } = await db.from("search_profile").select("*").eq("user_id", userId).maybeSingle();
  const profile = SearchProfileSchema.safeParse(profileRow ?? {});
  if (!profileRow || !profile.success || !profile.data.target_titles.length || !profile.data.locations.length) {
    stats.errors.push("Scoring skipped: set target titles and locations in Preferences.");
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    stats.errors.push("Scoring skipped: ANTHROPIC_API_KEY is not set.");
    return;
  }

  const { data: pending, error } = await db
    .from("job_matches")
    .select("id, title, company_name, url, location, description")
    .eq("user_id", userId)
    .eq("status", "new")
    .is("fit_score", null)
    .not("description", "is", null)
    .order("found_at", { ascending: false })
    .limit(MAX_SCORES_PER_RUN * 2);
  if (error) throw new Error(error.message);
  const queue = (pending ?? []).filter((m) => (m.description?.length ?? 0) >= 40).slice(0, MAX_SCORES_PER_RUN);
  if (!queue.length) return;

  const { data: seen } = await db
    .from("job_seen")
    .select("title, company_name, dismiss_reason")
    .eq("user_id", userId)
    .not("dismissed_at", "is", null)
    .order("dismissed_at", { ascending: false })
    .limit(20);
  const dismissals = (seen ?? []).map((d) => ({ title: d.title ?? "", company: d.company_name ?? "", reason: d.dismiss_reason }));

  let failures = 0;
  await Promise.all(
    Array.from({ length: Math.min(SCORE_CONCURRENCY, queue.length) }, async () => {
      for (let m = queue.shift(); m && Date.now() - started < SCORE_DEADLINE_MS; m = queue.shift()) {
        try {
          const { fit } = await scoreFit({
            profile: profile.data,
            dismissals,
            posting: {
              title: m.title,
              company: m.company_name,
              url: m.url ?? undefined,
              location: m.location ?? undefined,
              description: m.description!.slice(0, 60000),
            },
          });
          const { error: upErr } = await db
            .from("job_matches")
            .update({ fit_score: fit.fit_score, fit_summary: fit.headline, fit_detail: fit, comp_min: fit.parsed.comp_min, comp_max: fit.parsed.comp_max })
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
