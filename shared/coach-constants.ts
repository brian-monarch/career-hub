/** Coach constants and helpers with no dependencies, safe to bundle in the browser. */

/** Rubric dimensions, in display order. Anchors are what the coach grades against. */
export const RUBRIC = [
  {
    key: "structure",
    label: "Structure",
    anchor: "5 = point first, then a clean situation/action/result arc a listener can follow without effort. 1 = rambling, no clear arc, the point arrives late or never.",
  },
  {
    key: "specificity",
    label: "Specificity",
    anchor: "5 = concrete names, systems, numbers, dates and trade-offs. 1 = generic claims that could come from anyone.",
  },
  {
    key: "impact",
    label: "Quantified impact",
    anchor: "5 = a measurable business outcome tied to the work, with a baseline. 1 = activity described, no outcome or number.",
  },
  {
    key: "ownership",
    label: "Ownership",
    anchor: "5 = names the decision the candidate personally made, why, and what they gave up; 'I' where it was theirs, 'we' only for genuine team work. 1 = all 'we', the candidate's own role is invisible.",
  },
  {
    key: "relevance",
    label: "Relevance",
    anchor: "5 = answers exactly what was asked and shows why it matters for a Director-level product role. 1 = answers a different question.",
  },
  {
    key: "length",
    label: "Length",
    anchor: "5 = 90 seconds to 2.5 minutes spoken (roughly 200-375 words) with nothing to cut. 1 = under 45 seconds or over 4 minutes.",
  },
] as const;

export type RubricKey = (typeof RUBRIC)[number]["key"];

export const PERSONAS = {
  recruiter_screen: {
    label: "Recruiter screen",
    brief: "A fast, friendly recruiter screening for level, scope and fit. Wants crisp headlines and numbers, not depth.",
  },
  hiring_manager: {
    label: "Hiring manager",
    brief: "The VP or Director this role reports to. Probes judgement, how the candidate leads a team, and what they personally decided.",
  },
  skeptical_vp: {
    label: "Skeptical exec",
    brief: "A senior executive who assumes the candidate is overstating their role. Pushes on attribution, numbers and trade-offs.",
  },
  peer: {
    label: "Cross-functional peer",
    brief: "An engineering or data science leader. Tests technical fluency, how the candidate handles disagreement, and how decisions get made.",
  },
} as const;

export type PersonaKey = keyof typeof PERSONAS;

export function overallScore(f: { scores: Record<RubricKey, { score: number }> }): number {
  const vals = RUBRIC.map((r) => f.scores[r.key].score);
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

/** Delivery stats computed in the browser from the transcript. */
const FILLERS = /\b(um+|uh+|erm|like,|you know|sort of|kind of|basically|actually|literally)\b/gi;

export function deliveryStats(text: string, durationS: number | null) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const fillerCount = (text.match(FILLERS) ?? []).length;
  const weCount = (text.match(/\b(we|we're|we've|we'd|our|us)\b/gi) ?? []).length;
  const iCount = (text.match(/\b(i|i'm|i've|i'd|my|me)\b/gi) ?? []).length;
  const wordsPerMin = durationS && durationS > 5 ? Math.round((wordCount / durationS) * 60) : null;
  return { wordCount, fillerCount, weCount, iCount, wordsPerMin, durationS };
}
