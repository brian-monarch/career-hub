import { test } from "node:test";
import assert from "node:assert/strict";
import { employerInHint, greenhouseGuess, hintFromUrl, isNoReadSite, jobPostingFromHtml, normalizeJobUrl, pageText, parseAtsJobUrl, rankTitles, slugMatches, splitHint } from "../shared/job-link.ts";

const LI = "https://www.linkedin.com/jobs/view/4505110423/";

test("normalizeJobUrl: every LinkedIn form becomes one link", () => {
  for (const raw of [
    LI,
    "www.linkedin.com/jobs/view/4505110423",
    "https://www.linkedin.com/comm/jobs/view/4505110423/?trackingId=abc&refId=x",
    "https://www.linkedin.com/jobs/view/director-of-product-at-acme-4505110423?trk=public",
    "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4505110423",
    "Check out this job at Acme: https://www.linkedin.com/jobs/view/4505110423/.",
  ]) assert.equal(normalizeJobUrl(raw), LI, raw);
});

test("normalizeJobUrl: drops tracking, keeps what identifies the job, refuses non-links", () => {
  assert.equal(normalizeJobUrl("https://acme.com/careers?gh_jid=123&utm_source=x&gh_src=y#apply"), "https://acme.com/careers?gh_jid=123");
  assert.equal(normalizeJobUrl("Gig lifecycle at shipt"), null);
  assert.equal(normalizeJobUrl("javascript:alert(1)"), null);
  assert.equal(normalizeJobUrl(""), null);
});

test("isNoReadSite matches the site and its subdomains only", () => {
  assert.ok(isNoReadSite(LI));
  assert.ok(isNoReadSite("https://uk.indeed.com/viewjob?jk=1"));
  assert.equal(isNoReadSite("https://notlinkedin.com/jobs/1"), false);
});

test("hintFromUrl reads the role from a descriptive LinkedIn link", () => {
  assert.equal(hintFromUrl("https://www.linkedin.com/jobs/view/director-of-product-at-acme-4505110423"), "director of product at acme");
  assert.equal(hintFromUrl(LI), null);
  assert.equal(hintFromUrl("https://shipt.wd1.myworkdayjobs.com/en-US/Shipt_External/details/Director-of-Product-Management---Gig-Lifecycle_R4394"), "Director of Product Management Gig Lifecycle at shipt");
});

test("parseAtsJobUrl: job boards with a public API", () => {
  const id = "0f0e0d0c-1111-2222-3333-444455556666";
  assert.deepEqual(parseAtsJobUrl("https://job-boards.greenhouse.io/acme/jobs/123"), { ats: "greenhouse", slug: "acme", id: "123" });
  assert.deepEqual(parseAtsJobUrl("https://boards.greenhouse.io/embed/job_app?for=acme&token=123"), { ats: "greenhouse", slug: "acme", id: "123" });
  assert.deepEqual(parseAtsJobUrl(`https://jobs.lever.co/acme/${id}/apply`), { ats: "lever", slug: "acme", id });
  assert.deepEqual(parseAtsJobUrl(`https://jobs.ashbyhq.com/Acme%20Co/${id}`), { ats: "ashby", slug: "Acme Co", id });
  const wd = { ats: "workday", host: "shipt.wd1.myworkdayjobs.com", tenant: "shipt", site: "Shipt_External" };
  assert.deepEqual(parseAtsJobUrl("https://shipt.wd1.myworkdayjobs.com/en-US/Shipt_External/job/Sr-Product-Manager_R4140"), { ...wd, path: "/job/Sr-Product-Manager_R4140" });
  assert.deepEqual(parseAtsJobUrl("https://shipt.wd1.myworkdayjobs.com/Shipt_External/job/Remote/PM_R1/apply"), { ...wd, path: "/job/Remote/PM_R1" });
  for (const u of ["en-US/Shipt_External/details/PM_R1?q=product", "Shipt_External/details/PM_R1", "Shipt_External/job/PM_R1/apply/applyManually?source=LinkedIn"])
    assert.deepEqual(parseAtsJobUrl(`https://shipt.wd1.myworkdayjobs.com/${u}`), { ...wd, path: "/job/PM_R1" }, u);
  assert.equal(parseAtsJobUrl("https://shipt.wd1.myworkdayjobs.com/en-US/Shipt_External"), null);
  assert.equal(parseAtsJobUrl("https://myworkdayjobs.com.evil.com/a/job/b"), null);
});

