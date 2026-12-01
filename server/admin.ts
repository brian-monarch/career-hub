import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Service-role client for server jobs (cron, email ingest). Bypasses RLS, so always filter by user_id. */
export function adminClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

/** The app's owner: the first address in ALLOWED_EMAILS. */
export async function ownerUserId(db: SupabaseClient): Promise<string> {
  const owner = (process.env.ALLOWED_EMAILS ?? "").split(",")[0]?.trim().toLowerCase();
  if (!owner) throw new Error("ALLOWED_EMAILS is not set.");
  const { data, error } = await db.auth.admin.listUsers({ perPage: 200 });
  if (error) throw new Error(error.message);
  const user = data.users.find((u) => u.email?.toLowerCase() === owner);
  if (!user) throw new Error("Owner account not found. Sign in to the app once first.");
  return user.id;
}
