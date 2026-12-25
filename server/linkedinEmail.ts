import type { SupabaseClient } from "@supabase/supabase-js";
import { employerMatches, isProductLeadershipTitle } from "../shared/jobs.js";
import { sameTitle } from "../shared/job-link.js";
import { ALERT_VIA, linkedInEmailKind, linkedInJobUrl, parseLinkedInEmail, SAVED_VIA, type LinkedInEmailJob } from "../shared/linkedinEmail.js";
import { jobsNotice } from "../shared/notices.js";
import { findPosting, type KnownBoard } from "./jobLink.js";
import { addNotices, tryNotify } from "./notify.js";
import { RetryError } from "./retry.js";

type Email = { id: string; from: string; subject: string; body: string };

/**
 * Adds the roles in LinkedIn's job emails. Alert roles are held back like anything else the feed finds, so they
 * are screened and scored on the next run. Roles he saved go straight to the review queue: he already picked them.
 * Roles seen before, from any source, are not added again.
 */
export async function ingestLinkedInEmail(db: SupabaseClient, userId: string, m: Email): Promise<{ added: number }> {
  const kind = linkedInEmailKind(m);
  const jobs = parseLinkedInEmail(m.body);
  if (!jobs.length) throw new Error("No jobs could be read from this LinkedIn email. Its layout may have changed.");
  if (kind !== "saved") {
    return { added: await ingest(db, userId, jobs.filter((j) => isProductLeadershipTitle(j.title)), "held") };
  }

  // One the feed is already holding back moves up, now that he has shown interest.
  const { data: held, error } = await db.from("job_matches").select("id, title, company_name").eq("user_id", userId).eq("status", "held").limit(1000);
  if (error) throw new RetryError(error.message);
  const waiting = (held ?? []).filter((h) => jobs.some((j) => employerMatches(h.company_name, j.company) && sameTitle(h.title, j.title))).map((h) => h.id as string);
  const now = new Date().toISOString();
  if (waiting.length) {
    const { error: upErr } = await db.from("job_matches").update({ status: "new", released_at: now, via: SAVED_VIA }).in("id", waiting);
    if (upErr) throw new RetryError(upErr.message);
  }
  await ingest(db, userId, jobs, "new");
  const { data: fresh, error: freshErr } = await db
    .from("job_matches")
    .update({ released_at: now })
    .eq("user_id", userId)
    .eq("source", "email_alert")
    .eq("status", "new")
    .is("released_at", null)
    .in("external_id", jobs.map((j) => j.id))
    .select("id");
  if (freshErr) throw new RetryError(freshErr.message);
  const ids = [...waiting, ...(fresh ?? []).map((r) => r.id as string)];
  if (ids.length) {
    const { data } = await db.from("job_matches").select("id, title, company_name, fit_score").in("id", ids);
    const roles = (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string, company: r.company_name as string, fit: r.fit_score as number | null }));
    await tryNotify(() => addNotices(db, userId, [jobsNotice(`linkedin:${m.id}`, roles)]));
  }
  return { added: ids.length };
}

async function ingest(db: SupabaseClient, userId: string, jobs: LinkedInEmailJob[], status: "held" | "new"): Promise<number> {
  if (!jobs.length) return 0;
  const rows = jobs.map((j) => ({
    source: "email_alert",
    via: status === "new" ? SAVED_VIA : ALERT_VIA,
    external_id: j.id,
    company_name: j.company,
    title: j.title,
    url: linkedInJobUrl(j.id),
    location: j.location,
  }));
  const { data, error } = await db.rpc("ch_ingest_matches", { p_user: userId, p_rows: rows, p_status: status });
  if (error) throw new RetryError(error.message);
  return (data as { added: number }).added;
}

/** Looks a role up for this many hours after it arrives (two daily runs), then leaves it for him to paste. */
const LOOKUP_HOURS = 48;
const MAX_LOOKUPS = 9;
const LOOKUP_CONCURRENCY = 3;
const LOOKUP_TIMEOUT_MS = 45_000;

/**
 * LinkedIn's emails name a role but don't describe it, and a role needs a description to be scored. Finds the
 * original posting on the company's own site: saved roles first, then alert roles that passed the quick screen.
 * One that can't be found is marked with an empty description, which puts it behind every role not yet tried.
 */
export async function fillDescriptions(db: SupabaseClient, userId: string, minTriage: number, stopAt: number): Promise<void> {
  const [roles, boards] = await Promise.all([
    db
      .from("job_matches")
      .select("id, title, company_name, location, status")
      .eq("user_id", userId)
      .eq("source", "email_alert")
      .or('description.is.null,description.eq.""')
      .is("fit_score", null)
      .or(`status.eq.new,and(status.eq.held,triage_score.gte.${minTriage})`)
      .gte("found_at", new Date(Date.now() - LOOKUP_HOURS * 3_600_000).toISOString())
      .order("description", { nullsFirst: true }) // not tried yet, before tried and not found
      .order("status", { ascending: false }) // "new" (saved) before "held"
      .order("triage_score", { ascending: false, nullsFirst: false })
      .order("found_at", { ascending: true })
      .limit(MAX_LOOKUPS),
    db.from("companies").select("name, ats, ats_config").eq("user_id", userId).in("ats", ["greenhouse", "lever", "ashby", "workday"]).not("ats_config", "is", null),
  ]);
  if (roles.error) throw new Error(roles.error.message);
  const queue = [...(roles.data ?? [])];
  await Promise.all(
    Array.from({ length: Math.min(LOOKUP_CONCURRENCY, queue.length) }, async () => {
      for (let r = queue.shift(); r && Date.now() < stopAt; r = queue.shift()) {
        const found = await withTimeout(findPosting(r.title, r.company_name, (boards.data ?? []) as KnownBoard[]), LOOKUP_TIMEOUT_MS);
        if (!found) {
          const { error } = await db.from("job_matches").update({ description: "" }).eq("id", r.id);
          if (error) throw new Error(error.message);
          continue;
        }
        const place = found.location ? `Location on the company's posting: ${found.location}\n\n` : "";
        const { error } = await db
          .from("job_matches")
          .update({ description: place + found.description, url: found.url, location: r.location ?? found.location })
          .eq("id", r.id);
        if (error) throw new Error(error.message);
      }
    }),
  );
}

/** The result, or null when it fails or takes too long: a role that can't be found just stays unscored. */
async function withTimeout<T>(work: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  try {
    return await Promise.race([work.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}
