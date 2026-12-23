/**
 * LinkedIn's own emails, read as a source of roles: job alerts, and the "apply to your saved jobs" reminders.
 * LinkedIn's pages are never requested; this only uses what LinkedIn already sent. Pure functions, shared by the
 * server (server/linkedinEmail.ts) and the Gmail script's search (shared/gmailSyncScript.ts).
 */

/** The Gmail search for these emails. Application confirmations come from the same sender and are left to the status sync. */
export const LINKEDIN_QUERY =
  '{from:jobalerts-noreply@linkedin.com (from:jobs-noreply@linkedin.com "saved job")} -subject:"your application"';

/** How a role he saved on LinkedIn is labeled (job_matches.via). These go straight to the review queue. */
export const SAVED_VIA = "LinkedIn saved";
export const ALERT_VIA = "LinkedIn alert";

export type LinkedInEmailJob = { id: string; title: string; company: string; location: string | null };

/** Which of LinkedIn's job emails this is, or null when it isn't one. */
export function linkedInEmailKind(m: { from: string; subject: string; body: string }): "alert" | "saved" | null {
  const address = (m.from.match(/<([^<>]+)>\s*$/)?.[1] ?? m.from).trim().toLowerCase();
  if (address === "jobalerts-noreply@linkedin.com") return "alert";
  if (address !== "jobs-noreply@linkedin.com" || /your application/i.test(m.subject)) return null;
  return /\bsaved jobs?\b/i.test(m.body) && JOB_LINK.test(m.body) ? "saved" : null;
}

const JOB_LINK = /linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^\s/?]*-)?(\d{6,})/i;
/** Lines that can sit directly above a job's title. */
const LEAD_IN = /^(hi\b.*,|your (other )?saved jobs?\b.*|new jobs\b.*|.*\bbased on your alert\b.*|.*\bnew jobs? match.*)$/i;

/** True when a "See all jobs" link belongs to an alert for remote roles only. */
function isRemoteAlert(line: string): boolean {
  const url = line.match(/https?:\/\/\S+/)?.[0];
  if (!url || !URL.canParse(url)) return false;
  const keywords = new URL(url).searchParams.get("keywords") ?? "";
  return /\bremote\b/i.test(keywords) && !/\b(hybrid|on-?site)\b/i.test(keywords);
}

/**
 * Reads the jobs out of an email's plain text. Each job is a block of title, company and location lines, then
 * optional notes ("6 connections", pay), then "View job: <link>".
 */
export function parseLinkedInEmail(body: string): LinkedInEmailJob[] {
  const jobs = new Map<string, LinkedInEmailJob>();
  let block: string[] = [];
  let section: LinkedInEmailJob[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const id = /^view job:/i.test(line) ? line.match(JOB_LINK)?.[1] : undefined;
    if (id) {
      const job = readBlock(block, id);
      if (job && !jobs.has(id)) {
        jobs.set(id, job);
        section.push(job);
      }
      block = [];
    } else if (/^see all jobs\b/i.test(line)) {
      // The email leaves out the workplace type, but says which alert the jobs above came from.
      if (isRemoteAlert(line)) for (const j of section) j.location = [j.location, "from your alert for remote roles"].filter(Boolean).join(" · ");
      section = [];
      block = [];
    } else if (/^-{5,}$/.test(line) || /https?:\/\//.test(line)) {
      block = [];
    } else {
      block.push(line);
    }
  }
  return [...jobs.values()];
}

function readBlock(lines: string[], id: string): LinkedInEmailJob | null {
  const paragraphs = lines
    .join("\n")
    .split(/\n{2,}/)
    .map((p) => p.split("\n").filter((l) => l && !LEAD_IN.test(l)));
  const [title, company, location] = paragraphs.filter((p) => p.length >= 3).pop() ?? [];
  return title && company ? { id, title: title.slice(0, 300), company: company.slice(0, 200), location: location?.slice(0, 200) ?? null } : null;
}

export const linkedInJobUrl = (id: string) => `https://www.linkedin.com/jobs/view/${id}/`;

/**
 * The part of the script that sends LinkedIn's job alerts and saved-job reminders. On its own it can be pasted
 * at the end of a script made before this existed: it only needs that script's APP_URL and TOKEN.
 */
export const LINKEDIN_SCRIPT = `/** Installs (or reinstalls) the LinkedIn job email check, and runs it now. Safe to run again. */
function setupLinkedInJobs() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "syncLinkedInJobs")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncLinkedInJobs").timeBased().everyHours(1).create();
  syncLinkedInJobs();
}

/** Sends LinkedIn's job alerts and saved-job reminders, so their roles show up in Discover. First run: last 7 days. */
function syncLinkedInJobs() {
  const props = PropertiesService.getScriptProperties();
  const startedAt = Math.floor(Date.now() / 1000);
  const last = Number(props.getProperty("lastLinkedInSync") || 0);
  const since = last ? last - 3600 : startedAt - 7 * 86400;
  const messages = [];
  GmailApp.search(${JSON.stringify(LINKEDIN_QUERY)} + " after:" + since, 0, 100).forEach((thread) =>
    thread.getMessages().forEach((m) => {
      if (m.getDate().getTime() / 1000 < since) return;
      messages.push({
        id: m.getId(),
        date: m.getDate().toISOString(),
        from: m.getFrom(),
        subject: m.getSubject(),
        // LinkedIn's links carry tracking and sign-in codes. Drop them before anything leaves Gmail.
        body: m.getPlainBody().replace(/([?&])(trackingId|refId|lipi|midToken|midSig|trk|trkEmail|eid|otpToken|loid)=[^&\\s]*/g, "$1").slice(0, 20000),
      });
    }),
  );
  for (let i = 0; i < messages.length; i += 20) {
    const res = UrlFetchApp.fetch(APP_URL + "/api/email-status", {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + TOKEN },
      payload: JSON.stringify({ messages: messages.slice(i, i + 20) }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) {
      throw new Error("LinkedIn job sync failed (" + res.getResponseCode() + "): " + res.getContentText().slice(0, 300));
    }
    console.log(res.getContentText());
  }
  props.setProperty("lastLinkedInSync", String(startedAt));
  console.log("Sent " + messages.length + " LinkedIn job emails to Career Hub.");
}
`;
