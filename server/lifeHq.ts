import type { SupabaseClient } from "@supabase/supabase-js";
import { applicationReadings, followUpItems, MAX_ITEMS } from "../shared/lifeHq.js";
import { localDay } from "../shared/notices.js";

/** Days are the owner's, as in server/notify.ts. */
const TIME_ZONE = "America/Chicago";

type Outcome = { followUps: number; applications: number } | "off";

/**
 * Sends open follow-ups and applications per day to the owner's Life HQ. Off until both LIFE_HQ_URL and LIFE_HQ_KEY
 * are set. Only reads Career Hub, and sends everything again each time, so a missed day repairs itself.
 */
export async function sendToLifeHq(db: SupabaseClient, userId: string, now = new Date()): Promise<Outcome> {
  const site = process.env.LIFE_HQ_URL?.trim();
  const key = process.env.LIFE_HQ_KEY?.trim();
  if (!site && !key) return "off";
  if (!site || !key) throw new Error("Life HQ needs both LIFE_HQ_URL and LIFE_HQ_KEY.");
  if (!URL.canParse(site) || new URL(site).protocol !== "https:") throw new Error("LIFE_HQ_URL must start with https://");
  const post = (body: unknown) => postFeed(new URL("/api/ingest", site), key, body);

  // One failing must not hold back the other.
  const [items, readings] = await Promise.allSettled([
    loadFollowUps(db, userId).then(async (list) => {
      // complete: Life HQ closes the ones this list no longer names, so it must never be a cut-off list.
      await post({ feed: "items", complete: list.length <= MAX_ITEMS, items: list.slice(0, MAX_ITEMS) });
      return list.length;
    }),
    loadApplications(db, userId, now).then(async (list) => {
      await post({ feed: "readings", readings: list });
      return list.reduce((n, r) => n + r.value, 0);
    }),
  ]);
  if (items.status === "rejected") throw new Error(`Life HQ, follow-ups: ${(items.reason as Error).message}`);
  if (readings.status === "rejected") throw new Error(`Life HQ, applications: ${(readings.reason as Error).message}`);
  return { followUps: items.value, applications: readings.value };
}

async function postFeed(url: URL, key: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error", // the key goes to the address that was set and nowhere else
    signal: AbortSignal.timeout(15_000),
  });
  const answer = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !answer?.ok) throw new Error(`${res.status} ${answer?.error ?? "no answer"}`);
}

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

async function loadFollowUps(db: SupabaseClient, userId: string) {
  const { data, error } = await db
    .from("interactions")
    .select("id, posting_id, next_action, next_action_due, postings(title, companies(name))")
    .eq("user_id", userId)
    .eq("done", false)
    .not("next_action", "is", null)
    .not("next_action_due", "is", null)
    .order("next_action_due")
    .limit(MAX_ITEMS + 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((f) => {
    const role = one(f.postings as unknown as { title: string; companies: { name: string } | { name: string }[] | null } | null);
    const company = role && one(role.companies)?.name;
    return {
      id: f.id as string,
      action: f.next_action as string,
      due: f.next_action_due as string,
      posting_id: (f.posting_id as string | null) ?? null,
      role: role ? [company, role.title].filter(Boolean).join(" · ") : null,
    };
  });
  return followUpItems(rows, `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "career-hub.vercel.app"}`);
}

async function loadApplications(db: SupabaseClient, userId: string, now: Date) {
  // Every move to Applied, not just recent ones: a role applied to in spring and moved again today is not new.
  const { data, error } = await db
    .from("stage_events")
    .select("posting_id, at, postings!inner(stage)")
    .eq("user_id", userId)
    .eq("to_stage", "applied")
    .order("at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  const moves = (data ?? []).map((e) => ({
    posting_id: e.posting_id as string,
    day: localDay(new Date(e.at as string), TIME_ZONE),
    stage: one(e.postings as unknown as { stage: string } | { stage: string }[])!.stage,
  }));
  return applicationReadings(moves, localDay(now, TIME_ZONE));
}
