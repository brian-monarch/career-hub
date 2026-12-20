import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ARCHETYPES } from "@shared/coach-constants";
import { LIMITS } from "@shared/apply-limits";
import type { StoryBuild, StoryBuildRequest } from "@shared/story";
import { Button } from "@/platform/ui/Button";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import { useDeleteStory, useSaveStory, useStories } from "@/platform/data/queries";
import { callApi } from "@/platform/data/api";
import type { SearchProfileRow, Story, StoryInput } from "@/platform/data/types";
import { useProfile } from "@/modules/search/data";
import { useSaveVoice } from "@/modules/apply/voice";
import { storyContext } from "@/modules/coach/storyContext";

type TextKey = "headline" | "situation" | "tradeoffs" | "my_decision" | "action" | "result" | "metrics" | "reflection";

/** The executive arc: headline and stakes, trade-offs, my decision and leverage, outcome, reflection. */
const FIELDS: { key: TextKey; label: string; hint: string; rows: number }[] = [
  { key: "headline", label: "Headline", hint: "One sentence you open with: the business problem, its scale, why it mattered, and the result.", rows: 2 },
  { key: "situation", label: "Stakes and context", hint: "Two sentences at most. Scale, stakes, what was broken.", rows: 2 },
  { key: "tradeoffs", label: "Ambiguity and trade-offs", hint: "What was unclear, whose incentives competed, the option you rejected and why.", rows: 3 },
  { key: "my_decision", label: "The decision I made", hint: "The call that was yours, in I form, and what you gave up.", rows: 3 },
  { key: "action", label: "How I aligned the org", hint: "How you brought peers and executives along and led through your team. I for you, the team for them.", rows: 4 },
  { key: "result", label: "Outcome", hint: "The business result with the before and after.", rows: 3 },
  { key: "metrics", label: "Metrics", hint: "Every number you can defend out loud: $, %, time, people.", rows: 2 },
  { key: "reflection", label: "Reflection", hint: "What you'd do differently, or what it changed in how you operate.", rows: 2 },
];

type Draft = StoryInput & { id?: string };

const blank: Draft = {
  title: "",
  pillar: "",
  situation: "",
  task: "",
  action: "",
  result: "",
  metrics: "",
  my_decision: "",
  headline: "",
  tradeoffs: "",
  reflection: "",
  archetypes: [],
  script: "",
  probes: null,
  level_read: null,
  tags: [],
};

