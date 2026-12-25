import { isProductLeadershipTitle, isWorkdayHost, safeUrl, yearlyDollars, type AtsConfig, type AtsKind, type ScannedJob } from "../shared/jobs.js";
import { htmlToText, rankTitles, type AtsJobRef, type LinkedPosting } from "../shared/job-link.js";

const UA = { "user-agent": "CareerHub/1.0 (personal job tracker)", accept: "application/json" };
const MAX_DETAILS = 12;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const go = () => fetch(url, { ...init, headers: { ...UA, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(15000) });
  let res = await go();
  // A bot check is a refusal, not a rate limit: asking again won't help, and we don't try to get past it.
  if (res.headers.get("cf-mitigated") === "challenge") throw new Error(`${new URL(url).host} returned ${res.status} (bot check)`);
  for (let retry = 1; res.status === 429 && retry <= 2; retry++) {
    // Rate limited: honour Retry-After (capped), backing off, then give up politely.
    const wait = Math.min(Number(res.headers.get("retry-after")) || 4 * retry, 10) * 1000;
    await sleep(wait);
    res = await go();
  }
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return (await res.json()) as T;
}

async function greenhouse(cfg: AtsConfig, kw?: string[]): Promise<{ scanned: number; jobs: ScannedJob[] }> {
  type GH = { jobs: { id: number; title: string; absolute_url: string; location?: { name: string }; updated_at?: string; first_published?: string; content?: string }[] };
  const data = await getJson<GH>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(cfg.slug ?? "")}/jobs?content=true`);
  const jobs = data.jobs
    .filter((j) => isProductLeadershipTitle(j.title, kw))
    .map((j) => ({
      external_id: String(j.id),
      title: j.title,
      url: safeUrl(j.absolute_url),
      location: j.location?.name ?? null,
      posted_at: j.first_published ?? j.updated_at ?? null,
      description: htmlToText(j.content),
      comp_min: null,
      comp_max: null,
    }));
  return { scanned: data.jobs.length, jobs };
}

type LeverJob = {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt?: number;
  categories?: { location?: string; allLocations?: string[] };
  descriptionPlain?: string;
  lists?: { text: string; content: string }[];
  additionalPlain?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
};
const leverLocation = (j: LeverJob) => j.categories?.allLocations?.join("; ") ?? j.categories?.location ?? null;
const leverDescription = (j: LeverJob) =>
  [j.descriptionPlain, ...(j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain].filter(Boolean).join("\n\n");
const leverPay = (j: LeverJob) =>
  j.salaryRange?.min || j.salaryRange?.max
    ? `Posted pay: ${[j.salaryRange.min, j.salaryRange.max].filter(Boolean).join(" to ")} ${j.salaryRange.currency ?? ""} ${j.salaryRange.interval ?? ""}`.trim()
    : null;

async function lever(cfg: AtsConfig, kw?: string[]): Promise<{ scanned: number; jobs: ScannedJob[] }> {
  const data = await getJson<LeverJob[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(cfg.slug ?? "")}?mode=json`);
  const jobs = data
    .filter((j) => isProductLeadershipTitle(j.text, kw))
    .map((j) => ({
      external_id: j.id,
      title: j.text,
      url: safeUrl(j.hostedUrl),
      location: leverLocation(j),
      posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      description: leverDescription(j),
      ...yearlyDollars(j.salaryRange),
    }));
  return { scanned: data.length, jobs };
}

