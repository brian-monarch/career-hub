import { timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { createClient, type User } from "@supabase/supabase-js";

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * Verifies the caller's Supabase session (and ALLOWED_EMAILS when set).
 * Returns the user, or a Response to send back as-is.
 */
export async function requireUser(request: Request, opts: { needsClaude?: boolean } = {}): Promise<User | Response> {
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) return json(500, { error: "Supabase env vars are not set on this deploy." });
  if (opts.needsClaude && !process.env.ANTHROPIC_API_KEY) return json(500, { error: "ANTHROPIC_API_KEY is not set on this deploy." });

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "Not signed in." });
  const { data, error } = await createClient(supabaseUrl, supabaseKey).auth.getUser(token);
  if (error || !data.user) return json(401, { error: "Session expired. Sign in again." });

  // Fails closed: anyone can sign in with Google, so the AI features (which spend the
  // owner's Claude credits) and server jobs only run for the addresses listed here.
  const allowed = allowedEmails();
  if (!allowed.length) return json(500, { error: "ALLOWED_EMAILS is not set on this deploy. Add your email in Vercel." });
  if (!allowed.includes((data.user.email ?? "").toLowerCase())) {
    return json(403, { error: "This account isn't on this Career Hub's access list. To use it, build your own copy (see the README)." });
  }
  return data.user;
}

export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Compares a secret header in constant time. */
export function secretMatches(given: string | null, expected: string | undefined): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A 400 whose `error` says what to fix, e.g. `headline: Too big: expected string to have <=2000 characters`. */
export function badRequest(issues: { path: PropertyKey[]; message: string }[]): Response {
  const detail = issues
    .slice(0, 3)
    .map((i) => (i.path.length ? `${i.path.map(String).join(".")}: ${i.message}` : i.message))
    .join("; ");
  return json(400, { error: detail ? `Request rejected. ${detail}` : "Bad request", issues });
}

/** Maps Claude API errors to a response the app can show. Rethrows anything else. */
export function claudeErrorResponse(err: unknown): Response {
  if (err instanceof Anthropic.RateLimitError) return json(429, { error: "Rate limited by the Claude API. Wait a minute and retry." });
  if (err instanceof Anthropic.AuthenticationError) return json(500, { error: "ANTHROPIC_API_KEY is invalid." });
  if (err instanceof Anthropic.APIError) return json(502, { error: `Claude API error (${err.status ?? "network"}).` });
  throw err;
}
