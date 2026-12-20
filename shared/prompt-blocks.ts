/** Prompt sections shared by tailoring and review, so both read his voice and positioning the same way. */

export function voiceBlock(voice: { guide?: string | null; samples?: string | null } | null | undefined): string {
  if (!voice?.guide && !voice?.samples) return "";
  return `<his_voice>\n${voice.guide ? `<voice_guide>\n${voice.guide}\n</voice_guide>\n` : ""}${voice.samples ? `<his_writing>\n${voice.samples}\n</his_writing>\n` : ""}</his_voice>`;
}

/** His lane, spike, signature proof points, risks to answer and wording limits. */
export function positioningBlock(positioning: string | null | undefined): string {
  return positioning?.trim() ? `<his_positioning>\n${positioning.trim()}\n</his_positioning>` : "";
}
