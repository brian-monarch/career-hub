import type { SupabaseClient } from "@supabase/supabase-js";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { inQuietHours, isPushEndpoint, localDay, pushGroups, taskNotices, type Notice, type PushPayload } from "../shared/notices.js";
import { STALL_DAYS } from "../shared/digest.js";

/** The job feed's day is Central too (api/job-feed.ts). */
const TIME_ZONE = "America/Chicago";
const DAY = 86_400_000;
const KEEP_DAYS = 90;
/** A notice that couldn't be pushed for this long stays in the history only. */
const PUSH_WITHIN_DAYS = 2;

type Device = { id: string; endpoint: string; p256dh: string; auth_key: string };
type Sent = { sent: number; failed: number };

/** Saves notices. One already saved with the same tag is skipped, read or not. */
export async function addNotices(db: SupabaseClient, userId: string, notices: (Notice | null)[]): Promise<void> {
  const rows = notices.filter((n) => n !== null).map((n) => ({ ...n, user_id: userId }));
  if (!rows.length) return;
  const { error } = await db.from("notifications").upsert(rows, { onConflict: "user_id,tag", ignoreDuplicates: true });
  if (error) throw new Error(`Notifications: ${error.message}`);
}

/**
 * Adds follow-ups due and quiet applications, then pushes everything not pushed yet. Does nothing in quiet hours,
 * so night-time notices wait for the first check after 7 AM. Runs after each hourly Gmail check, after the job
 * feed, and from the daily schedule in case the Gmail script is off.
 */
export async function runNotices(db: SupabaseClient, userId: string, now = new Date()): Promise<Sent & { held: boolean }> {
  if (inQuietHours(now, TIME_ZONE)) return { sent: 0, failed: 0, held: true };
  await addNotices(db, userId, await loadTasks(db, userId, now));

  // Claim before sending, so two checks at once can't push the same notice twice.
  const { data, error } = await db
    .from("notifications")
    .update({ pushed_at: now.toISOString() })
    .eq("user_id", userId)
    .is("pushed_at", null)
    .gte("created_at", new Date(now.getTime() - PUSH_WITHIN_DAYS * DAY).toISOString())
    .select("id, kind, title, body, url, tag, read_at");
  if (error) throw new Error(`Notifications: ${error.message}`);
  const claimed = data as (Notice & { id: string; read_at: string | null })[];

  // One already read in the app doesn't need to ring.
  const total: Sent = { sent: 0, failed: 0 };
  const unsent: string[] = [];
  for (const { payload, ids } of pushGroups(claimed.filter((n) => !n.read_at))) {
    // Already claimed above, so an error here has to count as a failed push, or these would never ring.
    const r = await pushToDevices(db, userId, payload).catch((err: Error): Sent => {
      console.error("[push]", err.message);
      return { sent: 0, failed: 1 };
    });
    total.sent += r.sent;
    total.failed += r.failed;
    if (r.failed && !r.sent) unsent.push(...ids);
  }
  // These reached no device: let the next check try them again.
  if (unsent.length) {
    const { error: backErr } = await db.from("notifications").update({ pushed_at: null }).in("id", unsent);
    if (backErr) console.error("[notify] couldn't put notices back", backErr.message);
  }

  await db.from("notifications").delete().eq("user_id", userId).lt("created_at", new Date(now.getTime() - KEEP_DAYS * DAY).toISOString());
  return { ...total, held: false };
}

/** For jobs whose main work must succeed even when notifying fails (or the notifications migration hasn't run). */
export async function tryNotify(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (err) {
    console.error("[notify]", (err as Error).message);
    return (err as Error).message;
  }
}

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

