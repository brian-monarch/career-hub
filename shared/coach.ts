import { z } from "zod";

import { LIMITS } from "./apply-limits.js";
import { ARCHETYPE_KEYS, LEVEL_READS, PERSONAS, VERDICTS, type PersonaKey } from "./coach-constants.js";
export * from "./coach-constants.js";

const dimension = z.object({
  score: z.number().int().describe("Integer 1-10 against the anchor. 7 = a solid Hire answer; 9-10 = Strong Hire with no down-level."),
  evidence: z.string().describe("A short quote or observation from the answer that justifies the score."),
});

const context = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.slice(0, max) : v));

export const FeedbackSchema = z.object({
  verdict: z.enum(VERDICTS).describe("How a demanding Director+ hiring panel would write this answer up."),
  level_read: z.enum(LEVEL_READS).describe("The level this answer signals right now."),
  level_gap: z
    .string()
    .describe("The exact phrase or omission that under-sells scope or decision ownership, and what it should show instead. Empty if it reads Director+."),
  headline: z.string().describe("One blunt sentence: the verdict on this answer and its main problem."),
  scores: z.object({
    leveling: dimension,
    structure: dimension,
    rigor: dimension,
    ownership: dimension,
    presence: dimension,
  }),
  edits: z
    .array(z.string())
    .describe("The exact 1-2 structural edits that would move this answer up one verdict (e.g. 'Open with the decision, not the org chart'). Most important first."),
  strengths: z.array(z.string()).describe("Up to 3 things to keep doing. Specific, not praise."),
  missing_proof: z.string().describe("The single most important proof point missing (a number, a decision, a baseline, the rejected option)."),
  we_to_i: z
    .array(z.object({ quote: z.string(), rewrite: z.string() }))
    .describe("Each place 'we' hid a decision the candidate made, with an 'I' rewrite. Empty if none."),
  story_fit: z
    .string()
    .describe("Whether the chosen story fits this question and loop type; if another story in the bank would land better, name it and say why."),
  rewrite: z
    .string()
    .describe(
      "A tighter spoken version in the candidate's voice, 260-400 words, following the executive arc: headline that answers the question, trade-offs, 'I' decisions and leverage, the outcome, one line of reflection. Do not invent facts or numbers: write [number] where one is missing.",
    ),
  probe: z.string().describe("The single follow-up this interviewer would ask next, aimed at the weakest point."),
  reflection: z
    .array(z.string())
    .describe("2-3 short Socratic questions that help him recall what he actually did and why (e.g. 'What option did you reject, and who wanted it?')."),
  approach_tips: z
    .array(z.string())
    .describe("2-3 concrete tips for this type of question next time: an opening line pattern, what to lead with, how to pitch it at Director+ level."),
});

export type CoachFeedback = z.infer<typeof FeedbackSchema>;

export const StoryContextSchema = z.object({
  title: z.string(),
  headline: z.string().nullish(),
  situation: z.string().nullish(),
  tradeoffs: z.string().nullish(),
  my_decision: z.string().nullish(),
  action: z.string().nullish(),
  result: z.string().nullish(),
  metrics: z.string().nullish(),
  reflection: z.string().nullish(),
  archetypes: z.array(z.string()).nullish(),
});
export type StoryContext = z.infer<typeof StoryContextSchema>;

export const CoachRequestSchema = z.object({
  question: z.string().min(3).max(2000),
  answer: z.string().min(10).max(20000),
  persona: z.enum(Object.keys(PERSONAS) as [PersonaKey, ...PersonaKey[]]),
  targetRole: z.string().max(4000).optional(),
  story: StoryContextSchema.optional(),
  storyTitles: z.array(z.string()).max(50).optional(),
  /** Archetypes the question was tagged with in the library, if any. */
  archetypes: z.array(z.enum(ARCHETYPE_KEYS)).max(8).optional(),
  /** His private coaching notes (story bank map, known habits) and positioning (facts and limits). */
  coachNotes: context(LIMITS.coachNotes),
  positioning: context(LIMITS.positioning),
  voiceGuide: context(LIMITS.voiceGuide),
  delivery: z
    .object({
      durationS: z.number().nullish(),
      wordsPerMin: z.number().nullish(),
      fillerCount: z.number().nullish(),
      weCount: z.number().nullish(),
      iCount: z.number().nullish(),
      wordCount: z.number().nullish(),
    })
    .optional(),
  previous: z
    .array(z.object({ question: z.string(), answer: z.string() }))
    .max(6)
    .optional()
    .describe("Earlier questions and answers in this session, so a probe has context."),
});

export type CoachRequest = z.input<typeof CoachRequestSchema>;

export type CoachResponse = {
  feedback: CoachFeedback;
  overall: number;
  model: string;
  usage: { input_tokens: number; output_tokens: number };
};
export type CoachRequestParsed = z.output<typeof CoachRequestSchema>;