type AshbyBoard = {
  jobs: {
    id: string;
    title: string;
    jobUrl: string;
    location?: string;
    isRemote?: boolean;
    publishedAt?: string;
    descriptionPlain?: string;
    compensation?: { compensationTierSummary?: string; summaryComponents?: { compensationType: string; interval?: string; currencyCode?: string; minValue?: number; maxValue?: number }[] };
  }[];
};
const ashbyUrl = (slug: string) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`;
const ashbyLocation = (j: AshbyBoard["jobs"][number]) => [j.location, j.isRemote ? "Remote" : null].filter(Boolean).join(" · ") || null;

async function ashby(cfg: AtsConfig, kw?: string[]): Promise<{ scanned: number; jobs: ScannedJob[] }> {
  const data = await getJson<AshbyBoard>(ashbyUrl(cfg.slug ?? ""));
  const jobs = data.jobs
    .filter((j) => isProductLeadershipTitle(j.title, kw))
    .map((j) => {
      const salary = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary");
      return {
        external_id: j.id,
        title: j.title,
        url: safeUrl(j.jobUrl),
        location: ashbyLocation(j),
        posted_at: j.publishedAt ?? null,
        description: j.descriptionPlain ?? null,
        ...yearlyDollars(salary && { min: salary.minValue, max: salary.maxValue, currency: salary.currencyCode, interval: salary.interval }),
      };
    });
  return { scanned: data.jobs.length, jobs };
}

async function workday(cfg: AtsConfig, kw?: string[]): Promise<{ scanned: number; jobs: ScannedJob[] }> {
  if (!cfg.host || !cfg.tenant || !cfg.site) throw new Error("Workday needs host, tenant and site");
  if (!isWorkdayHost(cfg.host)) throw new Error(`${cfg.host} is not a Workday board (expected *.myworkdayjobs.com)`);
  const base = `https://${cfg.host}/wday/cxs/${cfg.tenant}/${cfg.site}`;
  type WDList = { total: number; jobPostings: { title: string; externalPath: string; locationsText?: string; postedOn?: string; bulletFields?: string[] }[] };
  const found: WDList["jobPostings"] = [];
  let scanned = 0;
  // Workday rate-limits hard, so keep this to a few sequential requests: one search, up to 3 pages.
  for (let offset = 0; offset < 60; offset += 20) {
    if (offset) await sleep(500);
    const page = await getJson<WDList>(`${base}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept-language": "en-US" },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: "product" }),
    });
    scanned += page.jobPostings.length;
    for (const p of page.jobPostings) if (!found.some((f) => f.externalPath === p.externalPath)) found.push(p);
    if (offset + 20 >= page.total) break;
  }
  const matches = found.filter((p) => isProductLeadershipTitle(p.title, kw)).slice(0, MAX_DETAILS);
  type WDDetail = { jobPostingInfo: { id?: string; jobReqId?: string; jobDescription?: string; location?: string; externalUrl?: string; startDate?: string } };
  const jobs: ScannedJob[] = [];
  for (const p of matches) {
    await sleep(300);
    const d = await getJson<WDDetail>(`${base}${p.externalPath}`).catch(() => null);
    const info = d?.jobPostingInfo;
    jobs.push({
        external_id: info?.jobReqId ?? p.bulletFields?.[0] ?? p.externalPath,
        title: p.title,
        url: safeUrl(info?.externalUrl) ?? `https://${cfg.host}/${cfg.site}${p.externalPath}`,
        location: info?.location ?? p.locationsText ?? null,
        posted_at: info?.startDate ?? null,
        description: htmlToText(info?.jobDescription),
        comp_min: null,
        comp_max: null,
      });
  }
  return { scanned, jobs };
}

export const ADAPTERS: Record<AtsKind, (cfg: AtsConfig, kw?: string[]) => Promise<{ scanned: number; jobs: ScannedJob[] }>> = {
  greenhouse,
  lever,
  ashby,
  workday,
};

