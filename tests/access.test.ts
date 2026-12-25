// Run with: npm test. Who the server looks up, and who it lets in.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountAllowed, findUserByEmail } from "../server/accounts.ts";

/** Just the two account calls these use. `max` is the most the server returns per page, whatever was asked for. */
function fakeDb(emails: string[], max = 1000) {
  const users = emails.map((email, i) => ({ id: `u${i}`, email }));
  const calls: number[] = [];
  const admin = {
    listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
      calls.push(page);
      const size = Math.min(perPage, max);
      return { data: { users: users.slice((page - 1) * size, page * size) }, error: null };
    },
    getUserById: async (id: string) => {
      const user = users.find((u) => u.id === id) ?? null;
      return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "User not found" } };
    },
  };
  return { db: { auth: { admin } } as unknown as SupabaseClient, calls };
}
const strangers = (n: number) => Array.from({ length: n }, (_, i) => `person${i}@example.com`);

test("the owner is found past the first page of accounts", async () => {
  const { db } = fakeDb([...strangers(450), "Owner@Example.com"]);
  assert.equal((await findUserByEmail(db, " owner@example.com "))?.id, "u450");
});

test("a server that returns short pages doesn't end the search early", async () => {
  const { db } = fakeDb([...strangers(130), "owner@example.com"], 50);
  assert.equal((await findUserByEmail(db, "owner@example.com"))?.id, "u130");
});

test("the search stops when found, and ends when there is nobody left", async () => {
  const first = fakeDb(["owner@example.com", ...strangers(450)]);
  await findUserByEmail(first.db, "owner@example.com");
  assert.deepEqual(first.calls, [1]);
  assert.equal(await findUserByEmail(fakeDb(strangers(3)).db, "owner@example.com"), null);
  assert.equal(await findUserByEmail(fakeDb(strangers(3)).db, ""), null);
});

test("a sync key only works for an account on the access list", async () => {
  const { db } = fakeDb(["Owner@Example.com", "stranger@example.com"]);
  assert.equal(await accountAllowed(db, "u0", ["owner@example.com"]), true);
  assert.equal(await accountAllowed(db, "u1", ["owner@example.com"]), false);
  assert.equal(await accountAllowed(db, "u0", []), false); // an empty list lets nobody in
  await assert.rejects(accountAllowed(db, "gone", ["owner@example.com"]), /not found/);
});
