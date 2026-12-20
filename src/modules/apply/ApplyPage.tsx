import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Fit } from "@shared/jobs";
import { LIMITS } from "@shared/apply-limits";
import type { CoverLetter, TailoredResume, TailorResponse } from "@shared/apply";
import { Button } from "@/platform/ui/Button";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import { supabase } from "@/platform/data/supabase";
import { callApi } from "@/platform/data/api";
import type { Posting, SearchProfileRow } from "@/platform/data/types";
import { usePostings, useProfile } from "@/modules/search/data";
import { currentBase, useDocs, type Doc } from "@/modules/library/data";
import { exportDoc, type ExportFormat } from "@/modules/library/export";
import { VoiceCard } from "./VoiceCard";
import { PositioningCard } from "./PositioningCard";
import { ReviewCard, ReviewResult, reviewContext, runReview } from "./Review";
import type { Review } from "@shared/review";
import { addRule, useSaveVoice } from "./voice";

type Kind = "resume" | "cover_letter";
type GenerateArgs = { kind: Kind; parent?: Doc; feedback?: string };

/** Feedback starters. They only fill the box; he still says what's wrong in his own words. */
const QUICK_FEEDBACK = [
  { label: "Doesn't sound like me", text: "Doesn't sound like me: " },
  { label: "Too polished", text: "Too polished or salesy: " },
  { label: "Wrong emphasis", text: "Wrong emphasis for this role: " },
  { label: "Too long", text: "Too long. Cut " },
  { label: "Claims too much", text: "Claims more than I did: " },
];

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ApplyPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: postings = [] } = usePostings();
  const { data: docs = [] } = useDocs();
  const { data: profile } = useProfile();

  const active = postings.filter((p) => !["rejected", "withdrawn", "closed"].includes(p.stage));
  const postingId = params.get("posting") ?? "";
  const posting = postings.find((p) => p.id === postingId);

  const base = currentBase(docs);
  const [baseText, setBaseText] = useState("");
  const [editingBase, setEditingBase] = useState(false);
  const [instructions, setInstructions] = useState("");
  useEffect(() => setBaseText(base?.content ?? ""), [base?.id]);

  const saveBase = useMutation({
    mutationFn: async () => {
      // The new text becomes the version tailoring uses; older versions stay in the Library.
      const off = await supabase.from("documents").update({ is_current: false }).eq("kind", "base_resume").eq("is_current", true);
      if (off.error) throw new Error(off.error.message);
      const { error } = await supabase
        .from("documents")
        .insert({ kind: "base_resume", title: "Base resume", label: `Edited ${new Date().toLocaleDateString()}`, source: "edited", content: baseText, is_current: true });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setEditingBase(false);
      qc.invalidateQueries({ queryKey: ["documents"] });
    },
  });

  const generate = useMutation({
    mutationFn: async ({ kind, parent, feedback }: GenerateArgs) => {
      if (!posting || !base) throw new Error("Pick a role and save your base resume first.");
      if (parent && !parent.content) throw new Error("That version has no text to revise.");
      const fit = posting.fit_detail as Fit | null;
      const res = await callApi<TailorResponse>("/api/tailor", {
        kind,
        baseResume: base.content ?? "",
        headline: profile?.headline ?? null,
        instructions: instructions || null,
        voice: profile?.voice_guide || profile?.voice_samples ? { guide: profile.voice_guide ?? null, samples: profile.voice_samples ?? null } : null,
        positioning: profile?.positioning ?? null,
        revise: parent ? { previous: parent.content, feedback } : null,
        posting: {
          company: posting.companies?.name ?? "",
          title: posting.title,
          description: posting.description,
          fitNotes: fit ? [fit.headline, ...fit.why_you, ...fit.gaps].join("\n") : posting.fit_rationale,
        },
      });
      const content = res.kind === "resume" ? res.result.resume : res.result.letter;
      const { error } = await supabase.from("documents").insert({
        posting_id: posting.id,
        kind,
        title: `${kind === "resume" ? "Resume" : "Cover letter"} · ${posting.companies?.name ?? ""} · ${posting.title}`,
        content,
        company_name: posting.companies?.name ?? null,
        role_title: posting.title,
        detail: res.result,
        model: res.model,
        parent_id: parent?.id ?? null,
        feedback: parent ? feedback : null,
        label: parent ? "Revised from feedback" : null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });

  const pasteVersion = useMutation({
    mutationFn: async ({ kind, text }: { kind: Kind; text: string }) => {
      if (!posting) throw new Error("Pick a role first.");
      const { error } = await supabase.from("documents").insert({
        posting_id: posting.id,
        kind,
        title: `${kind === "resume" ? "Resume" : "Cover letter"} · ${posting.companies?.name ?? ""} · ${posting.title}`,
        content: text,
        company_name: posting.companies?.name ?? null,
        role_title: posting.title,
        source: "edited",
        label: "Pasted version",
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });

  const forPosting = docs.filter((d) => d.posting_id === postingId && d.content);
  // v1, v2… per kind, oldest first, so a revision reads as "v3, revised from v2".
  const versionOf = new Map<string, number>();
  for (const kind of ["resume", "cover_letter"] as const) {
    forPosting
      .filter((d) => d.kind === kind)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .forEach((d, i) => versionOf.set(d.id, i + 1));
  }
  const pending = generate.isPending ? generate.variables : undefined;
  const filesForPosting = docs.filter((d) => d.posting_id === postingId && d.storage_path).length;

  return (
    <>
      <PageHeader eyebrow="Apply" title="Tailor resume and cover letter" />

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <Card>
            <Label htmlFor="role">Role</Label>
            <select id="role" className="field text-sm" value={postingId} onChange={(e) => setParams(e.target.value ? { posting: e.target.value } : {})}>
              <option value="">Choose a role from your pipeline</option>
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.companies?.name} · {p.title}
                </option>
              ))}
            </select>
            {posting && !posting.description && (
              <p className="mt-2 text-xs text-brass-300">No job description saved for this role. Results will be generic; add it via Discover's paste box for a better match.</p>
            )}
            <div className="mt-4">
              <Label htmlFor="instr">Anything to emphasize (optional)</Label>
              <textarea id="instr" className="field text-sm" rows={3} maxLength={LIMITS.instructions} placeholder="e.g. Lead with the platform work; mention I'm local." value={instructions} onChange={(e) => setInstructions(e.target.value)} />
              {instructions.length > LIMITS.instructions * 0.8 && (
                <p className="mt-1 text-right text-xs text-stone-500">{instructions.length.toLocaleString()} / {LIMITS.instructions.toLocaleString()}</p>
              )}
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <Button onClick={() => generate.mutate({ kind: "resume" })} disabled={!posting || !base || generate.isPending}>
                {pending?.kind === "resume" && !pending.parent ? "Tailoring… (about a minute)" : "Tailor my resume"}
              </Button>
              <Button variant="secondary" onClick={() => generate.mutate({ kind: "cover_letter" })} disabled={!posting || !base || generate.isPending}>
                {pending?.kind === "cover_letter" && !pending.parent ? "Writing…" : "Write a cover letter"}
              </Button>
            </div>
            {generate.error && <p className="mt-3 text-sm text-terracotta-300">{(generate.error as Error).message}</p>}
          </Card>

          <PositioningCard profile={profile} />

          <VoiceCard profile={profile} />

          <Card>
            <div className="flex items-center justify-between">
              <p className="font-medium text-stone-100">Base resume</p>
              {base && !editingBase && (
                <button className="cursor-pointer text-xs text-stone-400 hover:text-stone-200" onClick={() => setEditingBase(true)}>Edit</button>
              )}
            </div>
            {!base || editingBase ? (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-stone-500">Paste your current resume as text. Every tailored version starts from this, and nothing is added that isn't in it.</p>
                <textarea className="field font-mono text-xs" rows={12} value={baseText} onChange={(e) => setBaseText(e.target.value)} />
                <Button className="w-full" disabled={baseText.trim().length < 200 || saveBase.isPending} onClick={() => saveBase.mutate()}>Save base resume</Button>
                {saveBase.error && <p className="text-xs text-terracotta-300">{(saveBase.error as Error).message}</p>}
              </div>
            ) : (
              <p className="mt-2 text-xs text-stone-500">
                {base.label ?? `Saved ${new Date(base.created_at).toLocaleDateString()}`} · {(base.content ?? "").split(/\s+/).length} words ·{" "}
                <Link to="/library" className="text-brass-300 hover:underline">All versions</Link>
              </p>
            )}
          </Card>

          <ReviewCard profile={profile} baseResume={base?.content} />
        </div>

        <div className="space-y-4">
          {posting && filesForPosting > 0 && (
            <p className="text-sm text-stone-400">
              {filesForPosting} saved file{filesForPosting > 1 ? "s" : ""} for this role in the{" "}
              <Link to={`/library?posting=${posting.id}`} className="text-brass-300 hover:underline">Library</Link>.
            </p>
          )}
          {!posting ? (
            <Empty title="Pick a role">Choose a role from your pipeline. Tailored resumes and letters are saved under each role.</Empty>
          ) : forPosting.length === 0 ? (
            <Empty title={`Nothing for ${posting.companies?.name ?? "this role"} yet`}>Tailor your resume or write a cover letter. Every version is kept.</Empty>
          ) : (
            forPosting.map((d) => (
              <DocCard
                key={d.id}
                doc={d}
                posting={posting}
                version={versionOf.get(d.id) ?? 1}
                parentVersion={d.parent_id ? versionOf.get(d.parent_id) : undefined}
                voiceGuide={profile?.voice_guide ?? null}
                profile={profile}
                baseText={base?.content ?? null}
                revising={pending?.parent?.id === d.id}
                busy={generate.isPending}
                onRevise={(feedback) => generate.mutate({ kind: d.kind as Kind, parent: d, feedback })}
              />
            ))
          )}
          {posting && <PasteVersion hasFiles={filesForPosting > 0} onSave={(kind, text) => pasteVersion.mutateAsync({ kind, text })} />}
        </div>
      </div>
    </>
  );
}

function DocCard({
  doc,
  posting,
  version,
  parentVersion,
  voiceGuide,
  profile,
  baseText,
  revising,
  busy,
  onRevise,
}: {
  doc: Doc;
  posting: Posting;
  version: number;
  parentVersion?: number;
  voiceGuide: string | null;
  profile: SearchProfileRow | null | undefined;
  baseText: string | null;
  revising: boolean;
  busy: boolean;
  onRevise: (feedback: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(true);
  const [giving, setGiving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const saveVoice = useSaveVoice();
  const [making, setMaking] = useState<ExportFormat | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);
  async function make(format: ExportFormat) {
    setMaking(format);
    setExportErr(null);
    try {
      await exportDoc(doc, format, { baseText, version });
    } catch (e) {
      setExportErr(`Couldn't build the ${format.toUpperCase()}: ${(e as Error).message}`);
    } finally {
      setMaking(null);
    }
  }
  const detail = doc.detail as (TailoredResume & CoverLetter & { review?: Review }) | null;
  const qc = useQueryClient();
  const review = useMutation({
    mutationFn: async () => {
      const res = await runReview({
        kind: doc.kind === "cover_letter" ? "cover_letter" : "resume",
        text: doc.content ?? "",
        ...reviewContext(profile, baseText),
        posting: { company: posting.companies?.name ?? "", title: posting.title, description: posting.description },
      });
      // Kept with the version, so the review is still there next time.
      const { error } = await supabase.from("documents").update({ detail: { ...(detail ?? {}), review: res.result } }).eq("id", doc.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
  const slug = `${posting.companies?.name ?? "role"}-${doc.kind}-v${version}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const rule = detail?.voice_rule?.trim();
  const ruleSaved = Boolean(rule && voiceGuide?.includes(rule));

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <button className="flex-1 cursor-pointer text-left" onClick={() => setOpen((v) => !v)}>
          <p className="eyebrow">
            {doc.kind === "resume" ? "Tailored resume" : "Cover letter"} · v{version}
            {doc.parent_id ? (parentVersion ? `, revised from v${parentVersion}` : ", revised") : doc.source === "edited" ? ", pasted" : ""}
          </p>
          <p className="text-xs text-stone-500">{new Date(doc.created_at).toLocaleString()}</p>
        </button>
        <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => { setOpen(true); setGiving((v) => !v); }}>
          {revising ? "Revising… (about a minute)" : "Give feedback"}
        </Button>
        <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={review.isPending || !doc.content} onClick={() => { setOpen(true); review.mutate(); }}>
          {review.isPending ? "Reviewing…" : detail?.review ? "Review again" : "Review"}
        </Button>
        <Button
          variant="secondary"
          className="px-3 py-1.5 text-xs"
          onClick={async () => {
            await navigator.clipboard.writeText(doc.content ?? "");
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <span className="inline-flex overflow-hidden rounded-md border border-stone-700 text-xs">
          {(["docx", "pdf"] as const).map((f) => (
            <button
              key={f}
              className="cursor-pointer border-l border-stone-700 px-2.5 py-1.5 font-mono uppercase text-stone-200 first:border-l-0 hover:bg-navy-800 disabled:opacity-50"
              disabled={making !== null}
              onClick={() => make(f)}
              title={`Download v${version} as ${f.toUpperCase()}`}
            >
              {making === f ? "…" : `${f} ↓`}
            </button>
          ))}
          <button
            className="cursor-pointer border-l border-stone-700 px-2.5 py-1.5 font-mono text-stone-400 hover:bg-navy-800"
            onClick={() => download(`${slug}.md`, doc.content ?? "")}
            title="Download the text as Markdown"
          >
            MD
          </button>
        </span>
      </div>
      {exportErr && <p className="mt-2 text-xs text-terracotta-300">{exportErr}</p>}
      {review.error && <p className="mt-2 text-xs text-terracotta-300">{(review.error as Error).message}</p>}
      {open && (
        <div className="mt-4 space-y-4">
          {giving && !revising && (
            <div className="rounded-md border border-sage-600/60 p-3">
              <Label htmlFor={`fb-${doc.id}`}>What's wrong, and what should change?</Label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {QUICK_FEEDBACK.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    className="cursor-pointer rounded border border-stone-700 px-2 py-0.5 text-xs text-stone-300 hover:border-stone-500"
                    onClick={() => setFeedback((f) => `${f}${f && !f.endsWith("\n") ? "\n" : ""}${q.text}`)}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <textarea
                id={`fb-${doc.id}`}
                className="field text-sm"
                rows={5}
                maxLength={LIMITS.feedback}
                placeholder={'Quote the lines that bother you and say why. e.g. "My work comes down to one idea" isn\'t how I talk. Lead with the WBR work, not the warehouse.'}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
              />
              <div className="mt-2 flex items-center gap-2">
                <Button
                  disabled={feedback.trim().length < 5 || busy}
                  onClick={() => {
                    onRevise(feedback.trim());
                    setGiving(false);
                    setFeedback("");
                  }}
                >
                  Revise as v{version + 1}
                </Button>
                <Button variant="ghost" onClick={() => setGiving(false)}>Cancel</Button>
                <p className="text-xs text-stone-500">This version is kept. The revision is saved as a new one.</p>
              </div>
            </div>
          )}
          {doc.feedback && (
            <div className="border-l-2 border-stone-600 pl-3 text-sm">
              <p className="eyebrow">Your feedback on v{parentVersion ?? version - 1}</p>
              <p className="mt-1 whitespace-pre-wrap text-stone-400">{doc.feedback}</p>
            </div>
          )}
          {detail?.feedback_applied?.length ? (
            <div>
              <p className="eyebrow">What changed for your feedback</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-stone-300 marker:text-sage-400">
                {detail.feedback_applied.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          ) : null}
          {rule ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-sage-600/60 p-3 text-sm">
              <p className="flex-1 text-stone-300">
                <span className="text-sage-300">Rule for every future draft:</span> {rule}
              </p>
              <Button
                variant="secondary"
                className="px-3 py-1.5 text-xs"
                disabled={ruleSaved || saveVoice.isPending}
                onClick={() => saveVoice.mutate({ voice_guide: addRule(voiceGuide, rule) })}
              >
                {ruleSaved ? "Saved to your voice" : saveVoice.isPending ? "Saving…" : "Save to my voice"}
              </Button>
              {saveVoice.error && <p className="w-full text-xs text-terracotta-300">{(saveVoice.error as Error).message}</p>}
            </div>
          ) : null}
          {detail?.review && (
            <details className="rounded-md border border-stone-700 p-3" open>
              <summary className="cursor-pointer text-sm font-medium text-stone-200">Hiring manager review</summary>
              <div className="mt-3">
                <ReviewResult review={detail.review} />
              </div>
            </details>
          )}
          {detail?.angle && <p className="text-sm text-stone-400">{detail.angle}</p>}
          {detail?.referral_note ? <ReferralNote text={detail.referral_note} /> : null}
          {detail?.changes?.length ? (
            <div>
              <p className="eyebrow">What changed</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-stone-300 marker:text-sage-400">
                {detail.changes.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          ) : null}
          {detail?.voice_stretch?.length ? (
            <div>
              <p className="eyebrow">Where I pushed past how you usually write</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-stone-400 marker:text-brass-300">
                {detail.voice_stretch.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
              <p className="mt-1 text-xs text-stone-500">Keep what feels like you on a good day. Give feedback on the rest.</p>
            </div>
          ) : null}
          {detail?.keywords_missing?.length ? (
            <p className="text-sm text-stone-400">
              <span className="text-brass-300">Not in your resume:</span> {detail.keywords_missing.join(", ")}. Add only what you've really done.
            </p>
          ) : null}
          {detail?.questions?.length ? (
            <div className="rounded-md border border-brass-300/40 p-3">
              <p className="eyebrow text-brass-300">Make it stronger</p>
              <ul className="mt-1.5 space-y-1 text-sm text-stone-300">
                {detail.questions.map((q, i) => <li key={i}>{q}</li>)}
              </ul>
            </div>
          ) : null}
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border border-stone-700 bg-navy-950 p-4 font-sans text-sm leading-relaxed text-stone-200">
            {doc.content ?? ""}
          </pre>
        </div>
      )}
    </Card>
  );
}

/** A resume or letter made outside the app (e.g. the .docx in the Library), pasted as text so it can be revised here. */
function PasteVersion({ hasFiles, onSave }: { hasFiles: boolean; onSave: (kind: Kind, text: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("resume");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open)
    return (
      <button className="cursor-pointer text-sm text-stone-400 hover:text-stone-200" onClick={() => setOpen(true)}>
        + Paste a version you made elsewhere{hasFiles ? " (e.g. a file in the Library)" : ""}, so you can give feedback on it
      </button>
    );
  return (
    <Card>
      <p className="font-medium text-stone-100">Paste a version</p>
      <p className="mt-1 text-xs text-stone-500">Paste the text of a resume or letter you made outside the app. It's saved as a new version for this role, then you can give feedback on it.</p>
      <div className="mt-3 flex gap-2">
        {(["resume", "cover_letter"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={`cursor-pointer rounded border px-2.5 py-1 text-xs ${kind === k ? "border-sage-500 text-sage-300" : "border-stone-700 text-stone-400"}`}
            onClick={() => setKind(k)}
          >
            {k === "resume" ? "Resume" : "Cover letter"}
          </button>
        ))}
      </div>
      <textarea className="field mt-3 font-mono text-xs" rows={10} maxLength={LIMITS.baseResume} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex gap-2">
        <Button
          disabled={text.trim().length < 50 || saving}
          onClick={async () => {
            setSaving(true);
            setError(null);
            try {
              await onSave(kind, text.trim());
              setText("");
              setOpen(false);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Saving…" : "Save version"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {error && <p className="mt-2 text-xs text-terracotta-300">{error}</p>}
    </Card>
  );
}

/** Three bullets a contact can forward to the hiring manager. */
function ReferralNote({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-md border border-sage-600/60 p-3">
      <div className="flex items-center justify-between">
        <p className="eyebrow">Referral note, for a contact to forward</p>
        <button
          className="cursor-pointer text-xs text-stone-400 hover:text-stone-200"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-1.5 whitespace-pre-wrap text-sm text-stone-300">{text}</p>
    </div>
  );
}