export function StoriesPage() {
  const { data: stories = [], isLoading, error } = useStories();
  const { data: profile } = useProfile();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [building, setBuilding] = useState<{ from?: Story } | null>(null);

  const close = () => {
    setEditing(null);
    setBuilding(null);
  };

  return (
    <>
      <PageHeader eyebrow="Prepare" title="Story bank">
        {!editing && !building && (
          <>
            <Button variant="secondary" onClick={() => setBuilding({})}>
              Build from notes
            </Button>
            <Button onClick={() => setEditing({ ...blank })}>New story</Button>
          </>
        )}
      </PageHeader>

      {building ? (
        <StoryBuilder
          profile={profile}
          from={building.from}
          onCancel={close}
          onUse={(draft) => {
            setBuilding(null);
            setEditing(draft);
          }}
        />
      ) : editing ? (
        <StoryForm
          initial={editing}
          onDone={close}
          onImprove={editing.id ? () => setBuilding({ from: stories.find((s) => s.id === editing.id) }) : undefined}
        />
      ) : isLoading ? null : error ? (
        <Empty title="Couldn't load stories">{(error as Error).message}</Empty>
      ) : (
        <div className="space-y-6">
          <CoachingNotesCard profile={profile} />
          <Coverage stories={stories} onOpen={(s) => setEditing(toDraft(s))} />
          {stories.length === 0 ? (
            <Empty title="No stories yet">
              Aim for 8 to 10 deep stories that cover the archetypes above. Paste a raw brain dump into Build from notes and the coach will level it,
              ask what's missing and draft it.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {stories.map((s) => (
                <StoryCard key={s.id} story={s} onEdit={() => setEditing(toDraft(s))} />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function toDraft(s: Story): Draft {
  return { ...blank, ...s, archetypes: s.archetypes ?? [] };
}

const archetypeLabel = (k: string) => ARCHETYPES.find((a) => a.key === k)?.label ?? k;

/** Which of the 8 archetypes the bank covers, so gaps are visible before an interview finds them. */
function Coverage({ stories, onOpen }: { stories: Story[]; onOpen: (s: Story) => void }) {
  const rows = ARCHETYPES.map((a) => ({ a, tagged: stories.filter((s) => (s.archetypes ?? []).includes(a.key)) }));
  const covered = rows.filter((r) => r.tagged.length > 0).length;
  return (
    <Card>
      <div className="flex items-baseline justify-between">
        <p className="eyebrow">Coverage</p>
        <p className="font-mono text-xs text-stone-400">
          {covered} of {ARCHETYPES.length} archetypes · {stories.length} stories (aim for 8 to 10)
        </p>
      </div>
      <div className="mt-3 divide-y divide-stone-700/60">
        {rows.map(({ a, tagged }) => (
          <div key={a.key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5 text-sm">
            <div className="w-56 shrink-0">
              <p className="text-stone-200">{a.label}</p>
              <p className="text-xs text-stone-500">{a.signal}</p>
            </div>
            <div className="flex flex-1 flex-wrap gap-1.5">
              {tagged.map((s) => (
                <button
                  key={s.id}
                  onClick={() => onOpen(s)}
                  className="cursor-pointer rounded border border-stone-700 px-2 py-0.5 text-xs text-stone-300 hover:border-stone-500"
                >
                  {s.title}
                </button>
              ))}
            </div>
            <span className={`w-16 text-right text-xs ${tagged.length >= 2 ? "text-sage-300" : tagged.length === 1 ? "text-brass-300" : "text-terracotta-300"}`}>
              {tagged.length >= 2 ? "Covered" : tagged.length === 1 ? "No backup" : "Gap"}
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function StoryCard({ story, onEdit }: { story: Story; onEdit: () => void }) {
  const lead = story.headline || story.my_decision;
  return (
    <button onClick={onEdit} className="card cursor-pointer p-5 text-left transition-shadow duration-150 hover:shadow-deep">
      <div className="flex flex-wrap gap-1.5">
        {(story.archetypes ?? []).map((k) => (
          <span key={k} className="eyebrow">
            {archetypeLabel(k)}
          </span>
        ))}
        {!story.archetypes?.length && story.pillar && <span className="eyebrow">{story.pillar}</span>}
      </div>
      <p className="mt-1 font-medium text-stone-100">{story.title}</p>
      {lead && <p className="mt-2 line-clamp-3 text-sm text-stone-400">{lead}</p>}
      {story.metrics && <p className="mt-3 line-clamp-2 font-mono text-xs text-sage-300">{story.metrics}</p>}
      <p className="mt-3 text-xs text-stone-500">
        {story.level_read ? `Reads as ${story.level_read}` : "Not leveled yet"}
        {story.script ? " · 2-minute script" : ""}
      </p>
    </button>
  );
}

function StoryForm({ initial, onDone, onImprove }: { initial: Draft; onDone: () => void; onImprove?: () => void }) {
  const [form, setForm] = useState(initial);
  const save = useSaveStory();
  const del = useDeleteStory();
  const set = (k: keyof StoryInput, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (k: string) =>
    setForm((f) => ({ ...f, archetypes: f.archetypes.includes(k) ? f.archetypes.filter((x) => x !== k) : [...f.archetypes, k] }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const orNull = (v: string | null | undefined) => (v?.trim() ? v : null);
    await save.mutateAsync({
      id: form.id,
      title: form.title,
      pillar: orNull(form.pillar),
      situation: orNull(form.situation),
      task: orNull(form.task),
      action: orNull(form.action),
      result: orNull(form.result),
      metrics: orNull(form.metrics),
      my_decision: orNull(form.my_decision),
      headline: orNull(form.headline),
      tradeoffs: orNull(form.tradeoffs),
      reflection: orNull(form.reflection),
      archetypes: form.archetypes,
      script: orNull(form.script),
      probes: form.probes?.length ? form.probes : null,
      level_read: form.level_read,
      tags: form.tags,
    });
    onDone();
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-5">
        <div>
          <Label htmlFor="title">Title</Label>
          <input id="title" className="field" required value={form.title} onChange={(e) => set("title", e.target.value)} />
        </div>

        <div>
          <Label>Archetypes it can answer (strongest first)</Label>
          <div className="flex flex-wrap gap-1.5">
            {ARCHETYPES.map((a) => {
              const on = form.archetypes.includes(a.key);
              return (
                <button
                  type="button"
                  key={a.key}
                  title={a.signal}
                  onClick={() => toggle(a.key)}
                  className={`cursor-pointer rounded border px-2 py-1 text-xs ${on ? "border-sage-500 bg-sage-900/30 text-sage-200" : "border-stone-700 text-stone-400 hover:border-stone-500"}`}
                >
                  {on && `${form.archetypes.indexOf(a.key) + 1}. `}
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>

        {FIELDS.map((f) => (
          <div key={f.key}>
            <Label htmlFor={f.key}>{f.label}</Label>
            <textarea
              id={f.key}
              className="field text-sm leading-relaxed"
              rows={f.rows}
              placeholder={f.hint}
              value={form[f.key] ?? ""}
              onChange={(e) => set(f.key, e.target.value)}
            />
          </div>
        ))}

        {form.task?.trim() && (
          <div>
            <Label htmlFor="task">Task (from the old format; fold it into the fields above)</Label>
            <textarea id="task" className="field text-sm" rows={2} value={form.task} onChange={(e) => set("task", e.target.value)} />
          </div>
        )}

        <div>
          <Label htmlFor="script">2-minute spoken script</Label>
          <textarea
            id="script"
            className="field text-sm leading-relaxed"
            rows={8}
            placeholder="Headline first, natural cadence, ends by inviting a follow-up. Build from notes or Improve with the coach drafts one."
            value={form.script ?? ""}
            onChange={(e) => set("script", e.target.value)}
          />
          {form.script?.trim() && (
            <p className="mt-1 text-right font-mono text-xs text-stone-500">
              {form.script.trim().split(/\s+/).length} words · about {Math.round((form.script.trim().split(/\s+/).length / 140) * 10) / 10} min spoken
            </p>
          )}
        </div>

        {(form.probes?.length ?? 0) > 0 && <Probes probes={form.probes!} />}

        {save.error && <p className="text-sm text-terracotta-300">{(save.error as Error).message}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save story"}
          </Button>
          {onImprove && (
            <Button type="button" variant="secondary" onClick={onImprove}>
              Improve with the coach
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          {form.id && (
            <Button
              type="button"
              variant="danger"
              className="ml-auto"
              onClick={async () => {
                if (!confirmDelete(form.title)) return;
                await del.mutateAsync(form.id!);
                onDone();
              }}
            >
              Delete
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function Probes({ probes }: { probes: { probe: string; defense: string[] }[] }) {
  return (
    <div>
      <Label>Likely follow-ups</Label>
      <ul className="space-y-3">
        {probes.map((p, i) => (
          <li key={i} className="text-sm">
            <p className="text-stone-100">{p.probe}</p>
            <ul className="mt-1 list-disc pl-5 text-stone-400 marker:text-sage-400">
              {p.defense.map((d, j) => (
                <li key={j}>{d}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

type BuildResponse = { result: StoryBuild; model: string };

/** Build & level-calibrate: brain dump in, level read + surgical questions + executive arc out. */
function StoryBuilder({
  profile,
  from,
  onCancel,
  onUse,
}: {
  profile: SearchProfileRow | null | undefined;
  from?: Story;
  onCancel: () => void;
  onUse: (d: Draft) => void;
}) {
  const [notes, setNotes] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<StoryBuild | null>(null);
  const run = useMutation({
    mutationFn: (body: StoryBuildRequest) => callApi<BuildResponse>("/api/story", body),
    onSuccess: (r) => setResult(r.result),
  });

  function go() {
    const answered = (result?.questions ?? []).map((q) => ({ question: q, answer: answers[q] ?? "" })).filter((a) => a.answer.trim());
    run.mutate({
      notes,
      story: from ? storyContext(from) : null,
      answers: answered.length ? answered : undefined,
      coachNotes: profile?.coach_notes ?? null,
      positioning: profile?.positioning ?? null,
      voiceGuide: profile?.voice_guide ?? null,
    });
  }

  function use() {
    if (!result) return;
    const s = result.story;
    onUse({
      ...(from ? toDraft(from) : blank),
      title: from?.title || s.title,
      headline: s.headline,
      situation: s.situation,
      tradeoffs: s.tradeoffs,
      my_decision: s.my_decision,
      action: s.action,
      result: s.result,
      metrics: s.metrics,
      reflection: s.reflection,
      archetypes: s.archetypes,
      script: result.script,
      probes: result.probes,
      level_read: result.level_read,
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Card className="h-fit space-y-4">
        <div>
          <p className="font-medium text-stone-100">{from ? `Improve: ${from.title}` : "Build a story from notes"}</p>
          <p className="mt-1 text-xs text-stone-500">
            Paste a raw brain dump: what happened, who was involved, what you decided, numbers you remember. The coach says what level it reads at,
            where you're underselling it, asks up to 3 questions, then drafts the arc, a 2-minute script and the follow-ups to expect.
          </p>
        </div>
        <div>
          <Label htmlFor="notes">{from ? "Anything to add (optional)" : "Your notes"}</Label>
          <textarea
            id="notes"
            className="field text-sm leading-relaxed"
            rows={from ? 5 : 12}
            maxLength={LIMITS.storyNotes}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        {(result?.questions.length ?? 0) > 0 && (
          <div className="space-y-3">
            <p className="eyebrow text-brass-300">Answer what you can, then redraft</p>
            {result!.questions.map((q) => (
              <div key={q}>
                <Label>{q}</Label>
                <textarea className="field text-sm" rows={2} value={answers[q] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [q]: e.target.value }))} />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={go} disabled={run.isPending || (!notes.trim() && !from)}>
            {run.isPending ? "Working…" : result ? "Redraft" : "Level and draft"}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
        {run.error && <p className="text-sm text-terracotta-300">{(run.error as Error).message}</p>}
      </Card>

      <div className="space-y-4">
        {run.isPending && <Card className="animate-pulse text-sm text-stone-400">Leveling your story and drafting it…</Card>}
        {result && !run.isPending && (
          <>
            <Card>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded border px-2 py-0.5 ${result.level_read === "Director+" ? "border-sage-600 text-sage-300" : "border-terracotta-600 text-terracotta-300"}`}
                >
                  Your notes read as {result.level_read}
                </span>
                {result.competencies.map((c) => (
                  <span key={c} className="rounded border border-stone-700 px-2 py-0.5 text-stone-400">
                    {c}
                  </span>
                ))}
              </div>
              {result.undersold.length > 0 && (
                <>
                  <p className="eyebrow mt-4">Where you're underselling it</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-300 marker:text-terracotta-400">
                    {result.undersold.map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                </>
              )}
              {result.cautions.length > 0 && (
                <>
                  <p className="eyebrow mt-4 text-brass-300">Be ready to defend</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-300 marker:text-brass-300">
                    {result.cautions.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </>
              )}
            </Card>

            <Card>
              <p className="eyebrow">{result.story.title}</p>
              <dl className="mt-3 space-y-3 text-sm">
                {FIELDS.map((f) => (
                  <div key={f.key}>
                    <dt className="text-xs text-stone-500">{f.label}</dt>
                    <dd className="mt-0.5 text-stone-200">{result.story[f.key]}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-xs text-stone-500">Archetypes</dt>
                  <dd className="mt-0.5 text-stone-200">{result.story.archetypes.map(archetypeLabel).join(", ")}</dd>
                </div>
              </dl>
            </Card>

            <Card>
              <p className="eyebrow">2-minute script</p>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-200">{result.script}</p>
            </Card>

            <Card>
              <Probes probes={result.probes} />
            </Card>

            <Button onClick={use}>Use this draft (review, then save)</Button>
          </>
        )}
      </div>
    </div>
  );
}

const NOTES_PLACEHOLDER = `Your story bank map: which story is primary and backup for each archetype, and the gaps.
Your known delivery habits the coach should hunt for (e.g. says "we" for your own calls, stops before the number).
Spoken-only lines and limits (things you'll say out loud but never write, names never to say).`;

/** His private coaching notes: story bank map, habits, spoken limits. Never in the repo, which is public. */
function CoachingNotesCard({ profile }: { profile: SearchProfileRow | null | undefined }) {
  const save = useSaveVoice();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => setText(profile?.coach_notes ?? ""), [profile?.coach_notes]);
  const words = (profile?.coach_notes ?? "").split(/\s+/).filter(Boolean).length;

  return (
    <Card>
      <div className="flex items-center justify-between">
        <p className="font-medium text-stone-100">Coaching notes</p>
        {!editing && (
          <button className="cursor-pointer text-xs text-stone-400 hover:text-stone-200" onClick={() => setEditing(true)}>
            {words ? "Edit" : "Set up"}
          </button>
        )}
      </div>
      {!editing ? (
        <p className="mt-2 text-xs text-stone-500">
          {words
            ? `${words} words. The mock interview and story builder read these, with your positioning and voice guide, on every run.`
            : "Not set. Add your story bank map, the habits the coach should catch and anything you never say, so feedback is about you, not a generic candidate."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <textarea
            className="field font-mono text-xs"
            rows={14}
            maxLength={LIMITS.coachNotes}
            placeholder={NOTES_PLACEHOLDER}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-right text-xs text-stone-500">
            {text.length.toLocaleString()} / {LIMITS.coachNotes.toLocaleString()}
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={save.isPending}
              onClick={() => save.mutate({ coach_notes: text.trim() || null }, { onSuccess: () => setEditing(false) })}
            >
              {save.isPending ? "Saving…" : "Save coaching notes"}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          {save.error && <p className="text-xs text-terracotta-300">{(save.error as Error).message}</p>}
        </div>
      )}
    </Card>
  );
}

function confirmDelete(title: string) {
  return window.confirm(`Delete "${title}"? Practice takes keep their transcripts.`);
}
