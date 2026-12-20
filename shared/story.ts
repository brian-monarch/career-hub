import { z } from "zod";
import { LIMITS } from "./apply-limits.js";
import { StoryContextSchema } from "./coach.js";
import { ARCHETYPE_KEYS, LEVEL_READS } from "./interview-playbook.js";

const context = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.slice(0, max) : v));

/** Build & level-calibrate a story: brain dump in, level read + surgical questions + executive arc out. */
export const StoryBuildRequestSchema = z.object({
  notes: z
    .string()
    .trim()
    .max(LIMITS.storyNotes, `Notes are over ${LIMITS.storyNotes.toLocaleString()} characters. Trim them.`)
    .default(""),
  /** The saved story being improved, if any. */
  story: StoryContextSchema.nullish(),
  /** His answers to the questions from the previous pass. */
  answers: z
    .array(z.object({ question: z.string().max(1000), answer: z.string().max(4000) }))
    .max(5)
    .optional(),
  targetRole: context(4000),
  coachNotes: context(LIMITS.coachNotes),
  positioning: context(LIMITS.positioning),
  voiceGuide: context(LIMITS.voiceGuide),
});
export type StoryBuildRequest = z.input<typeof StoryBuildRequestSchema>;
export type StoryBuildRequestParsed = z.output<typeof StoryBuildRequestSchema>;

export const StoryBuildSchema = z.object({
  level_read: z.enum(LEVEL_READS).describe("The level the raw material reads at right now, before the rewrite."),
  undersold: z
    .array(z.string())
    .describe("Exactly where scope or decision ownership is under-sold in the raw material (quote or point at it), and what it should show. 1-4 items."),
  questions: z
    .array(z.string())
    .describe("Up to 3 surgical questions that would pull out a missing trade-off, the org leverage, or a number. Don't repeat questions already answered. Empty if nothing important is missing."),
  story: z.object({
    title: z.string().describe("A short, plain title he'd recognise (no code names)."),
    headline: z.string().describe("The one-sentence headline he opens with: the business problem, scale and why it mattered, plus the result."),
    situation: z.string().describe("Stakes and context in 1-2 sentences."),
    tradeoffs: z.string().describe("What was unclear, whose incentives competed, and the option he rejected and why."),
    my_decision: z.string().describe("The call that was his, in 'I' form, and what he gave up."),
    action: z.string().describe("How he aligned peers and executives and led through others. 'I' for his actions, 'the team' for theirs."),
    result: z.string().describe("The outcome with the before and after. [number] where one is missing."),
    metrics: z.string().describe("Every defensible number, comma-separated. Only numbers present in his material."),
    reflection: z.string().describe("What he'd do differently or what it changed in how he operates. One or two sentences."),
    archetypes: z.array(z.enum(ARCHETYPE_KEYS)).describe("Archetype keys this story can credibly answer, strongest first. 1-3."),
  }),
  script: z
    .string()
    .describe("A 2-minute spoken script (260-360 words), headline first, natural cadence, in his voice, ending by inviting a follow-up. Facts only from his material; [number] where missing."),
  probes: z
    .array(z.object({ probe: z.string(), defense: z.array(z.string()).describe("2-3 short bullets he can say back.") }))
    .describe("The 3 follow-ups a Director+ panel would most likely ask, with concise defenses from his material."),
  competencies: z.array(z.string()).describe("Interview competencies this story covers (e.g. Influence without authority, Data-driven decisions)."),
  cautions: z
    .array(z.string())
    .describe("Claims in the draft he should be ready to defend, attribution risks (e.g. he facilitated, didn't decide), or limits from his notes that the raw material came close to breaking. Empty if none."),
});
export type StoryBuild = z.infer<typeof StoryBuildSchema>;
