import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";
import type { Fit } from "@shared/jobs";
import { safeUrl, UNAVAILABLE_REASON } from "@shared/jobs-util";
import { Button } from "@/platform/ui/Button";
import { PageLoading } from "@/platform/ui/ErrorBoundary";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import type { FeedRun, JobMatch } from "@/platform/data/types";
import {
  addPastedPosting,
  descriptionLength,
  profileComplete,
  profileForApi,
  useCompanies,
  useDismissMatch,
  useFeedRuns,
  useHeld,
  useReleaseMatch,
  useMatches,
  useProfile,
  usePromoteMatch,
  useRescore,
  useRestoreMatch,
  useRunFeed,
  useUndoPromote,
} from "./data";
import { SWIPE_THRESHOLD, useSwipe } from "./useSwipe";
import { FitBadge, FitDetail, formatComp } from "./FitDetail";

const DISMISS_REASONS = ["Too senior", "Too junior", "Comp", "Location", "Domain", "Company", "Not interested", UNAVAILABLE_REASON];
const MISSING_SKILL = "Missing skill";
/** Roles not added to the pipeline are cleaned up at this age (see api/job-feed.ts). */
const MAX_AGE_DAYS = 21;
const DAY = 86_400_000;
const MIN_SCORES = [0, 5, 6, 7] as const;

type SortKey = "score" | "age" | "company";
type View = "queue" | "held" | "dismissed";
type Added = { matchId: string; postingId: string; title: string };

function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: preference just isn't remembered */
  }
}

/** Age in days, by posting date when the board gives one, else when it was found. */
function ageDays(m: JobMatch) {
  return Math.max(0, Math.floor((Date.now() - new Date(m.posted_at ?? m.found_at).getTime()) / DAY));
}

