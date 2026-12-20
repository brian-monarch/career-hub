import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "../server/admin.js";
import { json } from "../server/http.js";
import { profileForSyncToken } from "../server/syncToken.js";
import { buildDigest, type DigestEmailUpdate, type DigestPosting } from "../shared/digest.js";

export const config = { maxDuration: 30 };

const DAY = 86_400_000;

/**
 * The daily Career Hub email. The Gmail sync script calls this once a day (around noon, the user's time)
 * with the user's sync key, and sends the result to the user from their own Gmail.
 * Read-only: it changes nothing in Career Hub. Returns { subject, text, html, counts }.
 * ?tz= sets the time zone for dates (the script sends its own); defaults to America/Chicago.
 */
export async function GET(request: Request): Promise<Response> {
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  const profile = await profileForSyncToken(db, request, "user_id");
  if (profile instanceof Response) return profile;

  const url = new URL(request.url);
  const timeZone = validTimeZone(url.searchParams.get("tz")) ?? "America/Chicago";
  try {
    const input = await load(db, profile.user_id as string);
    return json(200, buildDigest({ ...input, now: new Date(), timeZone, appUrl: url.origin }));
  } catch (err) {
    return json(500, { error: (err as Error).message });
  }
}

function validTimeZone(tz: string | null): string | null {
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

async function load(db: SupabaseClient, userId: string) {
  const now = Date.now();
  const dayAgo = new Date(now - DAY).toISOString();
  const today = new Date(now).toISOString().slice(0, 10);

  const [released, waiting, postings, interviews, followUps, emails] = await Promise.all([
    db
      .from("job_matches")
      .select("id, title, company_name, fit_score, url, location")
      .eq("user_id", userId)
      .eq("status", "new")
      .gte("released_at", dayAgo)
      .order("fit_score", { ascending: false, nullsFirst: false })
      .limit(8),
    db.from("job_matches").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "new"),
    db.from("postings").select("id, title, stage, stage_changed_at, companies(name)").eq("user_id", userId).limit(500),
    db
      .from("interview_rounds")
      .select("posting_id, name, scheduled_at, outcome")
      .eq("user_id", userId)
      .gte("scheduled_at", new Date(now).toISOString())
      .lte("scheduled_at", new Date(now + 7 * DAY).toISOString()),
    db
      .from("interactions")
      .select("posting_id, next_action, next_action_due")
      .eq("user_id", userId)
      .eq("done", false)
      .not("next_action", "is", null)
      .lte("next_action_due", today),
    db
      .from("email_updates")
      .select("company, title, summary, state, to_stage, created_at")
      .eq("user_id", userId)
      .in("state", ["suggested", "applied", "noted"])
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  for (const r of [released, waiting, postings, interviews, followUps, emails]) if (r.error) throw new Error(r.error.message);

  return {
    newRoles: (released.data ?? []).map((m) => ({
      id: m.id as string,
      title: m.title as string,
      company: m.company_name as string,
      fit: (m.fit_score as number | null) ?? null,
      url: (m.url as string | null) ?? null,
      location: (m.location as string | null) ?? null,
    })),
    waitingInDiscover: waiting.count ?? 0,
    postings: (postings.data ?? []).map(
      (p): DigestPosting => ({
        id: p.id,
        title: p.title,
        stage: p.stage,
        stage_changed_at: p.stage_changed_at,
        company: one(p.companies as unknown as { name: string } | { name: string }[] | null)?.name ?? "Unknown",
      }),
    ),
    interviews: (interviews.data ?? [])
      .filter((i) => !i.outcome || i.outcome === "pending")
      .map((i) => ({ posting_id: i.posting_id as string, name: i.name as string, scheduled_at: i.scheduled_at as string })),
    followUps: (followUps.data ?? []).map((f) => ({
      posting_id: (f.posting_id as string | null) ?? null,
      action: f.next_action as string,
      due: f.next_action_due as string,
    })),
    // Waiting suggestions of any age, plus moves and notes from the last day.
    emailUpdates: (emails.data ?? [])
      .filter((u) => u.state === "suggested" || (u.created_at as string) >= dayAgo)
      .map((u): DigestEmailUpdate => ({ company: u.company, title: u.title, summary: u.summary, state: u.state, to_stage: u.to_stage })),
  };
}
