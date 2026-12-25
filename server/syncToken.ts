import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountAllowed } from "./accounts.js";
import { allowedEmails, json } from "./http.js";

export const hashSyncToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Finds the user behind a Gmail sync key (Bearer), made on the Preferences page.
 * Only the key's SHA-256 hash is stored. Anyone signed in can make a key, so the account must also be on the
 * access list, like every other server feature. Returns the user's search_profile row, or a Response to send back.
 */
export async function profileForSyncToken(
  db: SupabaseClient,
  request: Request,
  columns = "",
): Promise<Record<string, unknown> | Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length < 32) return json(401, { error: "Missing sync token." });
  const { data, error } = await db.from("search_profile").select(["user_id", columns].filter(Boolean).join(", ")).eq("email_sync_token_hash", hashSyncToken(token)).maybeSingle();
  if (error) return json(500, { error: error.message });
  if (!data) return json(401, { error: "Unknown sync token. Make a new one on the Preferences page." });
  const profile = data as unknown as Record<string, unknown>;
  try {
    if (!(await accountAllowed(db, profile.user_id as string, allowedEmails()))) {
      return json(403, { error: "This account isn't on this Career Hub's access list (ALLOWED_EMAILS)." });
    }
  } catch (err) {
    return json(500, { error: (err as Error).message });
  }
  return profile;
}
