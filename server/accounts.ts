import type { SupabaseClient, User } from "@supabase/supabase-js";

/** Supabase returns accounts a page at a time. */
const PAGE = 200;
const MAX_PAGES = 100;

/** The account with this address, looking through every page (sign-ups can stay open, so there can be many). */
export async function findUserByEmail(db: SupabaseClient, email: string): Promise<User | null> {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    const users: User[] = data.users;
    const user = users.find((u) => u.email?.toLowerCase() === wanted);
    if (user) return user;
    // Stop on an empty page, not a short one: the server may return fewer per page than asked for.
    if (!users.length) return null;
  }
  return null;
}

/** Whether this account's address is on the access list (ALLOWED_EMAILS). An empty list lets nobody in. */
export async function accountAllowed(db: SupabaseClient, userId: string, allowed: string[]): Promise<boolean> {
  if (!allowed.length) return false;
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) throw new Error(error.message);
  return allowed.includes((data.user?.email ?? "").toLowerCase());
}