const nameFromSlug = (slug: string) => slug.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Reads one posting from a job board's public API. Null when it is gone or has no description. */
export async function readAtsJob(ref: AtsJobRef, url: string): Promise<LinkedPosting | null> {
  const done = (p: { title?: string; company?: string | null; location?: string | null; description?: string | null }): LinkedPosting | null =>
    p.title && p.description
      ? { title: p.title, company: p.company || nameFromSlug(ref.ats === "workday" ? ref.tenant : ref.slug), location: p.location || null, description: p.description, url }
      : null;

  if (ref.ats === "greenhouse") {
    const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.slug)}`;
    const [job, board] = await Promise.all([
      getJson<{ title: string; location?: { name?: string }; content?: string; company_name?: string }>(`${base}/jobs/${ref.id}`),
      getJson<{ name?: string }>(base).catch(() => null),
    ]);
    return done({ title: job.title, company: job.company_name ?? board?.name, location: job.location?.name, description: htmlToText(job.content) });
  }
  if (ref.ats === "lever") {
    const job = await getJson<LeverJob>(`https://api.lever.co/v0/postings/${encodeURIComponent(ref.slug)}/${ref.id}`);
    return done({ title: job.text, location: leverLocation(job), description: [leverDescription(job), leverPay(job)].filter(Boolean).join("\n\n") });
  }
  if (ref.ats === "ashby") {
    const board = await getJson<AshbyBoard>(ashbyUrl(ref.slug));
    const job = board.jobs.find((j) => j.id.toLowerCase() === ref.id.toLowerCase());
    if (!job) return null;
    const pay = job.compensation?.compensationTierSummary;
    return done({ title: job.title, location: ashbyLocation(job), description: [job.descriptionPlain, pay && `Posted pay: ${pay}`].filter(Boolean).join("\n\n") });
  }
  if (!isWorkdayHost(ref.host)) return null;
  const d = await getJson<{ jobPostingInfo?: { title?: string; location?: string; additionalLocations?: string[]; jobDescription?: string }; hiringOrganization?: { name?: string } }>(
    `https://${ref.host}/wday/cxs/${ref.tenant}/${ref.site}${ref.path}`,
    { headers: { "accept-language": "en-US" } },
  );
  const info = d.jobPostingInfo;
  return done({
    title: info?.title,
    company: d.hiringOrganization?.name,
    location: [info?.location, ...(info?.additionalLocations ?? [])].filter(Boolean).slice(0, 5).join("; "),
    description: htmlToText(info?.jobDescription),
  });
}

/**
 * Finds a role by title on a company's own board. This sees a job the minute it is posted,
 * well before search engines do. Returns the best title matches, unread.
 */
export async function searchBoard(ats: AtsKind, cfg: AtsConfig, role: string): Promise<{ ref: AtsJobRef; url: string; title: string }[]> {
  const slug = cfg.slug ?? "";
  if (ats === "greenhouse") {
    const d = await getJson<{ jobs: { id: number; title: string; absolute_url: string }[] }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`);
    return rankTitles(role, d.jobs).map((j) => ({ ref: { ats, slug, id: String(j.id) }, title: j.title, url: safeUrl(j.absolute_url) ?? `https://job-boards.greenhouse.io/${slug}/jobs/${j.id}` }));
  }
  if (ats === "lever") {
    const d = await getJson<LeverJob[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`);
    return rankTitles(role, d.map((j) => ({ ...j, title: j.text }))).map((j) => ({ ref: { ats, slug, id: j.id }, title: j.title, url: safeUrl(j.hostedUrl) ?? `https://jobs.lever.co/${slug}/${j.id}` }));
  }
  if (ats === "ashby") {
    const d = await getJson<AshbyBoard>(ashbyUrl(slug));
    return rankTitles(role, d.jobs).map((j) => ({ ref: { ats, slug, id: j.id }, title: j.title, url: safeUrl(j.jobUrl) ?? `https://jobs.ashbyhq.com/${slug}/${j.id}` }));
  }
  const { host, tenant, site } = cfg;
  if (!host || !tenant || !site || !isWorkdayHost(host)) return [];
  const d = await getJson<{ jobPostings: { title: string; externalPath: string }[] }>(`https://${host}/wday/cxs/${tenant}/${site}/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", "accept-language": "en-US" },
    body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: role }),
  });
  return rankTitles(role, d.jobPostings.filter((j) => j.title && j.externalPath)).map((j) => ({
    ref: { ats, host, tenant, site, path: j.externalPath },
    title: j.title,
    url: `https://${host}/${site}${j.externalPath}`,
  }));
}
