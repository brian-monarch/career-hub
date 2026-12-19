/**
 * Rules for turning a job-search email into a pipeline change. Pure functions, shared by the
 * server (api/email-status.ts) and the app, so "what the app would do" is decided in one place.
 */

export const EMAIL_KINDS = [
  "application_received",
  "rejection",
  "interview_invite",
  "assessment",
  "offer",
  "recruiter_outreach",
  "withdrawn_or_closed",
  "other",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export type PipelineStage = "identified" | "networking" | "applied" | "interviewing" | "offer" | "rejected" | "withdrawn" | "closed";
export type Confidence = "high" | "medium" | "low";
export type UpdateState = "suggested" | "applied" | "dismissed" | "undone" | "noted" | "ignored";

/** The stage each kind of email points to. `other` points nowhere. */
export const KIND_STAGE: Record<EmailKind, PipelineStage | null> = {
  application_received: "applied",
  rejection: "rejected",
  interview_invite: "interviewing",
  assessment: "interviewing",
  offer: "offer",
  recruiter_outreach: "networking",
  withdrawn_or_closed: "closed",
  other: null,
};

export const KIND_LABEL: Record<EmailKind, string> = {
  application_received: "Application received",
  rejection: "Rejection",
  interview_invite: "Interview invite",
  assessment: "Assessment",
  offer: "Offer",
  recruiter_outreach: "Recruiter outreach",
  withdrawn_or_closed: "Role closed",
  other: "Job email",
};

/** Forward order of the open stages. Rejected, withdrawn and closed end a role. */
const RANK: Partial<Record<PipelineStage, number>> = { identified: 0, networking: 1, applied: 2, interviewing: 3, offer: 4 };
const ENDED: PipelineStage[] = ["rejected", "withdrawn", "closed"];

export type Decision = { state: Exclude<UpdateState, "ignored" | "dismissed" | "undone">; to_stage: PipelineStage | null };

/**
 * What to do with one job email.
 * - applied: move the matched role now (only when confident, forward, and auto-apply is on). The user can Undo.
 * - suggested: ask the user (unsure match, a role not in the pipeline yet, or reopening an ended role).
 * - noted: job mail that needs no change (same stage, or it would move the role backwards).
 */
export function decide(input: {
  kind: EmailKind;
  confidence: Confidence;
  current: PipelineStage | null; // the matched role's stage, or null when no role matched
  autoApply: boolean;
}): Decision {
  const to = KIND_STAGE[input.kind];
  if (!to) return { state: "noted", to_stage: null };
  const cur = input.current;
  if (!cur) {
    // Not in the pipeline. Only offer to add it when the email shows real progress.
    return input.kind === "rejection" || input.kind === "withdrawn_or_closed" ? { state: "noted", to_stage: null } : { state: "suggested", to_stage: to };
  }
  if (cur === to) return { state: "noted", to_stage: null };

  const ended = ENDED.includes(cur);
  const forward = ENDED.includes(to) ? !ended : !ended && (RANK[to] ?? 0) > (RANK[cur] ?? 0);
  if (!forward) {
    // Backwards (e.g. "we received your application" after the interview was booked) is noise,
    // but a new interview or offer for an ended role is worth asking about.
    return ended && !ENDED.includes(to) ? { state: "suggested", to_stage: to } : { state: "noted", to_stage: null };
  }
  return input.autoApply && input.confidence === "high" ? { state: "applied", to_stage: to } : { state: "suggested", to_stage: to };
}

/** The Gmail search the sync script runs. Kept here so the app shows the same query it documents. */
export const GMAIL_QUERY = [
  "-in:sent -in:chats -category:promotions -category:social -from:newsletters-noreply@linkedin.com -from:github.com",
  "(",
  "from:(greenhouse.io OR greenhouse-mail.io OR lever.co OR ashbyhq.com OR myworkday.com OR workday.com OR smartrecruiters.com",
  "OR icims.com OR jobvite.com OR taleo.net OR successfactors.com OR workablemail.com OR rippling.com OR bamboohr.com OR paylocity.com)",
  'OR subject:("your application" OR "application received" OR "thank you for applying" OR "thanks for applying" OR "application was sent"',
  'OR "your candidacy" OR interview OR "next steps" OR "offer letter" OR assessment OR "update on your application" OR "regarding your application")',
  ")",
  '-subject:("is hiring" OR "apply now" OR "jobs similar" OR "job alert" OR "jobs for you" OR "picked for you" OR "recommended" OR "expiring")',
].join(" ");
