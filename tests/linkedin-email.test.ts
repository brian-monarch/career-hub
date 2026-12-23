// Run with: npm test. Reading roles out of LinkedIn's job alert and saved-job emails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedInEmailKind, LINKEDIN_QUERY, LINKEDIN_SCRIPT, parseLinkedInEmail } from "../shared/linkedinEmail.ts";

const RULE = "\n\n---------------------------------------------------------\n\n";
const link = (id: number) => `View job: https://www.linkedin.com/comm/jobs/view/${id}/?trackingId=abc%3D&otpToken=xyz`;

const ALERT = [
  "Hi Brian,\nAcme is hiring for a Lead Director - Retail Analytics role. This is based on your alert for “senior director of product”.\n\nManage alerts: https://www.linkedin.com/comm/jobs/alerts?x=1\nLead Director - Retail Analytics\nAcme\nUnited States\nTop applicant\n" + link(4500749500),
  "Senior Director, Product, Ads\nLife Co\nUnited States\nFast growing\n" + link(4502780956),
  "Director, Supply Chain Product Management\nREI\nSeattle, WA\n\nThis company is actively hiring\n" + link(4502608946),
  "See all jobs on LinkedIn: https://www.linkedin.com/comm/jobs/search-results/?keywords=senior+director+of+product+management+Full-time+Remote&geoId=1\n\nNew jobs from your other alerts\n\n<strong>Director of Product, on-site or hybrid or remote</strong> jobs in Minneapolis\n\nDirector of Product\nLocal Co\nPlymouth, MN\n$144K-$288K / year\n1 connection\n" + link(4480185788),
  "Senior Director, Product, Ads\nLife Co\nUnited States\n" + link(4502780956),
  "See all jobs https://www.linkedin.com/jobs/search-results/?keywords=Director+of+Product%2C+on-site+or+hybrid+or+remote",
].join(RULE);

const SAVED = [
  "Your saved job at Acme is still available.\n\nSr. Director, Product Management (AI)\nAcme\nUnited States\n\n4 company alumni\n" + link(4496678080),
  "Apply now\n\n      https://www.linkedin.com/comm/jobs/view/4496678080?x=1\n\nYour other saved jobs\nSenior Director, Product Management - Data\n6sense\nUnited States\n\n8 company alumni\n" + link(4495123601),
  "Director, Data & AI Product Management\nJobgether\nUnited States\nApply with resume & profile\n" + link(4501460347),
  "See all saved jobshttps://www.linkedin.com/comm/my-items/saved-jobs?x=1",
].join(RULE);

test("reads each job in an alert once, and marks jobs from a remote-only alert", () => {
  assert.deepEqual(parseLinkedInEmail(ALERT), [
    { id: "4500749500", title: "Lead Director - Retail Analytics", company: "Acme", location: "United States · from your alert for remote roles" },
    { id: "4502780956", title: "Senior Director, Product, Ads", company: "Life Co", location: "United States · from your alert for remote roles" },
    { id: "4502608946", title: "Director, Supply Chain Product Management", company: "REI", location: "Seattle, WA · from your alert for remote roles" },
    { id: "4480185788", title: "Director of Product", company: "Local Co", location: "Plymouth, MN" },
  ]);
});

test("reads an intro line sitting directly above the first job", () => {
  const body = "Hi Brian,\nOptum is hiring for a Director, CORE Product - Remote role. This is based on your alert for “x”.\nDirector, CORE Product - Remote\nOptum\nEden Prairie, MN\n\n6 connections\n" + link(4504335845);
  assert.deepEqual(parseLinkedInEmail(body.replace(/\n/g, "\r\n")), [
    { id: "4504335845", title: "Director, CORE Product - Remote", company: "Optum", location: "Eden Prairie, MN" },
  ]);
});

test("reads every saved job in a reminder", () => {
  assert.deepEqual(
    parseLinkedInEmail(SAVED).map((j) => [j.title, j.company]),
    [
      ["Sr. Director, Product Management (AI)", "Acme"],
      ["Senior Director, Product Management - Data", "6sense"],
      ["Director, Data & AI Product Management", "Jobgether"],
    ],
  );
});

test("tells LinkedIn's job emails apart by the real address", () => {
  const kind = (from: string, subject = "", body = "") => linkedInEmailKind({ from, subject, body });
  assert.equal(kind("LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>"), "alert");
  assert.equal(kind("LinkedIn <jobs-noreply@linkedin.com>", "Brian, apply now", SAVED), "saved");
  assert.equal(kind("LinkedIn <jobs-noreply@linkedin.com>", "Brian, your application was sent to LTK", SAVED), null);
  assert.equal(kind('"jobalerts-noreply@linkedin.com" <someone@example.com>'), null);
  assert.equal(kind("Recruiter <hr@example.com>", "Interview", "saved job"), null);
});

test("the Gmail script sends the emails without LinkedIn's sign-in codes, still readable", () => {
  const sent: { messages: { body: string }[] }[] = [];
  const props = new Map<string, string>();
  const message = { getDate: () => new Date(), getId: () => "m1", getFrom: () => "LinkedIn <jobs-noreply@linkedin.com>", getSubject: () => "s", getPlainBody: () => SAVED };
  const run = new Function("GmailApp", "PropertiesService", "UrlFetchApp", "console", "APP_URL", "TOKEN", `${LINKEDIN_SCRIPT}\nsyncLinkedInJobs();`);
  run(
    { search: (q: string) => (assert.ok(q.startsWith(LINKEDIN_QUERY)), [{ getMessages: () => [message] }]) },
    { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k), setProperty: (k: string, v: string) => props.set(k, v) }) },
    { fetch: (_: string, o: { payload: string }) => (sent.push(JSON.parse(o.payload)), { getResponseCode: () => 200, getContentText: () => "" }) },
    { log() {} },
    "https://example.com",
    "t",
  );
  const { body } = sent[0].messages[0];
  assert.doesNotMatch(body, /otpToken|trackingId/);
  assert.equal(parseLinkedInEmail(body).length, 3);
  assert.ok(props.has("lastLinkedInSync"));
});