const body = "Own the roadmap for the measurement platform. ".repeat(8);
const page = (ld: string) => `<html><head><script type="application/ld+json">${ld}</script></head><body>x</body></html>`;

test("jobPostingFromHtml reads the structured block, nested or not", () => {
  const job = {
    "@type": "JobPosting",
    title: "Director, R&amp;D Product",
    hiringOrganization: { "@type": "Organization", name: "Acme" },
    description: `<p>${body}</p><ul><li>Lead</li></ul>`,
    jobLocation: [{ address: { addressLocality: "Minneapolis", addressRegion: "MN" } }],
    jobLocationType: "TELECOMMUTE",
    baseSalary: { currency: "USD", value: { minValue: 200000, maxValue: 260000, unitText: "YEAR" } },
  };
  for (const ld of [job, [job], { "@graph": [{ "@type": "WebSite" }, job] }]) {
    const p = jobPostingFromHtml(page(JSON.stringify(ld)), "https://acme.com/1");
    assert.equal(p?.title, "Director, R&D Product");
    assert.equal(p?.company, "Acme");
    assert.equal(p?.location, "Minneapolis, MN; Remote");
    assert.match(p!.description, /• Lead/);
    assert.match(p!.description, /Posted pay: 200000 to 260000 USD per year/);
  }
});

test("jobPostingFromHtml ignores pages without a usable posting", () => {
  assert.equal(jobPostingFromHtml(page('{"@type":"Organization","name":"Acme"}'), "u"), null);
  assert.equal(jobPostingFromHtml(page("{not json"), "u"), null);
  assert.equal(jobPostingFromHtml(page(JSON.stringify({ "@type": "JobPosting", title: "PM", hiringOrganization: "Acme", description: "Too short" })), "u"), null);
});

test("pageText drops scripts and navigation", () => {
  assert.equal(pageText("<head><title>t</title></head><nav>Menu</nav><script>var a='<p>no</p>'</script><h1>PM</h1><p>Own   it</p>"), "PM\nOwn it");
});

test("employerInHint keeps the named company only", () => {
  assert.ok(employerInHint("Shipt, Inc.", "Gig lifecycle at shipt"));
  assert.ok(employerInHint("Best Buy", "Director of Product, Best Buy"));
  assert.equal(employerInHint("Product Partners", "Senior Product Manager at Shipt"), false);
  assert.equal(employerInHint(null, "x at Shipt"), false);
});

test("greenhouseGuess reads the board from a company careers link", () => {
  assert.deepEqual(greenhouseGuess("https://instacart.careers/job/?gh_jid=8465037"), { ats: "greenhouse", slug: "instacart", id: "8465037" });
  assert.deepEqual(greenhouseGuess("https://www.acme.com/careers/open?gh_jid=12"), { ats: "greenhouse", slug: "acme", id: "12" });
  assert.equal(greenhouseGuess("https://www.acme.com/careers/open"), null);
});

test("splitHint separates role and company", () => {
  assert.deepEqual(splitHint("Gig lifecycle at Shipt"), { role: "Gig lifecycle", company: "Shipt" });
  assert.equal(splitHint("Shipt"), null);
});

test("rankTitles finds a partly remembered title and drops the rest", () => {
  const titles = ["Product Manager", "Director of Product Management - Gig Lifecycle", "Senior Engineer"].map((title) => ({ title }));
  assert.deepEqual(rankTitles("Gig lifecycle", titles).map((t) => t.title), ["Director of Product Management - Gig Lifecycle"]);
  assert.deepEqual(rankTitles("Sr. Product Manager", [{ title: "Senior Product Manager, Ads" }, { title: "Senior Product Manager" }]).map((t) => t.title), ["Senior Product Manager", "Senior Product Manager, Ads"]);
  assert.deepEqual(rankTitles("Data Scientist", titles), []);
});

test("slugMatches ties a board to its company", () => {
  assert.ok(slugMatches("shipt", "Shipt, Inc."));
  assert.ok(slugMatches("generalmills", "General Mills"));
  assert.equal(slugMatches("instacart", "Shipt"), false);
});
