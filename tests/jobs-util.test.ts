// Run with: npm test (Node's built-in test runner; Node 22 strips the types).
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectAts, employerMatches, isProductLeadershipTitle, isWorkdayHost, keepPay, listedPay, reasonTunesScoring, safeUrl, UNAVAILABLE_REASON, wholeDollars, yearlyDollars } from "../shared/jobs-util.ts";

test("employerMatches: same company under a legal or longer name", () => {
  assert.ok(employerMatches("Best Buy Co., Inc.", "Best Buy"));
  assert.ok(employerMatches("Delta Air Lines, Inc.", "Delta Air Lines"));
  assert.ok(employerMatches("Lowe's Companies, Inc.", "Lowe's"));
  assert.ok(employerMatches("Cargill", "Cargill"));
  assert.ok(employerMatches("Google LLC", "Google"));
  assert.ok(employerMatches("TaylorMade Golf Company", "TaylorMade"));
});

test("employerMatches: a brand listed under its legal name", () => {
  for (const employer of ["REI", "REI Co-op", "Recreational Equipment, Inc.", "REI (Recreational Equipment Inc.)"]) {
    assert.ok(employerMatches(employer, "REI"), employer);
    assert.ok(employerMatches(employer, "REI Co-op"), employer);
  }
  assert.equal(employerMatches("Recreational Boating Inc.", "REI"), false);
  assert.equal(employerMatches("Reiss", "REI"), false);
});

test("employerMatches: different companies don't match", () => {
  assert.equal(employerMatches("Best Western", "Best Buy"), false);
  assert.equal(employerMatches("Delta Dental", "Delta Air Lines"), false);
  assert.equal(employerMatches("Shopify Plus Agency Partners", "Shop"), false);
  assert.equal(employerMatches(null, "Google"), false);
  assert.equal(employerMatches("", "Google"), false);
});

test("safeUrl keeps only http(s) links", () => {
  assert.equal(safeUrl("https://jobs.lever.co/acme/1"), "https://jobs.lever.co/acme/1");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("data:text/html,hi"), null);
  assert.equal(safeUrl("not a url"), null);
  assert.equal(safeUrl(null), null);
});

test("isWorkdayHost accepts only Workday tenants", () => {
  assert.ok(isWorkdayHost("nike.wd1.myworkdayjobs.com"));
  assert.ok(isWorkdayHost("acushnetgolf.wd12.myworkdayjobs.com"));
  assert.equal(isWorkdayHost("example.com"), false);
  assert.equal(isWorkdayHost("169.254.169.254"), false);
  assert.equal(isWorkdayHost("evil.com/.myworkdayjobs.com"), false);
  assert.equal(isWorkdayHost(undefined), false);
});

test("detectAts reads the boards we scan", () => {
  assert.deepEqual(detectAts("https://boards.greenhouse.io/instacart"), { ats: "greenhouse", ats_config: { slug: "instacart" } });
  assert.deepEqual(detectAts("https://jobs.lever.co/johnnie-o"), { ats: "lever", ats_config: { slug: "johnnie-o" } });
  assert.deepEqual(detectAts("https://jobs.ashbyhq.com/amplitude"), { ats: "ashby", ats_config: { slug: "amplitude" } });
  assert.deepEqual(detectAts("https://nike.wd1.myworkdayjobs.com/en-US/nke"), {
    ats: "workday",
    ats_config: { host: "nike.wd1.myworkdayjobs.com", tenant: "nike", site: "nke" },
  });
  assert.equal(detectAts("https://jobs.bestbuy.com"), null);
});

test("isProductLeadershipTitle keeps senior product roles only", () => {
  assert.ok(isProductLeadershipTitle("Director of Product Management"));
  assert.ok(isProductLeadershipTitle("Sr. Director, Product Management (AI)"));
  assert.ok(isProductLeadershipTitle("Group Product Manager, BI and Data Science"));
  assert.equal(isProductLeadershipTitle("Product Manager"), false);
  assert.equal(isProductLeadershipTitle("Director, Product Marketing"), false);
  assert.equal(isProductLeadershipTitle("Director of Engineering"), false);
});

test("a posting that was taken down does not teach scoring", () => {
  assert.equal(reasonTunesScoring(UNAVAILABLE_REASON), false);
  assert.equal(reasonTunesScoring("Comp"), true);
  assert.equal(reasonTunesScoring(null), true);
});

test("wholeDollars: pay fits the integer columns", () => {
  assert.equal(wholeDollars(300622.4), 300622);
  assert.equal(wholeDollars(215000), 215000);
  assert.equal(wholeDollars(null), null);
  assert.equal(wholeDollars(undefined), null);
  assert.equal(wholeDollars(NaN), null);
});

test("keepPay: scoring never erases pay the job board listed", () => {
  const none = { comp_min: null, comp_max: null };
  assert.deepEqual(keepPay(none, { comp_min: 180000, comp_max: 220000.4 }), { comp_min: 180000, comp_max: 220000 });
  // What the description says wins, as a pair: a range is never mixed from two sources.
  assert.deepEqual(keepPay({ comp_min: 200000, comp_max: null }, { comp_min: 180000, comp_max: 220000 }), { comp_min: 200000, comp_max: null });
  // An hourly rate isn't a year's pay.
  assert.deepEqual(keepPay(none, { comp_min: 70, comp_max: 90 }), none);
  assert.deepEqual(keepPay(none, {}), none);
});

test("listedPay: how the job board's pay is given to the scorer", () => {
  assert.equal(listedPay({ comp_min: 180000, comp_max: 220000 }), "$180,000 to $220,000 a year");
  assert.equal(listedPay({ comp_min: 200000, comp_max: 200000 }), "$200,000 a year");
  assert.equal(listedPay({ comp_min: null, comp_max: 220000 }), "$220,000 a year");
  assert.equal(listedPay({ comp_min: 70, comp_max: 90 }), undefined);
  assert.equal(listedPay({ comp_min: null, comp_max: null }), undefined);
});

test("yearlyDollars: other currencies, months and hours aren't taken for a yearly salary", () => {
  const none = { comp_min: null, comp_max: null };
  assert.deepEqual(yearlyDollars({ min: 180000, max: 220000, currency: "USD", interval: "per-year-salary" }), { comp_min: 180000, comp_max: 220000 });
  assert.deepEqual(yearlyDollars({ min: 180000, max: 220000, currency: "USD", interval: "1 YEAR" }), { comp_min: 180000, comp_max: 220000 });
  assert.deepEqual(yearlyDollars({ max: 220000 }), { comp_min: null, comp_max: 220000 });
  assert.deepEqual(yearlyDollars({ min: 180000, max: 220000, currency: "CAD", interval: "per-year-salary" }), none);
  assert.deepEqual(yearlyDollars({ min: 15000, max: 18000, currency: "USD", interval: "per-month-salary" }), none);
  assert.deepEqual(yearlyDollars(undefined), none);
});
