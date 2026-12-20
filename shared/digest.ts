/**
 * The daily Career Hub email: new roles in Discover, the pipeline by stage, and what needs action.
 * Pure functions: api/daily-digest.ts loads the rows, this turns them into the email, and
 * tests/digest.test.ts checks it. The Gmail sync script sends it from the user's own Gmail.
 */

export const DIGEST_SUBJECT_PREFIX = "Career Hub daily";
export const DIGEST_LABEL = "Career Hub";
/** Active roles with no stage move in this many days are listed as stalled (same as the This week page). */
export const STALL_DAYS = 10;

export const ACTIVE_STAGES = ["identified", "networking", "applied", "interviewing", "offer"] as const;
const STAGE_LABEL: Record<string, string> = {
  identified: "Identified",
  networking: "Networking",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
};

export type DigestRole = { id: string; title: string; company: string; fit: number | null; url: string | null; location: string | null };
export type DigestPosting = { id: string; title: string; company: string; stage: string; stage_changed_at: string };
export type DigestInterview = { posting_id: string; name: string; scheduled_at: string };
export type DigestFollowUp = { posting_id: string | null; action: string; due: string };
export type DigestEmailUpdate = { company: string | null; title: string | null; summary: string | null; state: string; to_stage: string | null };

export type DigestInput = {
  now: Date;
  timeZone: string;
  appUrl: string;
  /** Roles released to Discover in the last day, best first. */
  newRoles: DigestRole[];
  /** All roles still waiting in Discover (not yet added or rejected). */
  waitingInDiscover: number;
  postings: DigestPosting[];
  interviews: DigestInterview[];
  followUps: DigestFollowUp[];
  /** Gmail updates from the last day (moved or noted) plus any still waiting for a yes or no. */
  emailUpdates: DigestEmailUpdate[];
};

export type Digest = {
  subject: string;
  text: string;
  html: string;
  counts: { new_roles: number; active: number; actions: number };
};

type Action = { text: string; href: string };

const DAY = 86_400_000;

export function buildDigest(input: DigestInput): Digest {
  const { now, timeZone, appUrl } = input;
  const date = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(now);
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const byId = new Map(input.postings.map((p) => [p.id, p]));
  const roleName = (id: string | null) => {
    const p = id ? byId.get(id) : undefined;
    return p ? `${p.company} · ${p.title}` : "A role";
  };
  const posting = (id: string | null) => (id ? `${appUrl}/pipeline?posting=${id}` : `${appUrl}/pipeline`);

  const active = input.postings.filter((p) => (ACTIVE_STAGES as readonly string[]).includes(p.stage));
  const stageCounts = ACTIVE_STAGES.map((s) => ({ stage: s, label: STAGE_LABEL[s], n: active.filter((p) => p.stage === s).length }));

  // What needs action, most urgent first.
  const actions: Action[] = [];
  for (const p of active.filter((p) => p.stage === "offer")) {
    actions.push({ text: `Offer to decide: ${p.company} · ${p.title}`, href: posting(p.id) });
  }
  for (const i of [...input.interviews].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))) {
    actions.push({ text: `Interview ${when(i.scheduled_at)}: ${roleName(i.posting_id)} (${i.name})`, href: posting(i.posting_id) });
  }
  for (const f of [...input.followUps].sort((a, b) => a.due.localeCompare(b.due))) {
    actions.push({ text: `Follow-up due ${f.due}: ${f.action}${f.posting_id ? ` (${roleName(f.posting_id)})` : ""}`, href: posting(f.posting_id) });
  }
  const waiting = input.emailUpdates.filter((u) => u.state === "suggested");
  if (waiting.length) {
    actions.push({ text: `${plural(waiting.length, "Gmail update")} waiting for your yes or no`, href: `${appUrl}/pipeline` });
  }
  const stalled = active
    .filter((p) => p.stage !== "offer" && now.getTime() - new Date(p.stage_changed_at).getTime() > STALL_DAYS * DAY)
    .sort((a, b) => a.stage_changed_at.localeCompare(b.stage_changed_at));
  for (const p of stalled.slice(0, 5)) {
    const days = Math.floor((now.getTime() - new Date(p.stage_changed_at).getTime()) / DAY);
    actions.push({ text: `Stalled ${days} days in ${STAGE_LABEL[p.stage]}: ${p.company} · ${p.title}`, href: posting(p.id) });
  }
  if (stalled.length > 5) actions.push({ text: `${stalled.length - 5} more stalled roles`, href: `${appUrl}/pipeline` });

  const gmailMoves = input.emailUpdates.filter((u) => u.state === "applied" || u.state === "noted");

  const subject = `${DIGEST_SUBJECT_PREFIX} · ${date} · ${plural(input.newRoles.length, "new role")}, ${plural(actions.length, "action")}`;

  // Plain text, for previews and for a life assistant that reads the email.
  const t: string[] = [`${DIGEST_SUBJECT_PREFIX}, ${date}`, ""];
  t.push(`NEW IN DISCOVER (${input.newRoles.length})`);
  if (!input.newRoles.length) t.push("- Nothing new today.");
  for (const r of input.newRoles) t.push(`- ${r.fit ?? "?"}/10 ${r.company} · ${r.title}${r.location ? ` (${r.location})` : ""} ${appUrl}/discover?match=${r.id}`);
  if (input.waitingInDiscover > input.newRoles.length) t.push(`  ${input.waitingInDiscover} waiting in Discover in all: ${appUrl}/discover`);
  t.push("", `PIPELINE (${active.length} active)`);
  t.push(stageCounts.map((s) => `${s.label} ${s.n}`).join(" | "));
  t.push("", `NEEDS ACTION (${actions.length})`);
  if (!actions.length) t.push("- Nothing due. Nice.");
  for (const a of actions) t.push(`- ${a.text}`);
  if (gmailMoves.length) {
    t.push("", "FROM GMAIL (last day)");
    for (const u of gmailMoves) t.push(`- ${gmailLine(u)}`);
  }
  t.push("", `Open Career Hub: ${appUrl}/home`);

  return {
    subject,
    text: t.join("\n"),
    html: renderHtml({ date, appUrl, input, stageCounts, active: active.length, actions, gmailMoves }),
    counts: { new_roles: input.newRoles.length, active: active.length, actions: actions.length },
  };
}

