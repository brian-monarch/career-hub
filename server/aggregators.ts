import { isProductLeadershipTitle, type ScannedJob, type SearchProfile } from "../shared/jobs.js";

/**
 * Job-site search APIs. Each is optional and runs only when its key is set.
 * - JSearch (RapidAPI) indexes Google for Jobs, which carries LinkedIn, Indeed, Glassdoor,
 *   ZipRecruiter and company sites, with full descriptions. Free tier: 200 requests/month.
 * - Adzuna: free API key, US listings, shorter descriptions.
 * Neither scrapes a site directly; both are licensed APIs.
 */
export type SourcedJob = ScannedJob & { company_name: string; source: "jsearch" | "adzuna"; via: string | null };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** Up to two title phrases and one local metro, from Preferences. */
function searchTerms(p: SearchProfile) {
  const titles = (p.target_titles.length ? p.target_titles : ["Director of Product"]).slice(0, 2);
  const metro = p.locations.find((l) => !/remote/i.test(l)) ?? null;
  return { titles, metro, remote: p.remote_ok };
}

export async function jsearch(p: SearchProfile, maxQueries: number): Promise<SourcedJob[]> {
  const key = process.env.JSEARCH_API_KEY;
  if (!key) return [];
  const { titles, metro, remote } = searchTerms(p);
  const queries: { query: string; remote: boolean }[] = [];
  for (const t of titles) {
    if (metro) queries.push({ query: `${t} in ${metro}`, remote: false });
    if (remote) queries.push({ query: t, remote: true });
  }
  type JSJob = {
      job_id: string;
      employer_name: string;
      job_title: string;
      job_apply_link?: string;
      job_google_link?: string;
      job_publisher?: string;
      job_city?: string;
      job_state?: string;
      job_is_remote?: boolean;
      job_posted_at_datetime_utc?: string;
      job_description?: string;
      job_min_salary?: number | null;
      job_max_salary?: number | null;
      job_salary_period?: string | null;
  };
  // v5 of the API (search-v2) nests results under data.jobs; v4 (/search) returned data as the array.
  type JS = { data?: JSJob[] | { jobs?: JSJob[] } };
  const out: SourcedJob[] = [];
  const failures: string[] = [];
  for (const [i, q] of queries.slice(0, maxQueries).entries()) {
    if (i) await sleep(1100); // free tier allows about one request a second
    const url = new URL("https://jsearch.p.rapidapi.com/search-v2");
    url.search = new URLSearchParams({
      query: q.query,
      num_pages: "1",
      country: "us",
      date_posted: "week",
      employment_types: "FULLTIME",
      ...(q.remote ? { work_from_home: "true" } : {}),
    }).toString();
    // JSearch can take 20-40s per search. One slow or failed search should not
    // throw away the others, so failures are collected and the loop goes on.
    let body: JS;
    try {
      const res = await fetch(url, {
        headers: { "x-rapidapi-key": key, "x-rapidapi-host": "jsearch.p.rapidapi.com" },
        signal: AbortSignal.timeout(50000),
      });
      if (!res.ok) throw new Error(`returned ${res.status}${res.status === 429 ? " (rate limit or monthly quota)" : ""}`);
      body = (await res.json()) as JS;
    } catch (err) {
      const msg = (err as Error).name === "TimeoutError" ? "timed out after 50s" : (err as Error).message;
      failures.push(`"${q.query}"${q.remote ? " (remote)" : ""} ${msg}`);
      continue;
    }
    const jobs = Array.isArray(body.data) ? body.data : (body.data?.jobs ?? []);
    for (const j of jobs) {
      if (!isProductLeadershipTitle(j.job_title)) continue;
      const yearly = j.job_salary_period === "YEAR";
      out.push({
        source: "jsearch",
        via: j.job_publisher ?? null,
        external_id: j.job_id,
        company_name: j.employer_name,
        title: j.job_title,
        url: j.job_apply_link ?? j.job_google_link ?? null,
        location: [j.job_city, j.job_state].filter(Boolean).join(", ") + (j.job_is_remote ? " · Remote" : "") || null,
        posted_at: j.job_posted_at_datetime_utc ?? null,
        description: j.job_description ?? null,
        comp_min: yearly ? (j.job_min_salary ?? null) : null,
        comp_max: yearly ? (j.job_max_salary ?? null) : null,
      });
    }
  }
  if (failures.length) {
    // Keep what the other searches found; report the failures in the run log.
    const err = new Error(failures.join("; ")) as Error & { partial?: SourcedJob[] };
    err.partial = out;
    throw err;
  }
  return out;
}

export async function adzuna(p: SearchProfile): Promise<SourcedJob[]> {
  const id = process.env.ADZUNA_APP_ID;
  const key = process.env.ADZUNA_APP_KEY;
  if (!id || !key) return [];
  const { titles, metro, remote } = searchTerms(p);
  type AZ = {
    results?: {
      id: string;
      title: string;
      company?: { display_name?: string };
      location?: { display_name?: string };
      redirect_url?: string;
      created?: string;
      description?: string;
      salary_min?: number;
      salary_max?: number;
      salary_is_predicted?: string;
    }[];
  };
  const searches = [
    ...(metro ? [{ what: titles.join(" OR "), where: metro }] : []),
    ...(remote ? [{ what: `${titles[0]} remote`, where: "" }] : []),
  ];
  const out: SourcedJob[] = [];
  for (const s of searches) {
    const url = new URL("https://api.adzuna.com/v1/api/jobs/us/search/1");
    url.search = new URLSearchParams({
      app_id: id,
      app_key: key,
      results_per_page: "50",
      what_or: s.what.replace(/ OR /g, " "),
      what_and: "product",
      ...(s.where ? { where: s.where, distance: "40" } : {}),
      max_days_old: "7",
      sort_by: "date",
      "content-type": "application/json",
    }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Adzuna returned ${res.status}`);
    const body = (await res.json()) as AZ;
    for (const j of body.results ?? []) {
      const title = stripTags(j.title);
      if (!isProductLeadershipTitle(title) || !j.company?.display_name) continue;
      const real = j.salary_is_predicted !== "1"; // Adzuna estimates salary when none is posted; ignore estimates
      out.push({
        source: "adzuna",
        via: "Adzuna",
        external_id: String(j.id),
        company_name: j.company.display_name,
        title,
        url: j.redirect_url ?? null,
        location: j.location?.display_name ?? null,
        posted_at: j.created ?? null,
        description: j.description ? stripTags(j.description) : null,
        comp_min: real ? (j.salary_min ?? null) : null,
        comp_max: real ? (j.salary_max ?? null) : null,
      });
    }
  }
  return out;
}
