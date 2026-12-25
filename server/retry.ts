/** A failure worth trying again as it is (a database call that got no answer). */
export class RetryError extends Error {}

/**
 * A failed database call as an error. Only trouble that passes (no answer, too many connections, a restart, a
 * conflict between two writes) is worth trying again. A value the database won't take fails the same way every time.
 */
export function dbError(error: { message: string; code?: string }): Error {
  const passes = !error.code || /^(08|40|53|55|57)/.test(error.code) || /^PGRST00/.test(error.code);
  return passes ? new RetryError(error.message) : new Error(error.message);
}

/**
 * Whether the same request could work later: Claude is unreachable, rate limited, overloaded, or refusing the
 * account (key or credit), or a save failed. Anything else would fail the same way every time.
 */
export function isRetryable(err: unknown): boolean {
  if (err instanceof RetryError) return true;
  if (!(err instanceof Error)) return false;
  if (!("status" in err)) return false; // not a Claude API error
  const status = err.status;
  if (typeof status !== "number") return true; // never reached Claude
  // Running out of credit comes back as a 400, a retired model as a 404.
  return [401, 402, 403, 404, 408, 409, 429].includes(status) || status >= 500 || (status === 400 && /credit balance/i.test(err.message));
}
