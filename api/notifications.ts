import { z } from "zod";
import { adminClient, ownerUserId } from "../server/admin.js";
import { badRequest, json, requireUser, secretMatches } from "../server/http.js";
import { closeFromLifeHq, sendToLifeHq } from "../server/lifeHq.js";
import { pushPublicKey, pushToDevices, removeDevice, runNotices, saveDevice } from "../server/notify.js";

export const config = { maxDuration: 60 };

const RequestSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("key") }),
  z.object({
    op: z.literal("on"),
    endpoint: z.string().max(1000),
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
    /** True when the user just turned it on: sends one push so they see it work. */
    fresh: z.boolean().default(false),
  }),
  z.object({ op: z.literal("off"), endpoint: z.string().max(1000) }),
]);

/**
 * Daily, just after quiet hours end (see vercel.json). The hourly Gmail check sends notices through the day too.
 * This run also updates the owner's Life HQ, when one is set. Neither job waits on the other's success.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secretMatches(request.headers.get("authorization"), secret && `Bearer ${secret}`)) return json(401, { error: "Bad cron secret." });
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  try {
    const userId = await ownerUserId(db);
    // First what was marked done in Life HQ, so nothing below still counts it as open.
    const [closed] = await Promise.allSettled([closeFromLifeHq(db, userId)]);
    const [notices, lifeHq] = await Promise.allSettled([runNotices(db, userId), sendToLifeHq(db, userId)]);
    const errors = [closed, notices, lifeHq].flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
    for (const e of errors) console.error("[daily]", e);
    if (errors.length) return json(500, { error: errors.join(" ") });
    return json(200, { ...(notices.status === "fulfilled" && notices.value), lifeHq: lifeHq.status === "fulfilled" && lifeHq.value });
  } catch (err) {
    return json(500, { error: (err as Error).message });
  }
}

/**
 * Turns push on or off for the signed-in user's device.
 * `?ring=life-hq` is Life HQ saying a follow-up was marked done there. It needs no sign-in because it carries nothing:
 * the server asks Life HQ, with its own key, what to close.
 */
export async function POST(request: Request): Promise<Response> {
  if (new URL(request.url).searchParams.get("ring") === "life-hq") return ring();
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);
  const body = parsed.data;
  try {
    if (body.op === "key") return json(200, { publicKey: await pushPublicKey(db) });
    if (body.op === "off") {
      await removeDevice(db, user.id, body.endpoint);
      return json(200, { ok: true });
    }
    await saveDevice(db, user.id, body);
    if (!body.fresh) return json(200, { ok: true });
    const hello = { title: "Notifications are on", body: "New roles, company emails, status changes and follow-ups will show up here.", url: "/notifications", tag: "hello" };
    const { sent } = await pushToDevices(db, user.id, hello, body.endpoint);
    if (!sent) return json(502, { error: "The test notification didn't go through to this device. Try again." });
    return json(200, { ok: true });
  } catch (err) {
    return json((err as { status?: number }).status ?? 500, { error: (err as Error).message });
  }
}

async function ring(): Promise<Response> {
  const db = adminClient();
  if (!db) return json(500, { ok: false });
  try {
    const closed = await closeFromLifeHq(db, await ownerUserId(db));
    return closed === "off" ? json(404, { ok: false }) : json(200, { ok: true });
  } catch (err) {
    console.error("[life-hq]", (err as Error).message);
    return json(500, { ok: false });
  }
}
