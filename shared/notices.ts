import type { EmailKind, PipelineStage, UpdateState } from "./emailStatus.js";

/**
 * What notifies and how it reads. Pure functions: server/notify.ts saves and pushes these, and
 * tests/notices.test.ts checks them. Same model as Monarch Home Hub: a kept history plus phone
 * push, held during quiet hours.
 */

export const NOTICE_KINDS = ["jobs", "email", "status", "task"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** `tag` says what the notice is about; the same tag is only ever saved once. */
export type Notice = { kind: NoticeKind; title: string; body: string; url: string; tag: string };
export type PushPayload = { title: string; body: string; url: string; tag: string };

const DAY = 86_400_000;
/** Older mail (a first sync looks back 45 days) updates the Pipeline without notifying. */
export const EMAIL_FRESH_DAYS = 3;

const STAGE_LABEL: Record<PipelineStage, string> = {
  identified: "Identified",
  networking: "Networking",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  closed: "Closed",
};

export function jobsNotice(runId: string, roles: { id: string; title: string; company: string; fit: number | null }[]): Notice | null {
  if (!roles.length) return null;
  const line = (r: (typeof roles)[number]) => `${r.company} · ${r.title}${r.fit == null ? "" : ` (${r.fit}/10)`}`;
  return {
    kind: "jobs",
    title: roles.length === 1 ? "1 new role to review" : `${roles.length} new roles to review`,
    body: list(roles.map(line)),
    url: roles.length === 1 ? `/discover?match=${roles[0].id}` : "/discover",
    tag: `jobs:${runId}`,
  };
}

export function emailNotice(
  u: {
    gmail_id: string;
    kind: EmailKind;
    /** The kind in words, e.g. "Interview invite". */
    label: string;
    state: UpdateState;
    company: string | null;
    summary: string | null;
    posting_id: string | null;
    to_stage: PipelineStage | null;
    received_at: string | null;
  },
  now: Date,
): Notice | null {
  if (u.state !== "applied" && u.state !== "suggested" && u.state !== "noted") return null;
  // Generic job mail that isn't about a role in the pipeline.
  if (u.kind === "other" && !u.posting_id) return null;
  if (u.received_at && now.getTime() - new Date(u.received_at).getTime() > EMAIL_FRESH_DAYS * DAY) return null;
  const company = u.company ?? "A company";
  const summary = u.summary ?? "";
  const tag = `email:${u.gmail_id}`;
  const role = u.posting_id ? `/pipeline?posting=${u.posting_id}` : "/pipeline";
  if (u.state === "applied" && u.to_stage) return { kind: "status", title: `${company} moved to ${STAGE_LABEL[u.to_stage]}`, body: summary, url: role, tag };
  const ask = u.state === "suggested";
  // A suggestion is answered at the top of the Pipeline page, not in the role.
  return { kind: "email", title: `${company}: ${u.label.toLowerCase()}`, body: ask ? `${summary} Needs your yes or no.`.trim() : summary, url: ask ? "/pipeline" : role, tag };
}

/** Follow-ups due today or earlier, and applications that just went quiet. Each notifies once. */
export function taskNotices(input: {
  now: Date;
  /** Days without a stage change before a role counts as quiet. */
  stallDays: number;
  followUps: { id: string; action: string; due: string; posting_id: string | null; role: string | null }[];
  postings: { id: string; company: string; title: string; stage: string; stage_changed_at: string }[];
}): Notice[] {
  const due = input.followUps.map(
    (f): Notice => ({
      kind: "task",
      title: `Follow up: ${f.action}`,
      body: [f.role, `Due ${shortDay(f.due)}`].filter(Boolean).join(" · "),
      url: f.posting_id ? `/pipeline?posting=${f.posting_id}` : "/notifications",
      tag: `followup:${f.id}:${f.due}`,
    }),
  );
  const quiet = input.postings
    .filter((p) => ["identified", "networking", "applied", "interviewing"].includes(p.stage))
    .map((p) => ({ p, days: Math.floor((input.now.getTime() - new Date(p.stage_changed_at).getTime()) / DAY) }))
    .filter(({ days }) => days >= input.stallDays)
    .map(
      ({ p, days }): Notice => ({
        kind: "task",
        title: `Nudge ${p.company}, or let it go`,
        body: `${p.title} · ${days} days in ${STAGE_LABEL[p.stage as PipelineStage]} with no change`,
        url: `/pipeline?posting=${p.id}`,
        // Date.parse: the same moment can come back from Postgres in more than one format.
        tag: `stalled:${p.id}:${Date.parse(p.stage_changed_at)}`,
      }),
    );
  return [...due, ...quiet];
}

/** One push per topic, so a morning with six things rings at most three times. */
export const toPushes = (notices: (Notice & { id: string })[]): PushPayload[] => pushGroups(notices).map((g) => g.payload);

/** The same pushes, each with the notices it is about, so one that fails can be tried again on its own. */
export function pushGroups(notices: (Notice & { id: string })[]): { payload: PushPayload; ids: string[] }[] {
  const groups: [string, (n: number) => string, (Notice & { id: string })[]][] = [
    ["jobs", (n) => `${n} batches of new roles`, notices.filter((n) => n.kind === "jobs")],
    ["companies", (n) => `${n} updates from companies`, notices.filter((n) => n.kind === "email" || n.kind === "status")],
    ["tasks", (n) => `${n} things to act on`, notices.filter((n) => n.kind === "task")],
  ];
  return groups.flatMap(([key, title, g]) => {
    if (!g.length) return [];
    const ids = g.map((n) => n.id);
    // ?open= marks it read, then goes to the role or page it is about.
    if (g.length === 1) return [{ ids, payload: { title: cut(g[0].title, 120), body: cut(g[0].body, 300), url: `/notifications?open=${g[0].id}`, tag: g[0].tag } }];
    return [{ ids, payload: { title: title(g.length), body: cut(list(g.map((n) => n.title)), 300), url: "/notifications", tag: key } }];
  });
}

/** 9 PM to 7 AM, as in Home Hub. Held notices go out with the first check after 7. */
export function inQuietHours(now: Date, timeZone: string, start = 21, end = 7): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now));
  return hour >= start || hour < end;
}

/** Today's date (YYYY-MM-DD) where the user is. */
export const localDay = (now: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** Push services browsers use. Anything else is refused, so the server never posts to an arbitrary address. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)?push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 1000 || !URL.canParse(endpoint)) return false;
  const u = new URL(endpoint);
  return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.some((h) => h.test(u.hostname));
}

function list(items: string[], max = 3): string {
  const more = items.length - max;
  return items.slice(0, max).join("; ") + (more > 0 ? `; and ${more} more` : "");
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** "2026-12-22" as "Dec 22" (a plain date, so no time zone shift). */
const shortDay = (day: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${day}T00:00:00Z`));
