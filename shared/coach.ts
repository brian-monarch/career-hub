import { z } from "zod";

import { PERSONAS, type PersonaKey } from "./coach-constants.js";
export * from "./coach-constants.js";

const dimension = z.object({
  score: z.number().int().describe("Integer 1-5 against the anchor."),
  evidence: z.string().describe("A short quote or observation from the answer that justifies the score."),
});

export const FeedbackSchema = z.object({
  headline: z.string().describe("One blunt sentence: the verdict on this answer."),
  scores: z.object({
    structure: dimension,
    specificity: dimension,
    impact: dimension,
    ownership: dimension,
    relevance: dimension,
    length: dimension,
  }),
  strengths: z.array(z.string()).describe("Up to 3 things to keep doing. Specific, not praise."),
  missing_proof: z.string().describe("The single most important proof point missing (a number, a decision, a baseline)."),
  we_to_i: z
    .array(z.object({ quote: z.string(), rewrite: z.string() }))
    .describe("Each place 'we' hid a decision the candidate made, with an 'I' rewrite. Empty if none."),
  story_fit: z.string().describe("Whether the chosen story fits this question; if a different hero story would land better, say which and why."),
  rewrite: z.string().describe("A tighter version of the answer in the candidate's voice, 200-350 words, point first, with the decision named in 'I' form. Do not invent facts or numbers: write [number] where one is missing."),
  probe: z.string().describe("The follow-up question this interviewer would ask next, digging at the weakest point."),
  reflection: z
    .array(z.string())
    .describe("2-3 short questions that help him see why this answer came out the way it did and recall what he actually did (e.g. 'What was the one decision only you could make here?')."),
  approach_tips: z
    .array(z.string())
    .describe("2-3 concrete tips for approaching this type of question next time: an opening line pattern, what to lead with, how to pitch it at Director level."),
});

export type CoachFeedback = z.infer<typeof FeedbackSchema>;

export const CoachRequestSchema = z.object({
  question: z.string().min(3).max(2000),
  answer: z.string().min(10).max(20000),
  persona: z.enum(Object.keys(PERSONAS) as [PersonaKey, ...PersonaKey[]]),
  targetRole: z.string().max(4000).optional(),
  story: z
    .object({
      title: z.string(),
      situation: z.string().nullish(),
      task: z.string().nullish(),
      action: z.string().nullish(),
      result: z.string().nullish(),
      metrics: z.string().nullish(),
      my_decision: z.string().nullish(),
    })
    .optional(),
  storyTitles: z.array(z.string()).max(50).optional(),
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

export type CoachRequest = z.infer<typeof CoachRequestSchema>;

export type CoachResponse = {
  feedback: CoachFeedback;
  overall: number;
  model: string;
  usage: { input_tokens: number; output_tokens: number };
};
