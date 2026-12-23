/** Reading a job from its link: URL and page parsing with no dependencies, safe to bundle in the browser. */

/** A posting read from a link, before scoring. */
export type LinkedPosting = {
  title: string;
  company: string;
  location: string | null;
  description: string;
  /** The page it was read from. */
  url: string;
};

export type JobLinkResponse =
  /** Read straight from the link. */
  | { status: "read"; posting: LinkedPosting }
  /** Found by name somewhere else, so he picks the right one before it is scored. */
  | { status: "choose"; postings: LinkedPosting[] }
  /** Nothing readable; `next` is what to ask him for. */
  | { status: "unreadable"; message: string; next: "fix_link" | "add_name" | "paste" };

/**
 * Sites whose terms and robots rules refuse automated reading. The server never requests these pages:
 * the same posting is found on the company's own careers site or through the job-site API instead.
 */
const NO_READ_SITES = ["linkedin.com", "lnkd.in", "indeed.com", "glassdoor.com"];

const hostOf = (raw: string) => {
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return "";
  }
};

export function isNoReadSite(url: string): boolean {
  const host = hostOf(url);
  return NO_READ_SITES.some((s) => host === s || host.endsWith(`.${s}`));
}

/**
 * Cleans what was pasted into one stable link: finds the URL inside shared text ("Check out this job … https://…"),
 * adds a missing https://, reduces LinkedIn links to /jobs/view/<id>, and drops tracking parameters.
 */
export function normalizeJobUrl(raw: string): string | null {
  const text = raw.trim();
  const found = text.match(/https?:\/\/[^\s<>"]+/i)?.[0].replace(/[).,;]+$/, "");
  const candidate = found ?? (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(text) ? `https://${text}` : null);
  if (!candidate) return null;
  let u: URL;
  try {
    u = new URL(candidate);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (/(^|\.)linkedin\.com$/i.test(u.hostname)) {
    const id = u.searchParams.get("currentJobId") ?? u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1];
    if (id && /^\d+$/.test(id)) return `https://www.linkedin.com/jobs/view/${id}/`;
  }
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_.*|trk|trackingid|refid|ref|src|source|gh_src|lever-source.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(k)) u.searchParams.delete(k);
  }
  u.hash = "";
  return u.toString();
}

/** Role and company when the link spells them out, e.g. /jobs/view/director-of-product-at-acme-4012345678 or a Workday link. */
export function hintFromUrl(raw: string): string | null {
  const ats = parseAtsJobUrl(raw);
  if (ats?.ats === "workday") {
    const title = decodeURIComponent(ats.path.split("/").pop() ?? "").replace(/_[^_]*$/, "").replace(/-+/g, " ").trim();
    return title ? `${title} at ${ats.tenant}` : null;
  }
  const slug = raw.match(/linkedin\.com\/(?:comm\/)?jobs\/view\/([^/?#]*[a-z][^/?#]*)-\d{6,}/i)?.[1];
  if (!slug) return null;
  try {
    return decodeURIComponent(slug).replace(/-/g, " ").trim() || null;
  } catch {
    return null;
  }
}

/** One posting on a job board with a public API. */
export type AtsJobRef =
  | { ats: "greenhouse"; slug: string; id: string }
  | { ats: "lever"; slug: string; id: string }
  | { ats: "ashby"; slug: string; id: string }
  | { ats: "workday"; host: string; tenant: string; site: string; path: string };

export function parseAtsJobUrl(raw: string): AtsJobRef | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") {
    if (seg[0] === "embed") {
      const slug = u.searchParams.get("for");
      const id = u.searchParams.get("token");
      return slug && id && /^\d+$/.test(id) ? { ats: "greenhouse", slug, id } : null;
    }
    return seg[1] === "jobs" && /^\d+$/.test(seg[2] ?? "") ? { ats: "greenhouse", slug: seg[0], id: seg[2] } : null;
  }
  if (host === "jobs.lever.co") return uuid.test(seg[1] ?? "") ? { ats: "lever", slug: seg[0], id: seg[1] } : null;
  if (host === "jobs.ashbyhq.com") return uuid.test(seg[1] ?? "") ? { ats: "ashby", slug: decodeURIComponent(seg[0]), id: seg[1] } : null;
  if (/^[a-z0-9-]+\.wd\d{1,3}\.myworkdayjobs\.com$/.test(host)) {
    const parts = /^[a-z]{2}-[A-Z]{2}$/.test(seg[0] ?? "") ? seg.slice(1) : seg;
    if ((parts[1] !== "job" && parts[1] !== "details") || parts.length < 3) return null;
    // Both /job/<place>/<title_id> and /details/<title_id> (opened from the job list) work; the API only knows /job/.
    const end = parts.findIndex((p, i) => i > 2 && p === "apply");
    const path = parts.slice(2, end === -1 ? undefined : end);
    return { ats: "workday", host, tenant: host.split(".")[0], site: parts[0], path: `/job/${path.join("/")}` };
  }
  return null;
}

/**
 * Company careers pages backed by Greenhouse carry the job number as ?gh_jid=. The board name is nearly always the
 * company's domain name, so acme.com/careers?gh_jid=1 is worth trying as board "acme".
 */
export function greenhouseGuess(raw: string): AtsJobRef | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const id = u.searchParams.get("gh_jid");
  const slug = u.hostname.toLowerCase().split(".").slice(0, -1).filter((p) => !/^(www|careers?|jobs?|boards|co|com)$/.test(p)).pop();
  return id && /^\d+$/.test(id) && slug ? { ats: "greenhouse", slug, id } : null;
}

