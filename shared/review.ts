import { z } from "zod";
import { LIMITS } from "./apply-limits.js";
import { REVIEW_DIMENSIONS } from "./playbook.js";

const context = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.slice(0, max) : v));

export const REVIEW_KINDS = ["resume", "linkedin", "cover_letter"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export const ReviewRequestSchema = z.object({
  kind: z.enum(REVIEW_KINDS),
  text: z
    .string()
    .trim()
    .min(80, "Paste the full text to review (80+ characters).")
    .max(LIMITS.reviewText, `That text is over ${LIMITS.reviewText.toLocaleString()} characters. Trim it.`),
  /** The base resume, so a review of LinkedIn or a letter can check facts and spot buried proof. */
  baseResume: context(LIMITS.baseResume),
  positioning: context(LIMITS.positioning),
  voice: z.object({ guide: context(LIMITS.voiceGuide), samples: context(LIMITS.voiceSamples) }).nullish(),
  /** Optional: review against one posting instead of the general lane. */
  posting: z
    .object({
      company: z.string().transform((v) => v.slice(0, LIMITS.company)),
      title: z.string().transform((v) => v.slice(0, LIMITS.title)),
      description: context(LIMITS.description),
    })
    .nullish(),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const ReviewSchema = z.object({
  signals_now: z
    .string()
    .describe("Read as a skeptical VP for 10 seconds: the level and archetype this text signals right now, in one or two plain sentences."),
  scores: z
    .array(
      z.object({
        dimension: z.enum(REVIEW_DIMENSIONS),
        score: z.number().int().describe("1 to 10. 10 = a demanding hiring manager would change nothing."),
        evidence: z.string().describe("One sentence quoting or pointing at what earned or cost the score."),
      }),
    )
    .describe("Exactly one entry per dimension, in the order given."),
  objections: z
    .array(z.object({ objection: z.string().describe("The unspoken objection, in the reader's words."), fix: z.string().describe("The exact copy change that answers it.") }))
    .describe("The top 3 objections a recruiter or hiring manager would quietly raise."),
  top_fixes: z.array(z.string()).describe("The 5 highest-leverage fixes, ranked by impact on recruiters and hiring managers. One sentence each."),
  rewrites: z
    .array(z.object({ before: z.string(), after: z.string(), why: z.string().describe("A few words.") }))
    .describe("Before/after rewrites of the 3 weakest lines (for LinkedIn, include the headline or About opening if weak). Facts only from the text, base resume and positioning; in his voice."),
  buried: z.array(z.string()).describe("Only with a posting: what the posting wants that he has done but the text under-signals or buries. Empty otherwise."),
  missing: z.array(z.string()).describe("Only with a posting: what the posting wants that nothing he has given supports. He decides whether he has real experience to add. Empty otherwise."),
  questions: z.array(z.string()).describe("Up to 3 facts from him that would raise a score (a number, an outcome, a scope). Empty if none."),
});
export type Review = z.infer<typeof ReviewSchema>;
