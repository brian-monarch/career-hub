/** Coach constants and helpers with no dependencies, safe to bundle in the browser. */

import { RUBRIC, type RubricKey } from "./interview-playbook.js";
export { PERSONAS, RUBRIC, ARCHETYPES, ARCHETYPE_KEYS, LEVEL_READS, VERDICTS, type PersonaKey, type RubricKey, type ArchetypeKey } from "./interview-playbook.js";

/** The first rubric (1 to 5), kept so answers scored before 2026-12-20 still display. */
export const RUBRIC_V1 = [
  { key: "structure", label: "Structure" },
  { key: "specificity", label: "Specificity" },
  { key: "impact", label: "Quantified impact" },
  { key: "ownership", label: "Ownership" },
  { key: "relevance", label: "Relevance" },
  { key: "length", label: "Length" },
] as const;

/** Answers over this many seconds are flagged: past 3 minutes reads as weak executive communication. */
export const MAX_ANSWER_S = 180;

/** Overall on the 1 to 10 scale. */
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
