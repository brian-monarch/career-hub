import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { json } from "./http.js";

export const hashSyncToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Finds the user behind a Gmail sync key (Bearer), made on the Preferences page.
 * Only the key's SHA-256 hash is stored. Returns the user's search_profile row, or a Response to send back.
 */
export async function profileForSyncToken(
  db: SupabaseClient,
  request: Request,
  columns: string,
): Promise<Record<string, unknown> | Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length < 32) return json(401, { error: "Missing sync token." });
  const { data, error } = await db.from("search_profile").select(columns).eq("email_sync_token_hash", hashSyncToken(token)).maybeSingle();
  if (error) return json(500, { error: error.message });
  if (!data) return json(401, { error: "Unknown sync token. Make a new one on the Preferences page." });
  return data as unknown as Record<string, unknown>;
}
