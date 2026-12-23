import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { KIND_LABEL, type PipelineStage } from "@shared/emailStatus";
import { gmailSyncScript } from "@shared/gmailSyncScript";
import { Button } from "@/platform/ui/Button";
import { Card } from "@/platform/ui/primitives";
import {
  gmailLink,
  makeToken,
  useAcceptUpdate,
  useDismissUpdate,
  useEmailUpdates,
  useSaveSyncSettings,
  useSyncSettings,
  useUndoUpdate,
  type EmailUpdate,
} from "./emailData";

export const STAGE_NAME: Record<PipelineStage, string> = {
  identified: "Identified",
  networking: "Networking",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  closed: "Closed",
};

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const senderName = (s: string | null) => (s ?? "").replace(/<[^>]*>/, "").replace(/"/g, "").trim() || s || "";
const RECENT_MS = 14 * 86_400_000;

/**
 * Top of the Pipeline page: what Gmail says changed.
 * Suggestions wait for Accept or Dismiss; moves the app made on its own show for two weeks with Undo.
 */
export function EmailUpdatesPanel() {
  const { data: updates = [] } = useEmailUpdates();
  const { data: sync } = useSyncSettings();
  const [showLog, setShowLog] = useState(false);

  const pending = updates.filter((u) => u.state === "suggested");
  const recent = updates.filter((u) => (u.state === "applied" || u.state === "undone") && Date.now() - new Date(u.decided_at ?? u.created_at).getTime() < RECENT_MS);
  const log = updates.filter((u) => u.state === "noted" || u.state === "dismissed");

  if (!sync?.email_sync_token_hash && !updates.length) {
    return (
      <p className="mb-5 text-sm text-stone-400">
        Want this board to update itself from Gmail? <Link to="/preferences#gmail" className="text-brass-300 hover:underline">Turn on Gmail status sync →</Link>
      </p>
    );
  }
  if (!pending.length && !recent.length && !log.length) {
    return <p className="mb-5 font-mono text-xs text-stone-500">Gmail sync on · last checked {sync?.email_last_sync_at ? new Date(sync.email_last_sync_at).toLocaleString() : "not yet"} · no job emails yet</p>;
  }

  return (
    <Card className="mb-6 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">From your email</p>
        <p className="font-mono text-xs text-stone-500">
          last checked {sync?.email_last_sync_at ? new Date(sync.email_last_sync_at).toLocaleString() : "never"}
        </p>
      </div>

      {pending.length > 0 && (
        <ul className="space-y-2">
          {pending.map((u) => <UpdateRow key={u.id} u={u} />)}
        </ul>
      )}
      {recent.length > 0 && (
        <ul className="space-y-2">
          {recent.map((u) => <UpdateRow key={u.id} u={u} />)}
        </ul>
      )}
      {log.length > 0 && (
        <div>
          <button className="eyebrow cursor-pointer hover:text-stone-200" onClick={() => setShowLog((v) => !v)}>
            {showLog ? "−" : "+"} {log.length} other job email{log.length === 1 ? "" : "s"} (no change needed)
          </button>
          {showLog && (
            <ul className="mt-2 space-y-2">
              {log.map((u) => <UpdateRow key={u.id} u={u} />)}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

function UpdateRow({ u }: { u: EmailUpdate }) {
  const accept = useAcceptUpdate();
  const dismiss = useDismissUpdate();
  const undo = useUndoUpdate();
  const err = (accept.error ?? dismiss.error ?? undo.error) as Error | null;
  const to = u.to_stage ? STAGE_NAME[u.to_stage] : null;
  const from = u.from_stage ? STAGE_NAME[u.from_stage] : null;

  let headline: string;
  if (u.state === "suggested") headline = u.posting_id ? `Move to ${to}?` : `Add to pipeline as ${to}?`;
  else if (u.state === "applied") headline = from ? `${u.auto ? "Moved" : "You moved it"} ${from} → ${to}` : `Added as ${to}`;
  else if (u.state === "undone") headline = `Undone, back to ${from}`;
  else if (u.state === "dismissed") headline = "Dismissed";
  else headline = "No change needed";

  return (
    <li className="rounded-md border border-stone-700/70 bg-navy-900/60 p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-stone-100">
            <span className="text-stone-400">{KIND_LABEL[u.kind]} · </span>
            {[u.company, u.title].filter(Boolean).join(" — ") || "Unknown role"}
          </p>
          <p className={`mt-0.5 text-sm ${u.state === "suggested" ? "text-brass-300" : u.state === "applied" ? "text-sage-300" : "text-stone-400"}`}>
            {headline}
            {u.state === "suggested" && u.confidence && u.confidence !== "high" && <span className="text-stone-500"> · {u.confidence} confidence</span>}
          </p>
          {u.summary && <p className="mt-1 text-sm text-stone-300">{u.summary}</p>}
          <p className="mt-1 truncate font-mono text-[11px] text-stone-500">
            {shortDate(u.received_at)} · {senderName(u.sender)} · {u.subject}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {u.state === "suggested" && u.to_stage && (
            <Button className="px-3 py-1.5" disabled={accept.isPending} onClick={() => accept.mutate(u)}>
              {u.posting_id ? `Move to ${to}` : "Add"}
            </Button>
          )}
          {u.state === "suggested" && (
            <Button variant="ghost" className="px-3 py-1.5" disabled={dismiss.isPending} onClick={() => dismiss.mutate(u)}>
              Dismiss
            </Button>
          )}
          {u.state === "applied" && u.from_stage && (
            <Button variant="secondary" className="px-3 py-1.5" disabled={undo.isPending} onClick={() => undo.mutate(u)}>
              Undo
            </Button>
          )}
          <a href={gmailLink(u)} target="_blank" rel="noreferrer" className="text-xs text-stone-400 hover:text-stone-200">
            Open ↗
          </a>
        </div>
      </div>
      {err && <p className="mt-2 text-sm text-terracotta-300">{err.message}</p>}
    </li>
  );
}

/** In the role drawer: every job email tied to this role. */
export function PostingEmailHistory({ postingId }: { postingId: string }) {
  const { data: updates = [] } = useEmailUpdates();
  const mine = updates.filter((u) => u.posting_id === postingId);
  if (!mine.length) return null;
  return (
    <div className="mt-6">
      <p className="eyebrow mb-2">Emails about this role</p>
      <ul className="space-y-2">
        {mine.map((u) => (
          <li key={u.id} className="text-sm">
            <a href={gmailLink(u)} target="_blank" rel="noreferrer" className="text-stone-200 hover:underline">
              {shortDate(u.received_at)} · {KIND_LABEL[u.kind]}
            </a>
            {u.summary && <span className="text-stone-400"> — {u.summary}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Preferences: set up the Gmail script and choose whether confident updates apply on their own. */
export function GmailSyncCard() {
  const { data: sync, isLoading } = useSyncSettings();
  const save = useSaveSyncSettings();
  const [script, setScript] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function newScript() {
    const { token, hash } = await makeToken();
    await save.mutateAsync({ email_sync_token_hash: hash });
    setCopied(false);
    setScript(gmailSyncScript(window.location.origin, token));
  }

  async function copy() {
    if (!script) return;
    await navigator.clipboard.writeText(script);
    setCopied(true);
  }

  useEffect(() => {
    if (!isLoading && window.location.hash === "#gmail") document.getElementById("gmail")?.scrollIntoView({ behavior: "smooth" });
  }, [isLoading]);

  if (isLoading) return null;
  const on = Boolean(sync?.email_sync_token_hash);

  return (
    <Card className="mt-6">
      <div id="gmail" className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-stone-100">Gmail status sync</h2>
        <span className={`font-mono text-xs ${on ? "text-sage-300" : "text-stone-500"}`}>
          {on ? `on · last checked ${sync?.email_last_sync_at ? new Date(sync.email_last_sync_at).toLocaleString() : "not yet"}` : "off"}
        </span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-stone-400">
        A small script in your own Google account checks Gmail every hour for application confirmations, interview requests,
        rejections and offers, and sends only those to Career Hub. Claude reads each one and updates the matching role on
        your Pipeline. Career Hub keeps the sender, subject and a one-line summary, never the email itself. The same script
        also picks up LinkedIn&apos;s job alert and saved-job emails and adds their roles to Discover, and it
        emails you a short Career Hub summary around noon each day: new roles, your pipeline by stage, and what needs action.
      </p>

      {on && !script && (
        <p className="mt-3 max-w-2xl text-sm text-stone-400">
          Clear updates move the role on their own; anything unsure waits for you. Undo any move from the Pipeline page.
        </p>
      )}
      {!script && !on && (
        <div className="mt-5">
          <Button disabled={save.isPending} onClick={newScript}>Set up Gmail sync</Button>
        </div>
      )}
      {!script && on && (
        <button className="mt-4 cursor-pointer text-xs text-stone-500 hover:text-stone-300" disabled={save.isPending} onClick={newScript}>
          Reinstall or move to another Google account (replaces the current script)
        </button>
      )}
      {save.error && <p className="mt-2 text-sm text-terracotta-300">{(save.error as Error).message}</p>}

      {script && (
        <div className="mt-5 space-y-3 text-sm text-stone-300">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Copy the script below. It holds your private sync key, so don&apos;t share it; you won&apos;t see it again.</li>
            <li>
              Open{" "}
              <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer" className="text-brass-300 hover:underline">
                a new Apps Script project ↗
              </a>{" "}
              (signed in to the Gmail you job hunt from), replace everything in Code.gs with it, and save.
            </li>
            <li>Choose <span className="font-mono">setup</span> in the function menu, press Run, and allow access. Google may warn the app is unverified: it&apos;s your own script, so choose Advanced, then Go to it.</li>
            <li>The first run looks back 45 days. Then it runs every hour, and the daily summary arrives around noon with a &quot;Career Hub&quot; label. Results show at the top of your Pipeline.</li>
          </ol>
          <div className="flex items-center gap-3">
            <Button onClick={copy}>{copied ? "Copied" : "Copy script"}</Button>
            <Button variant="ghost" onClick={() => setScript(null)}>Done</Button>
          </div>
          <textarea readOnly className="field h-48 font-mono text-xs" value={script} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
    </Card>
  );
}
