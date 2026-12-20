import { z } from "zod";

import { LIMITS } from "./apply-limits.js";
export { LIMITS };

/** Optional text that is trimmed to `max` characters instead of failing validation. */
const context = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.slice(0, max) : v));

export const TailorRequestSchema = z.object({
  kind: z.enum(["resume", "cover_letter"]),
  baseResume: z
    .string()
    .min(200, "Your base resume is too short. Paste the full resume (200+ characters).")
    .max(LIMITS.baseResume, `Your base resume is over ${LIMITS.baseResume.toLocaleString()} characters. Trim it and save again.`),
  posting: z.object({
    company: z.string().transform((v) => v.slice(0, LIMITS.company)),
    title: z.string().transform((v) => v.slice(0, LIMITS.title)),
    description: context(LIMITS.description),
    fitNotes: context(LIMITS.fitNotes),
  }),
  headline: context(LIMITS.profileAbout),
  instructions: z
    .string()
    .max(LIMITS.instructions, `"Anything to emphasize" is over ${LIMITS.instructions.toLocaleString()} characters. Shorten it.`)
    .nullish(),
  /** How he writes. Trimmed to fit; tailoring still works without it. */
  voice: z
    .object({
      guide: context(LIMITS.voiceGuide),
      samples: context(LIMITS.voiceSamples),
    })
    .nullish(),
  /** His lane, spike, proof points and limits (search_profile.positioning). Trimmed to fit. */
  positioning: context(LIMITS.positioning),
  /** Present when revising an earlier version from his feedback. */
  revise: z
    .object({
      previous: z.string().min(50, "That version has no text to revise.").max(LIMITS.baseResume, "That version is too long to revise."),
      feedback: z
        .string()
        .trim()
        .min(5, "Say what's wrong or what to change.")
        .max(LIMITS.feedback, `Feedback is over ${LIMITS.feedback.toLocaleString()} characters. Shorten it.`),
    })
    .nullish(),
});
export type TailorRequest = z.infer<typeof TailorRequestSchema>;

export const TailoredResumeSchema = z.object({
  resume: z
    .string()
    .describe("The full tailored resume in Markdown: name and contact lines unchanged, then summary, experience, and the rest. Same facts as the base resume."),
  changes: z.array(z.string()).describe("3-8 short notes on what changed and why, so he can review quickly."),
  keywords_covered: z.array(z.string()).describe("Important terms from the posting the resume now reflects truthfully."),
  keywords_missing: z
    .array(z.string())
    .describe("Important terms from the posting that the base resume gives no honest basis for. He decides whether he has real experience to add."),
  questions: z.array(z.string()).describe("Up to 3 questions where a real number or detail from him would make the resume stronger. Empty if none."),
  feedback_applied: z
    .array(z.string())
    .describe("Only when revising: one short note per point of his feedback, saying what you changed for it. Empty for a first draft."),
  voice_stretch: z
    .array(z.string())
    .describe(
      "Up to 4 lines where you pushed past how he normally writes (stronger verb, outcome first, a tighter claim). Quote the line, then say why in a few words, so he can keep or undo it. Empty if none.",
    ),
  voice_rule: z
    .string()
    .describe(
      "Only when revising: if his feedback is a general preference about his voice (not specific to this posting), restate it as one short rule for all future documents. Empty string otherwise.",
    ),
});
export type TailoredResume = z.infer<typeof TailoredResumeSchema>;

export const CoverLetterSchema = z.object({
  letter: z.string().describe("The cover letter in plain paragraphs, 250-350 words, ready to paste. No placeholders except [Hiring Manager] when no name is known."),
  angle: z.string().describe("One sentence: the problem this role exists to solve and the angle the letter takes on it."),
  referral_note: z
    .string()
    .describe("3 bullets (one per line, starting with '- ') a contact could forward to the hiring manager: why he fits this role, each with a number. Under 90 words, no greeting."),
  questions: z.array(z.string()).describe("Up to 3 facts he should confirm or add before sending. Empty if none."),
  feedback_applied: z
    .array(z.string())
    .describe("Only when revising: one short note per point of his feedback, saying what you changed for it. Empty for a first draft."),
  voice_stretch: z
    .array(z.string())
    .describe(
      "Up to 4 lines where you pushed past how he normally writes (stronger verb, outcome first, a tighter claim). Quote the line, then say why in a few words, so he can keep or undo it. Empty if none.",
    ),
  voice_rule: z
    .string()
    .describe(
      "Only when revising: if his feedback is a general preference about his voice (not specific to this posting), restate it as one short rule for all future documents. Empty string otherwise.",
    ),
});
export type CoverLetter = z.infer<typeof CoverLetterSchema>;

export type TailorResponse =
  | { kind: "resume"; result: TailoredResume; model: string }
  | { kind: "cover_letter"; result: CoverLetter; model: string };
