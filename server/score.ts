import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { FitSchema, wholeDollars, type Fit, type ScoreRequest } from "../shared/jobs.js";

const MODEL = "claude-opus-5-5";

const SYSTEM = `You assess job postings for one senior product leader's search. Your output decides what he spends time on, so it must be accurate, not flattering and not discouraging.

Score fit 1-10 with these anchors:
- 9-10: the role he is targeting, at his level, in his core domain, location and comp work. Apply this week.
- 7-8: strong fit with one real question (comp not posted, adjacent domain, level slightly off). Worth pursuing.
- 5-6: a stretch or a sideways move; pursue only with a specific reason.
- 1-4: wrong level, wrong function, or a deal breaker.

Rules:
- His domains are preferences, not requirements. A role outside them can still score 7+ when the company matches his boosts (for example well respected, local, tech-oriented, or in an industry he cares about) and he is qualified for the role.
- Judge against his profile, not against an ideal candidate. A posting asking for things he lacks is a gap to frame, not a reason for a low score, unless it is core to the role.
- A low score is about the role's fit, never about his worth. Phrase gaps as what to address or how to position, in plain language.
- Comp: compare total compensation to his floors (base plus typical bonus at that level if only base is posted). If no pay is posted, say so; do not guess a number.
- Location: respect his locations and remote preference. Hybrid in a listed metro is fine; on-site elsewhere is not.
- The posting may be a whole web page copied by hand, with menus, similar jobs and sign-in text around it. Assess only the main posting; when a title or company is given above it, that is the one he means, and his wording may be partial, so extract the full title and company from the page.
- Never invent facts about the company or role that are not in the posting.
- Extract the posting fields exactly as written. Use null where something is not stated.
- Explain the score in score_drivers so he can see exactly which of his preferences moved it, and tune them. Name the preference you compared against (for example "your good-role comp floor" or "your Domains list"). Only suggest preference_tips when his settings and his likely intent seem to disagree.`;

function money(n: number | null | undefined) {
  return n ? `$${Math.round(n / 1000)}k` : "not set";
}

function buildPrompt({ profile: p, posting, dismissals }: ScoreRequest): string {
  const profile = [
    p.headline ?? "",
    `Target titles: ${p.target_titles.join(", ") || "not set"}`,
    `Target levels: ${p.target_levels.join(", ") || "not set"}`,
    `Domains: ${p.domains.join(", ") || "not set"}`,
    `Locations: ${p.locations.join(", ") || "not set"}; remote ${p.remote_ok ? "welcome" : "not wanted"}; max travel ${p.max_travel_pct ?? "?"}%`,
    `Comp: will take ${money(p.comp_floor_ideal)} total for an ideal role; needs ${money(p.comp_floor_good)} total for a good-but-not-ideal role`,
    `Must haves: ${p.must_haves ?? "none listed"}`,
    `Deal breakers: ${p.deal_breakers ?? "none listed"}`,
    `Boosts (raise interest even outside his domains): ${p.boosts ?? "none listed"}`,
  ].join("\n");
  const header = [
    posting.company && `Company: ${posting.company}`,
    posting.title && `Title: ${posting.title}`,
    posting.location && `Location: ${posting.location}`,
    posting.pay && `Posted base pay (from the job board): ${posting.pay}`,
    posting.url && `URL: ${posting.url}`,
  ]
    .filter(Boolean)
    .join("\n");
  const dismissed = dismissals?.length
    ? `\n\n<recently_dismissed>\nRoles he passed on, with his reason. Score similar roles lower for the same reason. "Too senior" means aim lower than that role's level (it is above what he is qualified for); "Too junior" means aim higher. "Missing skill: X" means mark down roles that require X as a core qualification, without marking down the whole domain. A bare "Level" (older entries) means the level was wrong in an unstated direction.\n${dismissals
        .map((d) => `- ${d.title} at ${d.company}: ${d.reason ?? "no reason"}`)
        .join("\n")}\n</recently_dismissed>`
    : "";
  return `<candidate_profile>\n${profile}\n</candidate_profile>${dismissed}\n\n<posting>\n${header}\n\n${posting.description}\n</posting>`;
}

/** A scoring failure that is not an API error (refusal, incomplete output). */
export class ScoreError extends Error {}

/** Scores one posting against the search profile. Throws ScoreError or an Anthropic API error. */
export async function scoreFit(req: ScoreRequest): Promise<{ fit: Fit; model: string; usage: { input_tokens: number; output_tokens: number } }> {
  const response = await new Anthropic().beta.messages.parse({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(FitSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: buildPrompt(req) }],
  });
  if (response.stop_reason === "refusal") throw new ScoreError("Claude declined to score this posting.");
  if (!response.parsed_output) throw new ScoreError("The fit score came back incomplete. Try again.");
  const fit = response.parsed_output;
  return {
    fit: { ...fit, parsed: { ...fit.parsed, comp_min: wholeDollars(fit.parsed.comp_min), comp_max: wholeDollars(fit.parsed.comp_max) } },
    model: response.model,
    usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
  };
}