function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function DiscoverPage() {
  const { data: profile, isLoading: loadingProfile } = useProfile();
  const { data: companies = [] } = useCompanies();
  const { data: matches = [], isLoading } = useMatches();
  const [view, setView] = useState<View>("queue");
  const [minScore, setMinScoreState] = useState<number>(() => readPref("discover.minScore", 6));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "score", desc: true });
  const [added, setAdded] = useState<Added | null>(null);

  const setMinScore = (n: number) => {
    setMinScoreState(n);
    writePref("discover.minScore", n);
  };

  const ready = profileComplete(profile);
  const scannable = companies.filter((c) => c.watchlist && c.ats && c.ats !== "other").length;

  const queue = matches.filter((m) => m.status === "new");
  const dismissed = matches.filter((m) => m.status === "dismissed");
  const { data: held = [], isLoading: loadingHeld } = useHeld(view === "held");
  const base = view === "queue" ? queue : view === "held" ? held : dismissed;
  const hiddenLow = view === "queue" ? queue.filter((m) => m.fit_score != null && m.fit_score < minScore).length : 0;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = base.filter(
      (m) =>
        (view !== "queue" || m.fit_score == null || m.fit_score >= minScore) &&
        (!q || `${m.title} ${m.company_name} ${m.location ?? ""}`.toLowerCase().includes(q)),
    );
    const dir = sort.desc ? -1 : 1;
    const byScore = (a: JobMatch, b: JobMatch) => {
      // Unscored roles sit below scored ones whichever way the column is sorted.
      if (a.fit_score == null || b.fit_score == null) {
        if (a.fit_score != null || b.fit_score != null) return (a.fit_score == null ? 1 : 0) - (b.fit_score == null ? 1 : 0);
        return dir * ((a.triage_score ?? 0) - (b.triage_score ?? 0));
      }
      return dir * (a.fit_score - b.fit_score);
    };
    return filtered.sort((a, b) => {
      const primary =
        sort.key === "score" ? byScore(a, b) : sort.key === "age" ? dir * (ageDays(a) - ageDays(b)) : dir * a.company_name.localeCompare(b.company_name);
      return primary || byScore(a, b) || new Date(b.found_at).getTime() - new Date(a.found_at).getTime();
    });
  }, [base, view, minScore, query, sort]);

  if (loadingProfile) return <PageLoading />;

  return (
    <>
      <PageHeader eyebrow="Search" title="Discover">
        <RunNowButton disabled={!ready} />
      </PageHeader>

      {!ready && (
        <Card className="mb-6 border-brass-300/40">
          <p className="text-stone-200">Set your search preferences first.</p>
          <p className="mt-1 text-sm text-stone-400">
            Fit scores are judged against your titles, level, locations and comp floors.{" "}
            <Link to="/preferences" className="text-brass-300 underline-offset-2 hover:underline">Open preferences</Link>
          </p>
        </Card>
      )}
      {ready && !scannable && (
        <p className="mb-6 text-sm text-stone-400">
          No scannable companies yet. Add careers pages on the <Link to="/watchlist" className="text-brass-300 hover:underline">watchlist</Link>, or paste a posting below.
        </p>
      )}

      <FeedStatus />

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex rounded-md border border-stone-700 p-0.5 text-sm">
          <Tab active={view === "queue"} onClick={() => setView("queue")}>Review queue · {queue.length}</Tab>
          <Tab active={view === "held"} onClick={() => setView("held")}>Held back</Tab>
          <Tab active={view === "dismissed"} onClick={() => setView("dismissed")}>Dismissed · {dismissed.length}</Tab>
        </div>
        {view === "queue" && (
          <div className="flex items-center gap-1 text-sm" role="group" aria-label="Minimum fit score">
            <span className="mr-1 text-xs text-stone-500">Fit</span>
            {MIN_SCORES.map((n) => (
              <Tab key={n} active={minScore === n} onClick={() => setMinScore(n)} compact>
                {n === 0 ? "All" : `${n}+`}
              </Tab>
            ))}
          </div>
        )}
        <input
          className="field ml-auto max-w-56 py-1.5 text-sm"
          placeholder="Filter by role, company, place"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter roles"
        />
      </div>

      {view === "queue" && rows.length > 0 && (
        <p className="mb-3 text-xs text-stone-500 sm:hidden">Swipe a role right to add it, left to reject it.</p>
      )}
      {view === "held" && (
        <p className="mb-3 max-w-3xl text-xs text-stone-500">
          Roles found but not in today&apos;s top {profile?.daily_new_limit ?? 5}. They compete for later days&apos; slots until they&apos;re 21 days old. A
          faded score is the quick pre-screen; a full score comes when a role looks promising.
        </p>
      )}
      {isLoading || (view === "held" && loadingHeld) ? null : rows.length === 0 ? (
        <Empty title={view === "queue" ? "Nothing to review" : view === "held" ? "Nothing held back" : "Nothing dismissed"}>
          {view === "queue"
            ? hiddenLow
              ? `${hiddenLow} lower-fit ${hiddenLow === 1 ? "role is" : "roles are"} hidden by the fit filter.`
              : `Your best ${profile?.daily_new_limit ?? 5} new roles land here each morning.`
            : view === "held"
              ? "Everything found so far has been released or cleaned up."
              : "Roles you pass on show up here until they're cleaned up."}
        </Empty>
      ) : (
        <div className="card overflow-x-auto shadow-deep">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-700 text-xs text-stone-500">
              <tr>
                <SortHeader label="Fit" k="score" sort={sort} setSort={setSort} className="w-14 pl-4" />
                <th className="px-3 py-2.5 font-medium">Role</th>
                <SortHeader label="Company" k="company" sort={sort} setSort={setSort} className="hidden sm:table-cell" />
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Location</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Comp</th>
                <SortHeader label="Age" k="age" sort={sort} setSort={setSort} />
                <th className="px-3 py-2.5 pr-4 sm:w-24"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => <MatchRow key={m.id} match={m} onAdded={setAdded} />)}
            </tbody>
          </table>
          {hiddenLow > 0 && (
            <p className="border-t border-stone-700 px-4 py-2.5 text-xs text-stone-500">
              {hiddenLow} lower-fit {hiddenLow === 1 ? "role" : "roles"} hidden. That's about the role, not about you.{" "}
              <button className="cursor-pointer text-stone-400 underline-offset-2 hover:underline" onClick={() => setMinScore(0)}>Show all</button>
            </p>
          )}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PasteCard disabled={!ready} />
        <EmailIntake />
      </div>
      {added && <UndoAdd added={added} onDone={() => setAdded(null)} />}
    </>
  );
}

