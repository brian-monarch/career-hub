/**
 * What Career Hub tells the owner's Life HQ site, if they run one (README, "How the Life HQ feed works").
 * Pure functions: server/lifeHq.ts loads the rows and sends these, and tests/life-hq.test.ts checks them.
 */

export type LifeHqItem = { id: string; title: string; detail: string; area: string; due: string; url: string; kind: "follow_up" };
export type LifeHqReading = { metric: "applications"; day: string; value: number };

/** Two months, so a correction to an earlier day still arrives. Life HQ takes 500 at most. */
export const READING_DAYS = 62;
export const MAX_ITEMS = 500;

/** The follow-up a Life HQ request is about, or null for anything Career Hub can't close. */
export function followUpAsked(r: { action?: unknown; id?: unknown }): string | null {
  const id = r.action === "done" && typeof r.id === "string" ? /^followup:([0-9a-f-]{36})$/i.exec(r.id) : null;
  return id && id[1]!;
}

export function followUpItems(
  rows: { id: string; action: string; due: string; posting_id: string | null; role: string | null }[],
  appUrl: string,
): LifeHqItem[] {
  return rows.map((f) => ({
    id: `followup:${f.id}`,
    title: `Follow up: ${f.action}`,
    detail: f.role ?? "",
    area: "Career",
    due: f.due,
    url: f.posting_id ? `${appUrl}/pipeline?posting=${f.posting_id}` : `${appUrl}/pipeline`,
    kind: "follow_up",
  }));
}

/**
 * Applications a day, zeros included: Life HQ keeps the last number it was sent for a day, so a day whose only
 * application was a mistake has to be sent again as 0.
 * A role counts once, on the day it first reached Applied. It stops counting if it goes back to a stage before that.
 */
export function applicationReadings(moves: { posting_id: string; day: string; stage: string }[], today: string): LifeHqReading[] {
  const first = new Map<string, string>();
  for (const m of moves) {
    if (m.stage === "identified" || m.stage === "networking") continue;
    const seen = first.get(m.posting_id);
    if (!seen || m.day < seen) first.set(m.posting_id, m.day);
  }
  const perDay = new Map<string, number>();
  for (const day of first.values()) perDay.set(day, (perDay.get(day) ?? 0) + 1);
  return Array.from({ length: READING_DAYS }, (_, i) => {
    const day = new Date(Date.parse(`${today}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10);
    return { metric: "applications", day, value: perDay.get(day) ?? 0 };
  });
}
