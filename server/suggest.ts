import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { detectAts, SearchProfileSchema, type AtsConfig, type AtsKind } from "../shared/jobs.js";
import { writePlaces } from "../shared/watchlist.js";
import { ADAPTERS } from "./ats.js";
import { FILING_RULES, FilingFields } from "./organize.js";

const MODEL = "claude-opus-5-5";
/** At most this many suggested companies are scanned at once; the rest wait for a removal. */
const MAX_ACTIVE_SUGGESTED = 30;
const PER_REFRESH = 12;

const SuggestionSchema = z.object({
  companies: z.array(
    z.object({
      name: z.string(),
      like: z.string().describe("Which watchlist company or companies it resembles."),
      reason: z.string().describe("One plain sentence: why it fits his culture, reputation, location and role priorities."),
      careers_url: z.string().nullable().describe("The public job board URL if you know it (Greenhouse, Lever, Ashby or myworkdayjobs.com), else null."),
      board_slug: z.string().nullable().describe("Best guess at its Greenhouse/Lever/Ashby board slug, e.g. 'instacart', else null."),
      ...FilingFields,
    }),
  ),
});

type Candidate = z.infer<typeof SuggestionSchema>["companies"][number];

function slugGuesses(c: Candidate) {
  const base = c.name.toLowerCase().replace(/&/g, "and").replace(/['’.,]/g, "");
  return [...new Set([c.board_slug, base.replace(/[^a-z0-9]/g, ""), base.replace(/[^a-z0-9]+/g, "-"), base.split(/\s+/)[0]].filter(Boolean) as string[])];
}

/** Finds a public board that answers for this company. Null when none can be verified. */
async function verifyBoard(c: Candidate): Promise<{ ats: AtsKind; ats_config: AtsConfig; careers_url: string; open_roles: number } | null> {
  const tries: { ats: AtsKind; ats_config: AtsConfig; careers_url: string }[] = [];
  const detected = c.careers_url ? detectAts(c.careers_url) : null;
  if (detected && c.careers_url) tries.push({ ...detected, careers_url: c.careers_url });
  for (const slug of slugGuesses(c)) {
    tries.push({ ats: "greenhouse", ats_config: { slug }, careers_url: `https://job-boards.greenhouse.io/${slug}` });
    tries.push({ ats: "lever", ats_config: { slug }, careers_url: `https://jobs.lever.co/${slug}` });
    tries.push({ ats: "ashby", ats_config: { slug }, careers_url: `https://jobs.ashbyhq.com/${slug}` });
  }
  for (const t of tries) {
    try {
      const { scanned } = await ADAPTERS[t.ats](t.ats_config, ["__no_title_matches__"]);
      if (scanned > 0) return { ...t, open_roles: scanned };
    } catch {
      /* not this board */
    }
  }
  return null;
}

export type SuggestResult = { proposed: number; added: { name: string; reason: string }[]; unverified: string[] };

/**
 * Asks Claude for companies similar to the watchlist (culture, reputation, location, role and domain fit),
 * keeps only those with a job board we can verify and scan, and adds them to the watchlist as "suggested".
 * Companies already in the app, including ones he removed, are never suggested again.
 */
export async function suggestCompanies(db: SupabaseClient, userId: string): Promise<SuggestResult> {
  const [{ data: companies, error }, { data: profileRow }] = await Promise.all([
    db.from("companies").select("name, segment, watchlist, origin").eq("user_id", userId),
    db.from("search_profile").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const profile = SearchProfileSchema.parse(profileRow ?? {});
  const all = companies ?? [];
  const active = all.filter((c) => c.watchlist && c.origin === "suggested").length;
  const room = Math.min(PER_REFRESH, MAX_ACTIVE_SUGGESTED - active);
  if (room <= 0) return { proposed: 0, added: [], unverified: [] };

  const watch = all.filter((c) => c.watchlist && c.origin !== "suggested").map((c) => (c.segment ? `${c.name} (${c.segment})` : c.name));
  const removed = all.filter((c) => !c.watchlist).map((c) => c.name);
  const known = new Set(all.map((c) => c.name.toLowerCase()));

  const res = await new Anthropic().beta.messages.parse({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(SuggestionSchema) },
    system: `You help one senior product leader widen his job search to companies like the ones he already targets. Suggest real US companies (or companies that hire in the US) that resemble his watchlist on:
- culture and reputation: well respected, high performing, good places to work
- location: headquarters or a real office in his metro, or a strong remote-hiring record
- his role and domain priorities: a product organization large enough to have Director-level product roles, ideally in his domains
Prefer companies whose public job board runs on Greenhouse, Lever, Ashby or Workday, and give the board URL or slug when you know it. Do not suggest companies he already has or removed. Mix close matches with a few that fit through his boosts.

Also file each company for his list, and be conservative about its location.
${FILING_RULES}`,
    messages: [
      {
        role: "user",
        content: `<profile>\n${profile.headline ?? ""}\nTarget titles: ${profile.target_titles.join(", ")}\nDomains: ${profile.domains.join(", ")}\nLocations: ${profile.locations.join(", ")}; remote ${profile.remote_ok ? "welcome" : "not wanted"}\nBoosts: ${profile.boosts ?? "none"}\nDeal breakers: ${profile.deal_breakers ?? "none"}\n</profile>\n\n<watchlist>\n${watch.join("\n")}\n</watchlist>\n\n<removed_do_not_suggest>\n${removed.join("\n") || "none"}\n</removed_do_not_suggest>\n\nSuggest ${room * 2} companies.`,
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Company suggestions came back empty. Try again later.");

  const candidates = res.parsed_output.companies.filter((c) => !known.has(c.name.toLowerCase()));
  const verified = await Promise.all(candidates.map(async (c) => ({ c, board: await verifyBoard(c) })));
  const added: SuggestResult["added"] = [];
  const unverified: string[] = [];
  for (const { c, board } of verified) {
    if (!board) {
      unverified.push(c.name);
      continue;
    }
    if (added.length >= room) break;
    const reason = `Like ${c.like}: ${c.reason}`;
    const { error: insErr } = await db.from("companies").insert({
      user_id: userId,
      name: c.name,
      watchlist: true,
      origin: "suggested",
      suggest_reason: reason,
      suggested_at: new Date().toISOString(),
      careers_url: board.careers_url,
      ats: board.ats,
      ats_config: board.ats_config,
      segment: c.group,
      location_policy: writePlaces({ local: c.twin_cities, remote: c.us_remote }),
    });
    if (!insErr) added.push({ name: c.name, reason });
  }
  return { proposed: candidates.length, added, unverified };
}