/** Confirms an Add and offers to take it back for a few seconds, since a swipe is easy to make by accident. */
function UndoAdd({ added, onDone }: { added: Added; onDone: () => void }) {
  const undo = useUndoPromote();
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), 8000);
    return () => clearTimeout(t);
  }, [added]);
  return (
    <div role="status" className="animate-fade fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-lg border border-stone-700 bg-navy-900 px-4 py-3 text-sm shadow-deep">
      <span className="min-w-0 flex-1 truncate text-stone-200">
        Added <span className="font-medium">{added.title}</span> to the pipeline
      </span>
      <button
        className="cursor-pointer font-medium text-brass-300 hover:underline disabled:opacity-50"
        disabled={undo.isPending}
        onClick={() => undo.mutate({ matchId: added.matchId, postingId: added.postingId }, { onSettled: onDone })}
      >
        {undo.isPending ? "Undoing…" : "Undo"}
      </button>
    </div>
  );
}

function Tab({ active, onClick, children, compact }: { active: boolean; onClick: () => void; children: ReactNode; compact?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`cursor-pointer rounded ${compact ? "px-2 py-1 text-xs" : "px-3 py-1"} transition-colors duration-150 ${
        active ? "bg-navy-800 text-stone-100" : "text-stone-400 hover:text-stone-200"
      }`}
    >
      {children}
    </button>
  );
}

function SortHeader({
  label,
  k,
  sort,
  setSort,
  className = "",
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; desc: boolean };
  setSort: (s: { key: SortKey; desc: boolean }) => void;
  className?: string;
}) {
  const active = sort.key === k;
  return (
    <th className={`px-3 py-2.5 font-medium ${className}`} aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button
        className={`cursor-pointer hover:text-stone-200 ${active ? "text-stone-200" : ""}`}
        onClick={() => setSort({ key: k, desc: active ? !sort.desc : k !== "company" })}
      >
        {label} {active && (sort.desc ? "↓" : "↑")}
      </button>
    </th>
  );
}

function RunNowButton({ disabled }: { disabled: boolean }) {
  const run = useRunFeed();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button onClick={() => run.mutate()} disabled={disabled || run.isPending} title="Runs the daily job now: clean up, scan, add new roles, score">
        {run.isPending ? "Running… (up to 5 min)" : "Run now"}
      </Button>
      {run.error && <p className="max-w-xs text-right text-xs text-terracotta-300">{(run.error as Error).message}</p>}
    </div>
  );
}

