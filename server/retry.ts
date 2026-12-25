/** A failure worth trying again as it is (a database write that didn't go through). */
export class RetryError extends Error {}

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
  // Running out of credit comes back as a 400.
  return [401, 402, 403, 408, 409, 429].includes(status) || status >= 500 || (status === 400 && /credit balance/i.test(err.message));
}