function gmailLine(u: DigestEmailUpdate): string {
  const who = [u.company, u.title].filter(Boolean).join(" · ") || "A role";
  const moved = u.state === "applied" && u.to_stage ? ` Moved to ${STAGE_LABEL[u.to_stage] ?? u.to_stage}.` : "";
  return `${who}: ${u.summary ?? ""}${moved}`.trim();
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// Email clients ignore stylesheets, so everything is inline. Muted palette from the app:
// navy header, sage for good news, terracotta for things to act on, brass for links.
const C = { navy: "#1b2333", ink: "#1f2937", muted: "#6b7280", line: "#e5e7eb", sage: "#5f7a65", terra: "#b5603f", brass: "#8a6d3b", bg: "#f6f5f2" };

function renderHtml(o: {
  date: string;
  appUrl: string;
  input: DigestInput;
  stageCounts: { label: string; n: number }[];
  active: number;
  actions: Action[];
  gmailMoves: DigestEmailUpdate[];
}): string {
  const e = escapeHtml;
  const a = (href: string, text: string) => `<a href="${e(href)}" style="color:${C.brass};text-decoration:none">${e(text)}</a>`;
  const h = (text: string) =>
    `<h2 style="margin:24px 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${C.muted};font-weight:600">${e(text)}</h2>`;
  const li = (inner: string) => `<li style="margin:0 0 8px">${inner}</li>`;
  const ul = (items: string[]) => `<ul style="margin:0;padding:0 0 0 18px">${items.join("")}</ul>`;
  const { input, appUrl } = o;

  const roles = input.newRoles.length
    ? ul(
        input.newRoles.map((r) =>
          li(
            `<span style="display:inline-block;min-width:34px;font-weight:600;color:${(r.fit ?? 0) >= 7 ? C.sage : C.ink}">${r.fit ?? "?"}/10</span> ` +
              `${a(`${appUrl}/discover?match=${r.id}`, r.title)} <span style="color:${C.muted}">· ${e(r.company)}${r.location ? ` · ${e(r.location)}` : ""}</span>`,
          ),
        ),
      )
    : `<p style="margin:0;color:${C.muted}">Nothing new today.</p>`;
  const more =
    input.waitingInDiscover > input.newRoles.length
      ? `<p style="margin:8px 0 0;font-size:13px">${a(`${appUrl}/discover`, `${input.waitingInDiscover} waiting in Discover in all →`)}</p>`
      : "";

  const stages = `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><tr>${o.stageCounts
    .map(
      (s) =>
        `<td style="border:1px solid ${C.line};padding:10px 6px;text-align:center;width:20%"><div style="font-size:20px;font-weight:600;color:${C.ink}">${s.n}</div><div style="font-size:11px;color:${C.muted}">${e(s.label)}</div></td>`,
    )
    .join("")}</tr></table>`;

  const actions = o.actions.length
    ? `<ul style="margin:0;padding:0;list-style:none">${o.actions.map((x) => li(`<span style="color:${C.terra}">●</span>&nbsp; ${a(x.href, x.text)}`)).join("")}</ul>`
    : `<p style="margin:0;color:${C.muted}">Nothing due. Nice.</p>`;

  const gmail = o.gmailMoves.length ? h("From Gmail, last day") + ul(o.gmailMoves.map((u) => li(e(gmailLine(u))))) : "";

  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:${C.bg}">
<div style="max-width:600px;margin:0 auto;padding:16px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.45;color:${C.ink}">
<div style="background:${C.navy};color:#e7e5e4;border-radius:10px 10px 0 0;padding:16px 20px">
<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#c9b27c">Career Hub</div>
<div style="font-size:18px;font-weight:600;margin-top:2px">Daily search update · ${e(o.date)}</div>
</div>
<div style="background:#fff;border:1px solid ${C.line};border-top:0;border-radius:0 0 10px 10px;padding:4px 20px 20px">
${h(`New in Discover (${input.newRoles.length})`)}${roles}${more}
${h(`Pipeline (${o.active} active)`)}${stages}
${h(`Needs action (${o.actions.length})`)}${actions}
${gmail}
<p style="margin:24px 0 0">${a(`${appUrl}/home`, "Open Career Hub →")}</p>
</div>
<p style="margin:12px 0 0;font-size:11px;color:${C.muted};text-align:center">Sent from your own Gmail by your Career Hub sync script.</p>
</div></body></html>`;
}
