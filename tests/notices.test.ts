// Run with: npm test. What notifies, how it reads, and when it may ring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emailNotice, inQuietHours, isPushEndpoint, jobsNotice, localDay, pushGroups, taskNotices, toPushes, type Notice } from "../shared/notices.ts";

const now = new Date("2026-12-22T18:00:00Z"); // noon Central
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const email = {
  gmail_id: "g1",
  kind: "interview_invite" as const,
  label: "Interview invite",
  state: "applied" as const,
  company: "Acme",
  summary: "Recruiter asks for times.",
  posting_id: "p1",
  to_stage: "interviewing" as const,
  received_at: daysAgo(0),
};

test("new roles: one links to the role, several to Discover, none is silent", () => {
  const role = { id: "m1", title: "Director, Product", company: "Acme", fit: 8 };
  assert.equal(jobsNotice("r", []), null);
  assert.equal(jobsNotice("r", [role])?.url, "/discover?match=m1");
  const four = jobsNotice("r", [role, role, role, role]);
  assert.equal(four?.title, "4 new roles to review");
  assert.equal(four?.url, "/discover");
  assert.match(four!.body, /Acme · Director, Product \(8\/10\).*and 1 more$/);
});

test("email: a move is a status change, an unsure one asks, a note just tells", () => {
  const moved = emailNotice(email, now);
  assert.deepEqual([moved?.kind, moved?.title, moved?.url], ["status", "Acme moved to Interviewing", "/pipeline?posting=p1"]);
  const ask = emailNotice({ ...email, state: "suggested" }, now);
  assert.deepEqual([ask?.kind, ask?.title, ask?.url], ["email", "Acme: interview invite", "/pipeline"]);
  assert.match(ask!.body, /yes or no/);
  assert.equal(emailNotice({ ...email, state: "noted", to_stage: null }, now)?.kind, "email");
});

test("email: ignored, generic and old mail stays silent", () => {
  assert.equal(emailNotice({ ...email, state: "ignored" }, now), null);
  assert.equal(emailNotice({ ...email, kind: "other", state: "noted", posting_id: null }, now), null);
  assert.equal(emailNotice({ ...email, received_at: daysAgo(10) }, now), null);
});

test("tasks: follow-ups due and quiet roles, with a new tag only when something changed", () => {
  const input = {
    now,
    stallDays: 10,
    followUps: [{ id: "f1", action: "Check in with Dana", due: "2026-12-22", posting_id: "p1", role: "Acme · Director" }],
    postings: [
      { id: "p1", company: "Acme", title: "Director", stage: "applied", stage_changed_at: daysAgo(12) },
      { id: "p2", company: "Beta", title: "Director", stage: "applied", stage_changed_at: daysAgo(3) },
      { id: "p3", company: "Gamma", title: "Director", stage: "rejected", stage_changed_at: daysAgo(40) },
    ],
  };
  const out = taskNotices(input);
  assert.deepEqual(out.map((n) => n.title), ["Follow up: Check in with Dana", "Nudge Acme, or let it go"]);
  assert.equal(out[0].body, "Acme · Director · Due Dec 22");
  assert.deepEqual(taskNotices({ ...input, now: new Date(now.getTime() + 86_400_000) }).map((n) => n.tag), out.map((n) => n.tag));
});

test("pushes: one per topic, and a single notice opens what it's about", () => {
  const n = (id: string, kind: Notice["kind"]) => ({ id, kind, title: `T${id}`, body: "b", url: "/x", tag: `t${id}` });
  const pushes = toPushes([n("1", "jobs"), n("2", "email"), n("3", "status"), n("4", "task")]);
  assert.deepEqual(pushes.map((p) => [p.title, p.url]), [
    ["T1", "/notifications?open=1"],
    ["2 updates from companies", "/notifications"],
    ["T4", "/notifications?open=4"],
  ]);
  assert.deepEqual(toPushes([]), []);
});

test("quiet from 9 PM to 7 AM where the user is", () => {
  const at = (iso: string) => inQuietHours(new Date(iso), "America/Chicago");
  assert.equal(at("2026-12-22T11:30:00Z"), true); // 5:30 AM, when the job feed runs
  assert.equal(at("2026-12-22T13:00:00Z"), false); // 7 AM
  assert.equal(at("2026-12-23T02:59:00Z"), false); // 8:59 PM
  assert.equal(at("2026-12-23T03:00:00Z"), true); // 9 PM
  assert.equal(localDay(new Date("2026-12-23T02:00:00Z"), "America/Chicago"), "2026-12-22");
});

test("only real push services are accepted", () => {
  assert.ok(isPushEndpoint("https://web.push.apple.com/abc"));
  assert.ok(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
  for (const bad of ["http://web.push.apple.com/a", "https://web.push.apple.com.evil.com/a", "https://169.254.169.254/", "https://evilpush.apple.com/a", "nope"]) {
    assert.equal(isPushEndpoint(bad), false, bad);
  }
});

test("each push knows which notices it is about, so a failed one can be tried again alone", () => {
  const n = (id: string, kind: Notice["kind"]) => ({ id, kind, title: `T${id}`, body: "b", url: "/x", tag: `t${id}` });
  const groups = pushGroups([n("1", "jobs"), n("2", "email"), n("3", "status")]);
  assert.deepEqual(groups.map((g) => g.ids), [["1"], ["2", "3"]]);
  assert.ok(groups.every((g) => !("ids" in g.payload)));
});
