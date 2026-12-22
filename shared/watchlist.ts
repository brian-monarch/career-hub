/** Industry groups the watchlist is organized into, in the order they are shown. Stored in companies.segment. */
export const GROUPS = [
  "Retail & E-commerce",
  "Sports, Golf & Outdoor",
  "Ad Tech & Retail Media",
  "Data & Analytics",
  "Delivery & Marketplaces",
  "Media & Consumer Tech",
  "Travel & Hospitality",
  "Food & Consumer Goods",
  "Healthcare",
  "Software & Fintech",
  "Other",
] as const;
export type Group = (typeof GROUPS)[number];

/** Heading for companies that have no group yet. */
export const UNSORTED = "Not sorted yet";

/**
 * Where someone could do a job there: a Twin Cities office, remote in the US, both, or neither.
 * Stored in companies.location_policy as "local", "remote", "local,remote" or "elsewhere". Null means nobody has checked.
 */
export type Places = { local: boolean; remote: boolean };

export function readPlaces(policy: string | null | undefined): Places | null {
  if (!policy) return null;
  const parts = policy.split(",").map((s) => s.trim());
  return { local: parts.includes("local"), remote: parts.includes("remote") };
}

export function writePlaces({ local, remote }: Places): string {
  return [local && "local", remote && "remote"].filter(Boolean).join(",") || "elsewhere";
}

export type PlaceFilter = "all" | "local" | "remote";

export function matchesPlace(policy: string | null | undefined, filter: PlaceFilter): boolean {
  return filter === "all" || Boolean(readPlaces(policy)?.[filter]);
}

export const isSorted = (c: { segment: string | null; location_policy: string | null }) =>
  (GROUPS as readonly string[]).includes(c.segment ?? "") && c.location_policy !== null;

/** Splits companies into groups in display order, leaving out empty ones. Unsorted companies come first so they get noticed. */
export function groupCompanies<T extends { segment: string | null }>(companies: T[]): { name: string; companies: T[] }[] {
  const known = GROUPS as readonly string[];
  return [UNSORTED, ...GROUPS]
    .map((name) => ({
      name,
      companies: companies.filter((c) => (known.includes(c.segment ?? "") ? c.segment : UNSORTED) === name),
    }))
    .filter((g) => g.companies.length > 0);
}
