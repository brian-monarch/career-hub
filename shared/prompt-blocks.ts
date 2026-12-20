/** Prompt sections shared by tailoring and review, so both read his voice and positioning the same way. */

export function voiceBlock(voice: { guide?: string | null; samples?: string | null } | null | undefined): string {
  if (!voice?.guide && !voice?.samples) return "";
  return `<his_voice>\n${voice.guide ? `<voice_guide>\n${voice.guide}\n</voice_guide>\n` : ""}${voice.samples ? `<his_writing>\n${voice.samples}\n</his_writing>\n` : ""}</his_voice>`;
}

/** His lane, spike, signature proof points, risks to answer and wording limits. */
export function positioningBlock(positioning: string | null | undefined): string {
  return positioning?.trim() ? `<his_positioning>\n${positioning.trim()}\n</his_positioning>` : "";
}

/** One story as the prompt shows it. Shared by the coach and the story builder. */
export type StoryFields = {
  title: string;
  headline?: string | null;
  situation?: string | null;
  tradeoffs?: string | null;
  my_decision?: string | null;
  action?: string | null;
  result?: string | null;
  metrics?: string | null;
  reflection?: string | null;
  archetypes?: string[] | null;
};

export function storyText(s: StoryFields): string {
  const line = (label: string, v: string | null | undefined) => (v?.trim() ? `${label}: ${v.trim()}\n` : "");
  return (
    line("Headline", s.headline) +
    line("Stakes and context", s.situation) +
    line("Ambiguity and trade-offs", s.tradeoffs) +
    line("The decision he made", s.my_decision) +
    line("How he aligned the org and led through others", s.action) +
    line("Outcome", s.result) +
    line("Metrics", s.metrics) +
    line("Reflection", s.reflection) +
    (s.archetypes?.length ? `Archetypes: ${s.archetypes.join(", ")}\n` : "")
  );
}