function FeedStatus() {
  const { data: runs = [] } = useFeedRuns();
  const [showErrors, setShowErrors] = useState(false);
  const last = runs.find((r) => r.finished_at) as FeedRun | undefined;
  const running = runs.find((r) => !r.finished_at && Date.now() - new Date(r.started_at).getTime() < 6 * 60_000);
  const lastScheduled = runs.find((r) => r.trigger === "schedule");

  return (
    <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-stone-400">
      <span>
        <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-sage-400 align-middle" aria-hidden />
        Runs daily around 5 AM Central. Roles you don't add to the pipeline clear after {MAX_AGE_DAYS} days.
      </span>
      {running && <span className="text-brass-300">Run in progress, started {timeAgo(running.started_at)}.</span>}
      {last ? (
        <span>
          Last run {timeAgo(last.finished_at!)}: <span className="text-stone-200">{last.released ?? 0} added to your queue</span> · {last.added} new found
          of {last.found} from {sourceSummary(last)} · {last.duplicates} already seen · {last.scored} scored · {last.pruned} cleaned up
          {last.errors.length > 0 && (
            <button className="ml-2 cursor-pointer text-terracotta-300 hover:underline" onClick={() => setShowErrors((v) => !v)}>
              {last.errors.length} {last.errors.length === 1 ? "issue" : "issues"}
            </button>
          )}
        </span>
      ) : (
        !running && <span>No runs yet. Use Run now, or wait for the first scheduled run.</span>
      )}
      {runs.length > 0 && !lastScheduled && <span className="text-stone-500">The schedule hasn't run yet.</span>}
      {showErrors && last && (
        <ul className="mt-1 w-full list-disc space-y-0.5 pl-5 text-terracotta-300">
          {last.errors.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = { jsearch: "job sites", adzuna: "Adzuna" };

function sourceSummary(run: FeedRun) {
  const sites = Object.entries(run.sources ?? {})
    .filter(([k]) => SOURCE_LABEL[k])
    .map(([k, n]) => `${n} ${SOURCE_LABEL[k]}`);
  return [`${run.companies_scanned} company ${run.companies_scanned === 1 ? "board" : "boards"}`, ...sites].join(", ");
}

function MatchRow({ match: m, onAdded }: { match: JobMatch; onAdded: (a: Added) => void }) {
  // Home links to a role with ?match=<id>: open that row and bring it into view.
  const [params] = useSearchParams();
  const linked = params.get("match") === m.id;
  const rowRef = useRef<HTMLTableRowElement>(null);
  const [open, setOpen] = useState(linked);
  useEffect(() => {
    if (linked) rowRef.current?.scrollIntoView({ block: "center" });
  }, [linked]);
  const [dismissing, setDismissing] = useState(false);
  const [skillNote, setSkillNote] = useState<string | null>(null);
  const promote = usePromoteMatch();
  const dismiss = useDismissMatch();
  const restore = useRestoreMatch();
  const releaseNow = useReleaseMatch();
  const rescore = useRescore();
  const { data: profile } = useProfile();
  const fit = m.fit_detail as Fit | null;
  const comp = formatComp(m.comp_min, m.comp_max);
  const age = ageDays(m);
  const clearsIn = MAX_AGE_DAYS - age;
  const scorable = descriptionLength(m) >= 40;
  const href = safeUrl(m.url);
  const error = promote.error || rescore.error || dismiss.error;

  const add = () => promote.mutate(m, { onSuccess: (p) => onAdded({ matchId: m.id, postingId: p.id, title: m.title }) });
  const startReject = () => {
    setDismissing(true);
    setOpen(true);
  };
  // Swipe right is the row's main action (Add, Queue or Restore); swipe left starts a reject.
  const swipe = useSwipe({
    enabled: !promote.isPending,
    onRight: m.status === "new" ? add : m.status === "held" ? () => releaseNow.mutate(m.id) : m.status === "dismissed" ? () => restore.mutate(m.id) : undefined,
    onLeft: m.status === "new" ? startReject : undefined,
  });
  const reach = Math.min(1, Math.abs(swipe.dx) / SWIPE_THRESHOLD);
  const swipeColor = swipe.dx > 0 ? "var(--color-sage-400)" : "var(--color-terracotta-400)";

  return (
    <Fragment>
      <tr
        ref={rowRef}
        className={`cursor-pointer border-b border-stone-700/60 *:touch-pan-y transition-colors duration-150 hover:bg-navy-800/50 ${open ? "bg-navy-800/40" : ""} ${
          m.status === "dismissed" ? "opacity-60" : ""
        }`}
        // Cells carry touch-pan-y (touch-action skips table rows) so the page scrolls but sideways drags reach us.
        style={{
          transform: swipe.dx ? `translateX(${swipe.dx}px)` : undefined,
          transition: swipe.dragging ? "none" : "transform 180ms ease-out",
          backgroundColor: swipe.dx ? `color-mix(in srgb, ${swipeColor} ${Math.round(reach * 28)}%, transparent)` : undefined,
        }}
        {...swipe.handlers}
        onClick={() => {
          if (!swipe.consumeSwipe()) setOpen((v) => !v);
        }}
      >
        <td className="py-3 pl-4 pr-3 align-top">
          {m.fit_score == null && m.triage_score != null ? (
            <span title="Quick pre-screen, not a full score" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-dashed border-stone-700 font-mono text-sm text-stone-500">
              ~{m.triage_score}
            </span>
          ) : (
            <FitBadge score={m.fit_score} />
          )}
        </td>
        <td className="max-w-md px-3 py-3 align-top">
          <button
            type="button"
            className="cursor-pointer text-left font-medium text-stone-100 hover:underline"
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
          >
            {m.title}
          </button>
          <p className="text-xs text-stone-400 sm:hidden">{m.company_name}</p>
          {m.fit_summary ? (
            <p className={`mt-1 text-xs text-stone-400 ${open ? "" : "line-clamp-1"}`}>{m.fit_summary}</p>
          ) : (
            <p className="mt-1 text-xs text-stone-500">{scorable ? "Scores on the next run." : "No description came through. Open the row to score it."}</p>
          )}
        </td>
        <td className="hidden px-3 py-3 align-top text-stone-300 sm:table-cell">
          {m.company_name}
          {m.via && <span className="block text-xs text-stone-500">via {m.via}</span>}
        </td>
        <td className="hidden max-w-48 truncate px-3 py-3 align-top text-stone-400 md:table-cell" title={m.location ?? undefined}>{m.location ?? "–"}</td>
        <td className="hidden whitespace-nowrap px-3 py-3 align-top font-mono text-xs text-stone-400 lg:table-cell">{comp ?? "–"}</td>
        <td className="whitespace-nowrap px-3 py-3 align-top text-xs">
          <span className="text-stone-400">{age}d</span>
          {m.status !== "promoted" && clearsIn <= 5 && (
            <span className="block text-terracotta-300">{clearsIn <= 0 ? "clears next run" : `clears in ${clearsIn}d`}</span>
          )}
        </td>
        <td className="px-3 py-3 pr-4 text-right align-top" onClick={(e) => e.stopPropagation()}>
          {m.status === "held" ? (
            <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
              <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => releaseNow.mutate(m.id)} disabled={releaseNow.isPending} title="Move to the review queue now">
                Queue
              </Button>
            </div>
          ) : m.status === "new" ? (
            <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:justify-end">
              <Button
                className={`w-16 px-2 py-1 text-xs ${swipe.dx > 0 ? "ring-2 ring-sage-300" : ""} ${swipe.dx >= SWIPE_THRESHOLD ? "scale-110" : ""}`}
                onClick={add}
                disabled={promote.isPending}
                title="Add to pipeline"
              >
                {promote.isPending ? "…" : "Add"}
              </Button>
              <Button
                variant="reject"
                className={`w-16 px-2 py-1 text-xs ${swipe.dx < 0 ? "ring-2 ring-terracotta-300" : ""} ${swipe.dx <= -SWIPE_THRESHOLD ? "scale-110" : ""}`}
                title="Reject and say why"
                aria-expanded={dismissing}
                onClick={startReject}
              >
                Reject
              </Button>
            </div>
          ) : (
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => restore.mutate(m.id)}>Restore</Button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="border-b border-stone-700/60 bg-navy-950/40">
          <td colSpan={7} className="px-4 pb-5 pt-3">
            <div className="animate-fade space-y-4">
              {dismissing && m.status === "new" && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-stone-400">Why reject? It tunes future scores.</span>
                  {DISMISS_REASONS.map((r) => (
                    <Button key={r} variant="secondary" className="px-2 py-1 text-xs" onClick={() => dismiss.mutate({ id: m.id, reason: r })}>
                      {r}
                    </Button>
                  ))}
                  {skillNote == null ? (
                    <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => setSkillNote("")}>
                      {MISSING_SKILL}
                    </Button>
                  ) : (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const note = skillNote.trim().slice(0, 60);
                        dismiss.mutate({ id: m.id, reason: note ? `${MISSING_SKILL}: ${note}` : MISSING_SKILL });
                      }}
                    >
                      <input
                        autoFocus
                        className="field w-40 py-1 text-xs"
                        placeholder="Which skill? e.g. MTSS"
                        aria-label="Missing skill (optional)"
                        maxLength={60}
                        value={skillNote}
                        onChange={(e) => setSkillNote(e.target.value)}
                      />
                      <Button type="submit" variant="secondary" className="px-2 py-1 text-xs" disabled={dismiss.isPending}>
                        Reject
                      </Button>
                    </form>
                  )}
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    onClick={() => {
                      setDismissing(false);
                      setSkillNote(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              )}
              {m.status === "dismissed" && m.dismiss_reason && <p className="text-xs text-stone-400">Dismissed: {m.dismiss_reason}</p>}
              {fit ? (
                <FitDetail fit={fit} />
              ) : (
                <p className="text-sm text-stone-400">
                  {scorable
                    ? "Not scored yet. The next run scores it, or score it now."
                    : "No description came through for this one. Open the posting, then paste its description into Paste a posting below to score it."}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                <span>Source: {m.via ?? m.source.replace("_", " ")}</span>
                <span>Found {new Date(m.found_at).toLocaleDateString()}</span>
                {m.posted_at && <span>Posted {new Date(m.posted_at).toLocaleDateString()}</span>}
                {profile && scorable && (
                  <Button
                    variant={m.fit_score == null ? "secondary" : "ghost"}
                    className="px-3 py-1 text-xs"
                    disabled={rescore.isPending}
                    title={m.fit_score == null ? undefined : "Score again with your current preferences"}
                    onClick={() => rescore.mutate({ profile: profileForApi(profile), match: m })}
                  >
                    {rescore.isPending ? "Scoring…" : m.fit_score == null ? "Score now" : "Rescore"}
                  </Button>
                )}
                {href && (
                  <a href={href} target="_blank" rel="noreferrer" className="ml-auto text-stone-400 hover:text-stone-200">
                    Open posting ↗
                  </a>
                )}
              </div>
              {error && <p className="text-xs text-terracotta-300">{(error as Error).message}</p>}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function PasteCard({ disabled }: { disabled: boolean }) {
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "scoring" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setStatus("scoring");
    setError("");
    try {
      await addPastedPosting(profileForApi(profile), { url, text });
      setUrl("");
      setText("");
      setStatus("idle");
      qc.invalidateQueries({ queryKey: ["job_matches"] });
    } catch (err) {
      setError((err as Error).message);
      setStatus("error");
    }
  }

  return (
    <Card className="h-fit">
      <form onSubmit={submit} className="space-y-3">
        <p className="font-medium text-stone-100">Paste a posting</p>
        <p className="text-xs text-stone-500">From a LinkedIn alert, a recruiter email, anywhere. Copy the whole job description.</p>
        <div>
          <Label htmlFor="purl">Link (optional)</Label>
          <input id="purl" className="field text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </div>
        <div>
          <Label htmlFor="ptext">Job description</Label>
          <textarea id="ptext" className="field text-sm" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit" className="w-full" disabled={disabled || status === "scoring" || text.trim().length < 40}>
          {status === "scoring" ? "Scoring…" : "Score and add"}
        </Button>
        {status === "error" && <p className="text-xs text-terracotta-300">{error}</p>}
      </form>
    </Card>
  );
}

function EmailIntake() {
  const { data = [] } = useQuery({
    queryKey: ["inbound_emails"],
    queryFn: async () => {
      const { data, error } = await supabase.from("inbound_emails").select("*").order("received_at", { ascending: false }).limit(5);
      if (error) return [];
      return data as { id: string; received_at: string; subject: string | null; parsed_count: number; error: string | null }[];
    },
  });
  if (!data.length) return null;
  return (
    <Card>
      <p className="eyebrow">Email alerts received</p>
      <ul className="mt-3 space-y-3 text-xs">
        {data.map((e) => (
          <li key={e.id}>
            <p className="text-stone-300">{e.subject ?? "(no subject)"}</p>
            <p className="text-stone-500">
              {new Date(e.received_at).toLocaleString()} · {e.parsed_count} new
            </p>
            {e.error && <p className="mt-1 whitespace-pre-line break-words text-stone-400">{e.error.slice(0, 400)}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
