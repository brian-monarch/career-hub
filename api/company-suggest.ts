import { adminClient, ownerUserId } from "../server/admin.js";
import { json, requireUser, secretMatches } from "../server/http.js";
import { suggestCompanies } from "../server/suggest.js";

export const config = { maxDuration: 300 };

const WEEK = 7 * 86_400_000;

/**
 * Finds companies similar to the watchlist and adds the ones with a verifiable job board.
 * Vercel Cron calls GET daily, but it only does the work once a week. "Find similar companies" calls POST.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secretMatches(request.headers.get("authorization"), secret && `Bearer ${secret}`)) return json(401, { error: "Bad cron secret." });
  const db = adminClient();
  if (!db) return json(500, { error: "SUPABASE_SERVICE_ROLE_KEY is not set on this deploy." });
  try {
    const userId = await ownerUserId(db);
    const { data: recent } = await db
      .from("companies")
      .select("suggested_at")
      .eq("user_id", userId)
      .not("suggested_at", "is", null)
      .order("suggested_at", { ascending: false })
      .limit(1);
    const last = recent?.[0]?.suggested_at as string | undefined;
    if (last && Date.now() - new Date(last).getTime() < WEEK) return json(200, { skipped: "Suggested within the last week." });
    return json(200, await suggestCompanies(db, userId));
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
    return json(200, await suggestCompanies(db, user.id));
  } catch (err) {
    return json(500, { error: (err as Error).message });
  }
}
