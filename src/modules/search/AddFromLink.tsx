import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { JobMatch } from "@/platform/data/types";
import { Button } from "@/platform/ui/Button";
import { Label } from "@/platform/ui/primitives";
import { hintFromUrl, isNoReadSite, normalizeJobUrl, type LinkedPosting } from "@shared/job-link";
import { addPosting, findInPipeline, profileComplete, profileForApi, readJobLink, useProfile, usePromoteMatch, type NewPosting } from "./data";
import { FitBadge, formatComp } from "./FitDetail";

const MIN_TEXT = 40;

type Done = { match: JobMatch; postingId: string | null };

/**
 * Paste a link: the posting is read, filled in and scored. When the site can't be read, the role is found by name
 * and he picks the right one. The description box is the last resort.
 * With toPipeline the scored role goes straight to Identified; otherwise it lands in the review queue with an Add button.
 */
export function AddFromLink({ toPipeline = false }: { toPipeline?: boolean }) {
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const promote = usePromoteMatch();
  const [url, setUrl] = useState("");
  const [role, setRole] = useState("");
  const [company, setCompany] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [choices, setChoices] = useState<LinkedPosting[]>([]);
  const [existing, setExisting] = useState<{ id: string; title: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const link = normalizeJobUrl(url);
  const ready = profileComplete(profile);
  const noRead = Boolean(link && isNoReadSite(link));
  // LinkedIn and similar can't be read, so the original posting is found by role and company instead.
  const needsName = noRead && !hintFromUrl(url);
  const hint = role.trim() && company.trim() ? `${role.trim()} at ${company.trim()}` : role.trim() || company.trim();
  const hasText = pasting && text.trim().length >= MIN_TEXT;
  const canSubmit = ready && !busy && (pasting ? hasText : Boolean(link) && (!needsName || Boolean(role.trim() && company.trim())));

  function clearResult() {
    setProblem("");
    setChoices([]);
    setExisting(null);
    setDone(null);
  }

  async function run(work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save(posting: NewPosting) {
    if (!profileComplete(profile)) return;
    setBusy(posting.found ? `Scoring ${posting.found.title} at ${posting.found.company}…` : "Scoring…");
    const match = await addPosting(profileForApi(profile), posting);
    qc.invalidateQueries({ queryKey: ["job_matches"] });
    // Scored and saved: show it now, so a failed Add below doesn't hide the result.
    setDone({ match, postingId: null });
    setChoices([]);
    setUrl("");
    setRole("");
    setCompany("");
    setText("");
    setPasting(false);
    if (toPipeline) setDone({ match, postingId: (await promote.mutateAsync(match)).id });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    clearResult();
    run(async () => {
      if (link) {
        setBusy("Checking…");
        const already = await findInPipeline(link);
        if (already) return setExisting(already);
      }
      if (hasText) return save({ link, text: text.trim().slice(0, 60000), typed: { role: role.trim(), company: company.trim() } });
      setBusy(noRead ? "Looking for the original posting… (up to a minute)" : "Reading the posting…");
      const res = await readJobLink(url.trim(), hint);
      if (res.status === "read") return save({ link, text: res.posting.description, found: res.posting });
      if (res.status === "choose") return setChoices(res.postings);
      setProblem(res.message);
      if (res.next === "paste") setPasting(true);
    });
  }

  async function pasteFromClipboard() {
    try {
      setText(await navigator.clipboard.readText());
    } catch {
      setProblem("Your browser didn't allow that. Tap in the box and paste instead.");
    }
  }

  function pick(p: LinkedPosting) {
    setProblem("");
    run(() => save({ link, text: p.description, found: p }));
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <p className="font-medium text-stone-100">Add a job from its link</p>
          <p className="mt-1 text-xs text-stone-500">Pay, location and the description fill in, and the role is scored against your preferences.</p>
        </div>
        <div>
          <Label htmlFor="job-link">Link</Label>
          <input
            id="job-link"
            className="field text-sm"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="https://…"
            value={url}
            disabled={Boolean(busy)}
            onChange={(e) => {
              setUrl(e.target.value);
              clearResult();
            }}
          />
        </div>
        {!pasting && (
          <div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="job-role">Role {needsName ? "(required)" : ""}</Label>
                <input
                  id="job-role"
                  className="field text-sm"
                  maxLength={110}
                  required={needsName}
                  placeholder="e.g. Director of Product"
                  value={role}
                  disabled={Boolean(busy)}
                  onChange={(e) => setRole(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="job-company">Company {needsName ? "(required)" : ""}</Label>
                <input
                  id="job-company"
                  className="field text-sm"
                  maxLength={80}
                  required={needsName}
                  placeholder="e.g. Acme"
                  value={company}
                  disabled={Boolean(busy)}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
            </div>
            <p className={`mt-1.5 text-xs ${needsName ? "text-brass-300" : "text-stone-500"}`}>
              {needsName
                ? "This site blocks apps from reading its postings. Add both and I'll find the original."
                : "LinkedIn, Indeed and Glassdoor links need both. For other links, leave them blank."}
            </p>
          </div>
        )}
        {pasting && (
          <div>
            <p className="mb-3 text-xs text-stone-300">
              {link ? (
                <a href={link} target="_blank" rel="noreferrer" className="text-brass-300 hover:underline">Open the posting ↗</a>
              ) : (
                "Open the posting"
              )}
              , select all, copy, then come back and paste. The whole page is fine: extra text is ignored.
            </p>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="job-text">Page text</Label>
              <Button type="button" variant="secondary" className="mb-1.5 px-3 py-1 text-xs" disabled={Boolean(busy)} onClick={pasteFromClipboard}>Paste</Button>
            </div>
            <textarea id="job-text" className="field text-sm" rows={8} value={text} disabled={Boolean(busy)} onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        <Button type="submit" className="w-full" disabled={!canSubmit}>
          {busy ? "Working…" : toPipeline ? "Score and add to pipeline" : "Score and add"}
        </Button>
        <button type="button" className="cursor-pointer text-xs text-stone-400 hover:text-stone-200" onClick={() => setPasting((v) => !v)}>
          {pasting ? "Use just the link" : "Paste the page text instead"}
        </button>
      </form>

      {!ready && profile !== undefined && (
        <p className="text-xs text-stone-400">
          Scoring needs your titles and locations first. <Link to="/preferences" className="text-brass-300 hover:underline">Open preferences</Link>
        </p>
      )}
      <div aria-live="polite" className="space-y-3 empty:hidden">
        {busy && <p className="text-xs text-brass-300">{busy}</p>}
        {problem && <p className="text-xs text-terracotta-300">{problem}</p>}
        {existing && (
          <p className="text-sm text-stone-300">
            Already in your pipeline: <Link to={`/pipeline?posting=${existing.id}`} className="text-brass-300 hover:underline">{existing.title}</Link>
          </p>
        )}
        {choices.length > 0 && !busy && (
          <div>
            <p className="text-sm text-stone-200">{choices.length === 1 ? "Is this the one?" : "Which one is it?"}</p>
            <ul className="mt-2 space-y-2">
              {choices.map((p) => (
                <li key={p.url} className="flex items-center gap-3 rounded-md border border-stone-700 p-3">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="text-stone-100">{p.title}</p>
                    <p className="text-xs text-stone-400">{[p.company, p.location].filter(Boolean).join(" · ")}</p>
                    <a href={p.url} target="_blank" rel="noreferrer" className="text-xs text-stone-500 hover:text-stone-200">
                      {new URL(p.url).hostname} ↗
                    </a>
                  </div>
                  <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => pick(p)}>Score it</Button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-stone-500">None of these? Change the role and company, or paste the page text.</p>
          </div>
        )}
        {done && <Result done={done} adding={promote.isPending} onAdd={() => run(async () => setDone({ ...done, postingId: (await promote.mutateAsync(done.match)).id }))} />}
      </div>
    </div>
  );
}

/** Always shows the score, since the review queue's fit filter can hide a low-scoring role. */
function Result({ done: { match: m, postingId }, adding, onAdd }: { done: Done; adding: boolean; onAdd: () => void }) {
  const meta = [m.company_name, m.location, formatComp(m.comp_min, m.comp_max)].filter(Boolean).join(" · ");
  return (
    <div className="animate-fade rounded-md border border-stone-700 p-3">
      <div className="flex items-start gap-3">
        <FitBadge score={m.fit_score} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-stone-100">{m.title}</p>
          <p className="text-xs text-stone-400">{meta}</p>
          {m.fit_summary && <p className="mt-2 text-xs text-stone-300">{m.fit_summary}</p>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-4 text-xs">
        {postingId ? (
          <Link to={`/pipeline?posting=${postingId}`} className="text-brass-300 hover:underline">In your pipeline. Open it →</Link>
        ) : (
          <>
            <Button className="px-3 py-1 text-xs" disabled={adding} onClick={onAdd}>{adding ? "Adding…" : "Add to pipeline"}</Button>
            <span className="text-stone-500">Also saved in your review queue.</span>
          </>
        )}
      </div>
    </div>
  );
}
