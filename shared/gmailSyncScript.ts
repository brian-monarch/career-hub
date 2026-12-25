import { DIGEST_LABEL } from "./digest.js";
import { GMAIL_QUERY } from "./emailStatus.js";
import { LINKEDIN_SCRIPT } from "./linkedinEmail.js";

/**
 * The Google Apps Script each user pastes into script.google.com (their own Google account).
 * It searches their Gmail for job-search mail every hour and sends new messages to Career Hub,
 * and once a day, around noon their time, emails them the Career Hub daily summary from their own Gmail.
 * Nothing in Career Hub can read their mailbox; it only sees what this script sends.
 * The app fills in the URL and the user's sync token (Preferences > Gmail status sync).
 */
export function gmailSyncScript(appUrl: string, token: string): string {
  return `// Career Hub: Gmail job status sync
// Paste into a new project at https://script.google.com, save, pick "setup" in the toolbar and press Run.
// It syncs every hour, and emails you the Career Hub daily summary around noon.
// To stop either one: Triggers (clock icon) > delete it, or delete this project.

const APP_URL = ${JSON.stringify(appUrl)};
const TOKEN = ${JSON.stringify(token)};
const QUERY = ${JSON.stringify(GMAIL_QUERY)};
const FIRST_RUN_DAYS = 45; // how far back the first run looks
const DAILY_EMAIL_HOUR = 12; // noon, in this project's time zone (Project Settings)
const DAILY_EMAIL_LABEL = ${JSON.stringify(DIGEST_LABEL)};

/** Run once: asks for permission, installs the hourly sync and the daily email, and syncs now. */
function setup() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "syncJobEmail")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncJobEmail").timeBased().everyHours(1).create();
  setupDailyEmail();
  // If the first sync stops partway, the hourly one picks it up; the LinkedIn check still has to be installed.
  try {
    syncJobEmail();
  } finally {
    setupLinkedInJobs();
  }
}

/** Installs (or reinstalls) only the daily email, around noon. Safe to run again. */
function setupDailyEmail() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "sendDailyEmail")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sendDailyEmail").timeBased().everyDays(1).atHour(DAILY_EMAIL_HOUR).nearMinute(0).create();
}

/** Emails you the Career Hub daily summary from your own Gmail, labeled "Career Hub". Run it by hand to preview. */
function sendDailyEmail() {
  const tz = Session.getScriptTimeZone();
  const res = UrlFetchApp.fetch(APP_URL + "/api/daily-digest?tz=" + encodeURIComponent(tz), {
    headers: { Authorization: "Bearer " + TOKEN },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error("Career Hub daily email failed (" + res.getResponseCode() + "): " + res.getContentText().slice(0, 300));
  }
  const digest = JSON.parse(res.getContentText());
  const me = Session.getEffectiveUser().getEmail();
  GmailApp.sendEmail(me, digest.subject, digest.text, { htmlBody: digest.html, name: "Career Hub" });

  const label = GmailApp.getUserLabelByName(DAILY_EMAIL_LABEL) || GmailApp.createLabel(DAILY_EMAIL_LABEL);
  for (let i = 0; i < 5; i++) {
    Utilities.sleep(2000); // the sent message takes a moment to show up in search
    const threads = GmailApp.search('from:me to:me subject:"' + digest.subject.replace(/"/g, "") + '" newer_than:1d', 0, 1);
    if (threads.length) {
      threads[0].addLabel(label);
      break;
    }
  }
  console.log("Sent: " + digest.subject);
}

/** Sends job-search mail received since the last run (with an hour of overlap; Career Hub skips repeats). */
function syncJobEmail() {
  const props = PropertiesService.getScriptProperties();
  const startedAt = Math.floor(Date.now() / 1000);
  const last = Number(props.getProperty("lastSync") || 0);
  const since = last ? last - 3600 : startedAt - FIRST_RUN_DAYS * 86400;
  const me = Session.getEffectiveUser().getEmail().toLowerCase();

  const messages = [];
  for (let start = 0; start < 500; start += 100) {
    const threads = GmailApp.search(QUERY + " after:" + since, start, 100);
    threads.forEach((thread) =>
      thread.getMessages().forEach((m) => {
        if (m.getDate().getTime() / 1000 < since) return;
        if (m.getFrom().toLowerCase().indexOf(me) >= 0) return; // your own replies
        messages.push({
          id: m.getId(),
          threadId: thread.getId(),
          date: m.getDate().toISOString(),
          from: m.getFrom(),
          subject: m.getSubject(),
          body: m.getPlainBody().slice(0, 8000),
        });
      }),
    );
    if (threads.length < 100) break;
  }

  // Always calls in at least once, so Career Hub can show when Gmail was last checked.
  for (let i = 0; i === 0 || i < messages.length; i += 20) {
    const res = UrlFetchApp.fetch(APP_URL + "/api/email-status", {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + TOKEN },
      payload: JSON.stringify({ messages: messages.slice(i, i + 20) }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) {
      throw new Error("Career Hub sync failed (" + res.getResponseCode() + "): " + res.getContentText().slice(0, 300));
    }
  }
  props.setProperty("lastSync", String(startedAt));
  console.log("Sent " + messages.length + " job emails to Career Hub.");
}

${LINKEDIN_SCRIPT}`;
}
