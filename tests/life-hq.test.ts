// Run with: npm test. What the owner's Life HQ site is told.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationReadings, followUpAsked, followUpItems, READING_DAYS } from "../shared/lifeHq.ts";

const today = "2027-03-10";
const count = (moves: Parameters<typeof applicationReadings>[0], day: string) => applicationReadings(moves, today).find((r) => r.day === day)?.value;

test("applications: a role counts once, on the day it first reached Applied", () => {
  const moves = [
    { posting_id: "a", day: "2027-03-09", stage: "interviewing" },
    { posting_id: "a", day: "2027-03-02", stage: "interviewing" }, // newest first, as they are loaded
    { posting_id: "b", day: "2027-03-02", stage: "rejected" },
  ];
  assert.equal(count(moves, "2027-03-02"), 2);
  assert.equal(count(moves, "2027-03-09"), 0);
});

test("applications: one that was undone doesn't count", () => {
  assert.equal(count([{ posting_id: "a", day: today, stage: "identified" }], today), 0);
  assert.equal(count([{ posting_id: "a", day: today, stage: "networking" }], today), 0);
});

test("applications: every day in the window is sent once, zeros included, across a clock change and a month end", () => {
  const days = applicationReadings([], "2027-03-20").map((r) => r.day);
  assert.equal(new Set(days).size, READING_DAYS);
  assert.deepEqual([days[0], days.includes("2027-02-28"), days.includes("2027-03-14"), days.at(-1)], ["2027-03-20", true, true, "2027-01-18"]);
});

test("follow-ups: each has a steady id, its date and a link to its role", () => {
  const [withRole, alone] = followUpItems(
    [
      { id: "1", action: "Email the recruiter", due: "2027-03-12", posting_id: "p1", role: "Acme · Director, Product" },
      { id: "2", action: "Update the resume", due: "2027-03-15", posting_id: null, role: null },
    ],
    "https://example.com",
  );
  assert.deepEqual(withRole, {
    id: "followup:1",
    title: "Follow up: Email the recruiter",
    detail: "Acme · Director, Product",
    area: "Career",
    due: "2027-03-12",
    url: "https://example.com/pipeline?posting=p1",
    kind: "follow_up",
  });
  assert.deepEqual([alone.detail, alone.url], ["", "https://example.com/pipeline"]);
});

test("done: only a follow-up can be closed from Life HQ", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(followUpAsked({ action: "done", id: `followup:${id}` }), id);
  for (const r of [{ action: "create", id: `followup:${id}` }, { action: "done", id }, { action: "done", id: "followup:1" }, { action: "done" }]) assert.equal(followUpAsked(r), null);
});
