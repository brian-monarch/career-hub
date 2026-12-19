/** Heading under which rules learned from his feedback are kept in the voice guide. */
export const RULES_HEADING = "## Rules from my feedback";

/** Adds one rule as a bullet under RULES_HEADING, creating the heading if needed. Skips exact duplicates. */
export function addRule(guide: string | null | undefined, rule: string): string {
  const text = (guide ?? "").trimEnd();
  const line = `- ${rule.trim().replace(/^[-•]\s*/, "")}`;
  if (text.split("\n").some((l) => l.trim() === line)) return text;
  if (!text.includes(RULES_HEADING)) return `${text}${text ? "\n\n" : ""}${RULES_HEADING}\n${line}`;
  // Append to the end of the rules section (before the next heading, if any).
  const start = text.indexOf(RULES_HEADING) + RULES_HEADING.length;
  const next = text.slice(start).search(/\n#{1,6} /);
  const end = next === -1 ? text.length : start + next;
  const rest = text.slice(end).replace(/^\n+/, "");
  return `${text.slice(0, end).trimEnd()}\n${line}${rest ? `\n\n${rest}` : ""}`;
}
