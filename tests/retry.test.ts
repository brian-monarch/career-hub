// Run with: npm test. Which failures the Gmail sync tries again next hour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dbError, isRetryable, RetryError } from "../server/retry.ts";

const claude = (status: number | undefined, message = "x") => Object.assign(new Error(message), { status });

test("outages, limits, key or credit trouble and failed saves are tried again", () => {
  for (const s of [401, 403, 404, 408, 429, 500, 529]) assert.equal(isRetryable(claude(s)), true, String(s));
  assert.equal(isRetryable(claude(undefined, "Connection error.")), true);
  assert.equal(isRetryable(claude(400, "Your credit balance is too low to access the Anthropic API.")), true);
  assert.equal(isRetryable(new RetryError("could not save")), true);
});

test("an email that can never be read doesn't hold up the ones after it", () => {
  assert.equal(isRetryable(claude(400, "prompt is too long")), false);
  assert.equal(isRetryable(claude(413)), false);
  assert.equal(isRetryable(new Error("No jobs could be read from this LinkedIn email.")), false);
  assert.equal(isRetryable("nope"), false);
});

test("a save is tried again only when the trouble can pass", () => {
  for (const code of [undefined, "", "08006", "40001", "53300", "57P03", "PGRST002"]) assert.equal(isRetryable(dbError({ message: "x", code })), true, String(code));
  for (const code of ["22P05", "23514", "42P01", "PGRST102"]) assert.equal(isRetryable(dbError({ message: "x", code })), false, code);
});
