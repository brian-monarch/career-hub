import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { SearchProfile } from "../shared/jobs.js";

/** Cheap first pass so the full (Opus) score is spent only on the most promising roles. */
const TRIAGE_MODEL = "claude-haiku-5-5";

const TriageSchema = z.object({
  scores: z.array(z.object({ n: z.number().int().describe("The role's number from the list."), score: z.number().int().describe("1-10") })),
});

export type TriageItem = { id: string; title: string; company: string; location: string | null; comp: string | null; snippet: string | null };

function profileLines(p: SearchProfile) {
  return [
    p.headline ?? "",
    `Target titles: ${p.target_titles.join(", ")}`,
    `Target levels: ${p.target_levels.join(", ") || "not set"}`,
    `Domains (preferences): ${p.domains.join(", ") || "not set"}`,
    `Locations: ${p.locations.join(", ")}; remote ${p.remote_ok ? "welcome" : "not wanted"}`,
    `Comp floors: $${Math.round((p.comp_floor_ideal ?? 0) / 1000)}k ideal role, $${Math.round((p.comp_floor_good ?? 0) / 1000)}k good role`,
    `Deal breakers: ${p.deal_breakers ?? "none"}`,
    `Boosts: ${p.boosts ?? "none"}`,
  ].join("\n");
}

/** Returns a 1-10 rough fit per item id. Items the model skips get no score. */
export async function triage(profile: SearchProfile, items: TriageItem[]): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  if (!items.length) return scores;
  const list = items
    .map(
      (it, i) =>
        `${i + 1}. ${it.title} | ${it.company} | ${it.location ?? "location not stated"}${it.comp ? ` | ${it.comp}` : ""}\n${(it.snippet ?? "").replace(/\s+/g, " ").slice(0, 600)}`,
    )
    .join("\n\n");
  const res = await new Anthropic().beta.messages.parse({
    model: TRIAGE_MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: betaZodOutputFormat(TriageSchema) },
    system:
      "You pre-screen job listings for one senior product leader. For each numbered listing give a rough 1-10 fit: 8-10 clearly his target level, function and location; 5-7 plausible; 1-4 wrong level, wrong function (not product management), wrong location, or a deal breaker. Judge only from what is shown. Score every listing.",
    messages: [{ role: "user", content: `<profile>\n${profileLines(profile)}\n</profile>\n\n<listings>\n${list}\n</listings>` }],
  });
  for (const s of res.parsed_output?.scores ?? []) {
    const item = items[s.n - 1];
    if (item) scores.set(item.id, Math.min(10, Math.max(1, Math.round(s.score))));
  }
  return scores;
}
