// Run with: npm test. The daily Career Hub email.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDigest, DIGEST_SUBJECT_PREFIX, type DigestInput } from "../shared/digest.ts";

const now = new Date("2026-12-20T18:00:00Z"); // noon Central
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const base: DigestInput = {
  now,
  timeZone: "America/Chicago",
  appUrl: "https://example.app",
  newRoles: [],
  waitingInDiscover: 0,
  postings: [],
  interviews: [],
  followUps: [],
  emailUpdates: [],
};

test("a quiet day still sends a clear email with a steady subject", () => {
  const d = buildDigest(base);
  assert.equal(d.subject, `${DIGEST_SUBJECT_PREFIX} · Sun, Dec 20 · 0 new roles, 0 actions`);
  assert.match(d.text, /Nothing new today/);
  assert.match(d.text, /Nothing due/);
  assert.deepEqual(d.counts, { new_roles: 0, active: 0, actions: 0 });
});

test("lists new roles, stage counts and actions, most urgent first", () => {
  const d = buildDigest({
    ...base,
    newRoles: [{ id: "m1", title: "Director, Product", company: "Acme", fit: 8, url: null, location: "Remote" }],
    waitingInDiscover: 4,
    postings: [
      { id: "p1", title: "Principal PM", company: "Beta", stage: "applied", stage_changed_at: daysAgo(14) },
      { id: "p2", title: "Group PM", company: "Gamma", stage: "interviewing", stage_changed_at: daysAgo(2) },
      { id: "p3", title: "Old role", company: "Delta", stage: "rejected", stage_changed_at: daysAgo(30) },
    ],
    interviews: [{ posting_id: "p2", name: "Hiring manager", scheduled_at: "2026-12-22T15:00:00Z" }],
    emailUpdates: [
      { company: "Gamma", title: "Group PM", summary: "Recruiter asks for times.", state: "applied", to_stage: "interviewing" },
      { company: "Zeta", title: null, summary: "Unclear match.", state: "suggested", to_stage: null },
    ],
  });
  assert.equal(d.subject, `${DIGEST_SUBJECT_PREFIX} · Sun, Dec 20 · 1 new role, 3 actions`);
  assert.deepEqual(d.counts, { new_roles: 1, active: 2, actions: 3 });
  assert.match(d.text, /8\/10 Acme · Director, Product \(Remote\) https:\/\/example\.app\/discover\?match=m1/);
  assert.match(d.text, /4 waiting in Discover in all/);
  assert.match(d.text, /Identified 0 \| Networking 0 \| Applied 1 \| Interviewing 1 \| Offer 0/);
  const actions = d.text.split("NEEDS ACTION")[1];
  assert.ok(actions.indexOf("Interview Tue, Dec 22, 9:00 AM") < actions.indexOf("Gmail update waiting"));
  assert.ok(actions.indexOf("Gmail update waiting") < actions.indexOf("Stalled 14 days in Applied: Beta"));
  assert.match(d.text, /Gamma · Group PM: Recruiter asks for times\. Moved to Interviewing\./);
});

test("escapes role text in the HTML", () => {
  const d = buildDigest({ ...base, newRoles: [{ id: "m1", title: "<b>PM</b>", company: "A&B", fit: 7, url: null, location: null }] });
  assert.ok(d.html.includes("&lt;b&gt;PM&lt;/b&gt;"));
  assert.ok(d.html.includes("A&amp;B"));
  assert.ok(!d.html.includes("<b>PM"));
});