export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const decoded = html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return decoded
    .replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A page's readable text, without scripts, styles and navigation. */
export function pageText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|nav|footer|head|template)\b[\s\S]*?<\/\1\s*>/gi, " ");
  return (htmlToText(body) ?? "")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Json = Record<string, unknown>;
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function findJobPosting(node: unknown, depth = 0): Json | null {
  if (!node || typeof node !== "object" || depth > 4) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findJobPosting(n, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const o = node as Json;
  if (asArray(o["@type"]).includes("JobPosting")) return o;
  return findJobPosting(o["@graph"], depth + 1) ?? findJobPosting(o.mainEntity, depth + 1);
}

/** Reads the schema.org JobPosting block that most careers sites publish for Google for Jobs. */
export function jobPostingFromHtml(html: string, url: string): LinkedPosting | null {
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      try {
        // Some sites leave raw line breaks inside strings, which strict JSON refuses.
        data = JSON.parse(m[1].trim().replace(/[\u0000-\u001f]+/g, " "));
      } catch {
        continue;
      }
    }
    const job = findJobPosting(data);
    if (!job) continue;
    const title = htmlToText(str(job.title) ?? str(job.name));
    const org = job.hiringOrganization;
    const company = htmlToText(str(org) ?? str((asArray(org)[0] as Json | undefined)?.name));
    const body = htmlToText(str(job.description));
    if (!title || !company || !body || body.length < 200) continue;
    const places = asArray(job.jobLocation)
      .map((p) => {
        const a = (p as Json | null)?.address;
        if (typeof a === "string") return str(a);
        const parts = [str((a as Json | undefined)?.addressLocality), str((a as Json | undefined)?.addressRegion)].filter(Boolean);
        return parts.join(", ") || null;
      })
      .filter((p): p is string => Boolean(p));
    if (asArray(job.jobLocationType).includes("TELECOMMUTE")) places.push("Remote");
    const pay = payLine(job.baseSalary);
    return {
      title,
      company,
      location: [...new Set(places)].slice(0, 5).join("; ") || null,
      description: [body, pay].filter(Boolean).join("\n\n"),
      url,
    };
  }
  return null;
}

/** Pay is often only in the structured block, not in the description text. */
function payLine(raw: unknown): string | null {
  const s = asArray(raw)[0] as Json | undefined;
  if (!s || typeof s !== "object") return null;
  const v = (typeof s.value === "object" && s.value ? s.value : s) as Json;
  const lo = Number(v.minValue ?? v.value) || null;
  const hi = Number(v.maxValue) || null;
  if (!lo && !hi) return null;
  const amount = [lo, hi].filter(Boolean).join(" to ");
  return `Posted pay: ${amount} ${str(s.currency) ?? ""} per ${(str(v.unitText) ?? "year").toLowerCase()}`.replace(/ {2,}/g, " ");
}

/** Splits "Director of Product at Acme" into role and company. */
export function splitHint(hint: string): { role: string; company: string } | null {
  const m = hint.match(/^(.+)\s+at\s+(.+)$/i);
  return m ? { role: m[1].trim(), company: m[2].trim() } : null;
}

const TITLE_SHORT: Record<string, string> = { sr: "senior", jr: "junior", mgr: "manager", dir: "director", vp: "vice president", pm: "product manager" };
const titleWords = (s: string) =>
  s.toLowerCase().split(/[^a-z0-9]+/).flatMap((w) => (TITLE_SHORT[w] ?? w).split(" ")).filter((w) => w && !["of", "the", "and", "a", "for", "in"].includes(w));

/** How much of the role he typed appears in a job title, 0 to 1. */
export function titleMatch(role: string, title: string): number {
  const want = [...new Set(titleWords(role))];
  const have = new Set(titleWords(title));
  return want.length ? want.filter((w) => have.has(w)).length / want.length : 0;
}

/** Whether two titles name the same role, allowing small wording differences ("Sr." or a "- Remote" suffix). */
export function sameTitle(a: string, b: string): boolean {
  return Math.min(titleMatch(a, b), titleMatch(b, a)) >= 0.8;
}

/** Titles worth offering for the role he typed, best first. Shorter titles win ties, being closer to what he typed. */
export function rankTitles<T extends { title: string }>(role: string, jobs: T[]): T[] {
  return jobs
    .map((job) => ({ job, score: titleMatch(role, job.title) }))
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score || a.job.title.length - b.job.title.length)
    .map((x) => x.job);
}

/** Whether a job board's slug belongs to the company, e.g. "shipt" for "Shipt, Inc.". */
export function slugMatches(slug: string, company: string): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
  const s = flat(slug);
  const first = flat(company.split(/[\s,]+/)[0]);
  return Boolean(s) && (s === flat(company) || (first.length > 2 && s.startsWith(first)) || (s.length > 3 && flat(company).startsWith(s)));
}

const HINT_NOISE = new Set(["product", "manager", "director", "senior", "principal", "group", "lead", "head", "vice", "president", "with", "from", "role", "jobs", "remote"]);

/** Whether a search result plausibly is the employer in his "role at company" note. */
export function employerInHint(employer: string | null | undefined, hint: string): boolean {
  const words = (s: string) => s.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  const after = hint.match(/(?:\bat\b|@|,|\||\s-\s)\s*([^,|@]+)$/i)?.[1];
  const want = words(after ?? hint).filter((w) => w.length > 2 && !HINT_NOISE.has(w));
  const have = new Set(words(employer ?? ""));
  return want.some((w) => have.has(w));
}
