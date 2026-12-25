/** Job-board helpers with no dependencies, safe to bundle in the browser. */

/** Posting found by a watchlist scan, before scoring. */
export type ScannedJob = {
  external_id: string;
  title: string;
  url: string | null;
  location: string | null;
  posted_at: string | null;
  description: string | null;
  comp_min: number | null;
  comp_max: number | null;
};

export type AtsKind = "greenhouse" | "lever" | "ashby" | "workday";
export type AtsConfig = { slug?: string; host?: string; tenant?: string; site?: string };

/** Reads a public careers URL and works out which job board it is. */
export function detectAts(rawUrl: string): { ats: AtsKind; ats_config: AtsConfig } | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  if (host.endsWith("greenhouse.io")) {
    const slug = u.searchParams.get("for") ?? (host.startsWith("boards-api") ? seg[2] : seg[0]);
    return slug ? { ats: "greenhouse", ats_config: { slug } } : null;
  }
  if (host === "jobs.lever.co" || host === "api.lever.co") {
    const slug = host === "api.lever.co" ? seg[2] : seg[0];
    return slug ? { ats: "lever", ats_config: { slug } } : null;
  }
  if (host === "jobs.ashbyhq.com") return seg[0] ? { ats: "ashby", ats_config: { slug: seg[0] } } : null;
  if (host.endsWith("myworkdayjobs.com")) {
    const tenant = host.split(".")[0];
    // https://{tenant}.wd5.myworkdayjobs.com/en-US/{site}/... or /{site}
    const parts = seg[0] && /^[a-z]{2}-[A-Z]{2}$/.test(seg[0]) ? seg.slice(1) : seg;
    const site = parts[0] === "wday" ? parts[3] : parts[0];
    return site ? { ats: "workday", ats_config: { host, tenant, site } } : null;
  }
  return null;
}

/** Default title filter for scans: product leadership roles. */
export const DEFAULT_TITLE_KEYWORDS = ["product"];
const SENIORITY = /\b(director|head of|vice president|vp|group product manager|gpm|senior director|sr\.? director|principal)\b/i;
const EXCLUDE = /\b(product marketing|product design|designer|engineer|engineering manager|counsel|sales|intern)\b/i;

export function isProductLeadershipTitle(title: string, keywords = DEFAULT_TITLE_KEYWORDS): boolean {
  const t = title.toLowerCase();
  return keywords.some((k) => t.includes(k.toLowerCase())) && SENIORITY.test(title) && !EXCLUDE.test(title);
}

/** Workday boards live on {tenant}.wd{n}.myworkdayjobs.com. Anything else is refused before the server fetches it. */
export function isWorkdayHost(host: string | undefined): boolean {
  return Boolean(host && /^[a-z0-9-]+\.wd\d{1,3}\.myworkdayjobs\.com$/i.test(host));
}

/** Keeps a link only if it is plain http(s); job links come from outside sources. */
export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const COMPANY_NOISE = /\b(the|inc|llc|ltd|corp|corporation|co|company|companies|plc|group|holdings|us|usa)\b/g;
/** Well-known brands that job sites list under a legal name sharing no words with the brand (keys are cleaned names). */
const BRAND_OF: Record<string, string> = {
  "recreational equipment": "rei",
  "international business machines": "ibm",
  "united parcel service": "ups",
  "minnesota mining and manufacturing": "3m",
};
function companyKey(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\bco-op\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(COMPANY_NOISE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return BRAND_OF[key] ?? key;
}

/** True when a job site's employer name is the watchlist company (e.g. "Best Buy Co., Inc." for "Best Buy"). */
export function employerMatches(employer: string | null | undefined, company: string): boolean {
  if (!employer) return false;
  const e = companyKey(employer);
  const c = companyKey(company);
  if (!e || !c) return false;
  return e === c || e.startsWith(`${c} `) || c.startsWith(`${e} `);
}

/** Dismiss reason for a posting that was taken down. It says nothing about his taste. */
export const UNAVAILABLE_REASON = "No longer available";

/** Whether a dismissal should teach scoring about his taste. */
export function reasonTunesScoring(reason: string | null | undefined) {
  return reason !== UNAVAILABLE_REASON;
}

/** Pay as whole dollars: the database stores integers, and pay worked out from an hourly or monthly rate can have cents. */
export function wholeDollars(n: number | null | undefined): number | null {
  return n == null || !Number.isFinite(n) ? null : Math.round(n);
}

type Pay = { comp_min: number | null; comp_max: number | null };
/** Below this it's an hourly or monthly rate, not a year's pay. */
const YEARLY_FROM = 10_000;

/** A job board's pay range, only when it is yearly and in dollars. A missing currency or period is taken as both. */
export function yearlyDollars(r: { min?: number | null; max?: number | null; currency?: string | null; interval?: string | null } | null | undefined): Pay {
  const usable = r && (!r.currency || r.currency.toUpperCase() === "USD") && (!r.interval || /year|annual/i.test(r.interval));
  return { comp_min: usable ? (r.min ?? null) : null, comp_max: usable ? (r.max ?? null) : null };
}

/**
 * The pay to keep once a role is scored: what the description says, else what the job board listed. Boards often
 * give pay in its own field and leave it out of the description.
 */
export function keepPay(read: Pay, listed: Partial<Pay>): Pay {
  if (read.comp_min != null || read.comp_max != null) return { comp_min: read.comp_min, comp_max: read.comp_max };
  const yearly = (n: number | null | undefined) => (n != null && n >= YEARLY_FROM ? wholeDollars(n) : null);
  return { comp_min: yearly(listed.comp_min), comp_max: yearly(listed.comp_max) };
}

/** "$180,000 to $220,000 a year", for the scorer, or undefined when the job board listed no yearly pay. */
export function listedPay(listed: Partial<Pay>): string | undefined {
  const p = keepPay({ comp_min: null, comp_max: null }, listed);
  const ends = [...new Set([p.comp_min, p.comp_max].filter((n) => n != null))].map((n) => `$${n.toLocaleString("en-US")}`);
  return ends.length ? `${ends.join(" to ")} a year` : undefined;
}