async function loadTasks(db: SupabaseClient, userId: string, now: Date): Promise<Notice[]> {
  const [postings, followUps] = await Promise.all([
    db.from("postings").select("id, title, stage, stage_changed_at, companies(name)").eq("user_id", userId).limit(500),
    db
      .from("interactions")
      .select("id, posting_id, next_action, next_action_due")
      .eq("user_id", userId)
      .eq("done", false)
      .not("next_action", "is", null)
      .lte("next_action_due", localDay(now, TIME_ZONE)),
  ]);
  for (const r of [postings, followUps]) if (r.error) throw new Error(r.error.message);
  const roles = (postings.data ?? []).map((p) => ({
    id: p.id as string,
    title: p.title as string,
    stage: p.stage as string,
    stage_changed_at: p.stage_changed_at as string,
    company: one(p.companies as unknown as { name: string } | { name: string }[] | null)?.name ?? "Unknown company",
  }));
  return taskNotices({
    now,
    stallDays: STALL_DAYS,
    postings: roles,
    followUps: (followUps.data ?? []).map((f) => {
      const role = roles.find((r) => r.id === f.posting_id);
      return { id: f.id, action: f.next_action, due: f.next_action_due, posting_id: f.posting_id, role: role ? `${role.company} · ${role.title}` : null };
    }),
  });
}

/* ───────────── Devices and push ───────────── */

/** The key pair that signs pushes, made on first use and kept in a server-only table. */
async function pushKeys(db: SupabaseClient): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => {
    const { data, error } = await db.from("push_keys").select("public_key, private_key").maybeSingle();
    if (error) throw new Error(`Notifications aren't set up yet (${error.message}).`);
    return data && { publicKey: data.public_key as string, privateKey: data.private_key as string };
  };
  const existing = await read();
  if (existing) return existing;
  const made = generateVAPIDKeys();
  const { error } = await db.from("push_keys").upsert({ public_key: made.publicKey, private_key: made.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return (await read())!; // re-read: another request may have made them first
}

export const pushPublicKey = async (db: SupabaseClient) => (await pushKeys(db)).publicKey;

/** Saves this device for the user. A shared browser belongs to whoever turned notifications on last. */
export async function saveDevice(db: SupabaseClient, userId: string, d: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
  if (!isPushEndpoint(d.endpoint)) throw Object.assign(new Error("This browser's push service isn't supported."), { status: 400 });
  const { error } = await db
    .from("push_devices")
    .upsert({ user_id: userId, endpoint: d.endpoint, p256dh: d.p256dh, auth_key: d.auth }, { onConflict: "endpoint" });
  if (error) throw new Error(error.message);
}

export async function removeDevice(db: SupabaseClient, userId: string, endpoint: string): Promise<void> {
  const { error } = await db.from("push_devices").delete().eq("user_id", userId).eq("endpoint", endpoint);
  if (error) throw new Error(error.message);
}

/** Pushes to every device the user turned on, or to one. Devices that are gone are forgotten. */
export async function pushToDevices(db: SupabaseClient, userId: string, payload: PushPayload, onlyEndpoint?: string): Promise<Sent> {
  let q = db.from("push_devices").select("id, endpoint, p256dh, auth_key").eq("user_id", userId);
  if (onlyEndpoint) q = q.eq("endpoint", onlyEndpoint);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const devices = data as Device[];
  if (!devices.length) return { sent: 0, failed: 0 };

  const keys = await pushKeys(db);
  const subject = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "career-hub.vercel.app"}`;
  const outcomes = await Promise.all(
    devices.map(async (d) => {
      try {
        await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth_key } }, JSON.stringify(payload), {
          vapidDetails: { subject, ...keys },
          TTL: 12 * 60 * 60,
          timeout: 10_000,
        });
        return "sent" as const;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // Only 404 and 410 mean the device is gone. Deleting on a 403 would drop every phone over a bad key.
        if (status !== 404 && status !== 410) {
          console.error("[push] failed", status ?? (err as Error).message);
          return "failed" as const;
        }
        await db.from("push_devices").delete().eq("id", d.id);
        return "gone" as const;
      }
    }),
  );
  return { sent: outcomes.filter((o) => o === "sent").length, failed: outcomes.filter((o) => o === "failed").length };
}
