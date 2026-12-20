import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { LIMITS } from "@shared/apply-limits";
import type { Review, ReviewKind, ReviewRequest } from "@shared/review";
import { Button } from "@/platform/ui/Button";
import { Card, Label } from "@/platform/ui/primitives";
import { callApi } from "@/platform/data/api";
import type { SearchProfileRow } from "@/platform/data/types";

export type ReviewResponse = { result: Review; model: string };

/** Builds the shared part of a review request from his profile and base resume. */
export function reviewContext(profile: SearchProfileRow | null | undefined, baseResume: string | null | undefined) {
  return {
    baseResume: baseResume ?? null,
    positioning: profile?.positioning ?? null,
    voice: profile?.voice_guide || profile?.voice_samples ? { guide: profile.voice_guide ?? null, samples: profile.voice_samples ?? null } : null,
  };
}

export function runReview(body: ReviewRequest): Promise<ReviewResponse> {
  return callApi<ReviewResponse>("/api/review", body);
}

const tone = (n: number) => (n >= 8 ? "text-sage-300" : n >= 6 ? "text-brass-300" : "text-terracotta-300");

/** Scores, red-team objections, ranked fixes and before/after rewrites. */
export function ReviewResult({ review }: { review: Review }) {
  const avg = review.scores.length ? review.scores.reduce((s, x) => s + x.score, 0) / review.scores.length : 0;
  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-stone-700 p-3">
        <p className="eyebrow">What it signals in 10 seconds</p>
        <p className="mt-1 text-stone-300">{review.signals_now}</p>
      </div>

      <div>
        <p className="eyebrow">
          Scores · average <span className={tone(avg)}>{avg.toFixed(1)}</span>
        </p>
        <table className="mt-1.5 w-full text-left">
          <tbody>
            {review.scores.map((s) => (
              <tr key={s.dimension} className="border-t border-stone-800 align-top">
                <td className="py-1.5 pr-3 whitespace-nowrap text-stone-300">{s.dimension}</td>
                <td className={`py-1.5 pr-3 font-mono ${tone(s.score)}`}>{s.score}</td>
                <td className="py-1.5 text-stone-400">{s.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {review.objections.length > 0 && (
        <div>
          <p className="eyebrow">What a skeptical reader will think</p>
          <ul className="mt-1.5 space-y-2">
            {review.objections.map((o, i) => (
              <li key={i} className="border-l-2 border-terracotta-400/60 pl-3">
                <p className="text-stone-300">"{o.objection}"</p>
                <p className="text-stone-400">
                  <span className="text-sage-300">Fix:</span> {o.fix}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {review.top_fixes.length > 0 && (
        <div>
          <p className="eyebrow">Top fixes, ranked</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-stone-300 marker:text-sage-400">
            {review.top_fixes.map((f, i) => <li key={i}>{f}</li>)}
          </ol>
        </div>
      )}

      {review.rewrites.length > 0 && (
        <div>
          <p className="eyebrow">Before and after</p>
          <div className="mt-1.5 space-y-2">
            {review.rewrites.map((r, i) => (
              <div key={i} className="rounded-md border border-stone-700 p-3">
                <p className="text-stone-500 line-through decoration-stone-600">{r.before}</p>
                <p className="mt-1 text-stone-200">{r.after}</p>
                <p className="mt-1 text-xs text-stone-500">{r.why}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {review.buried.length > 0 && (
        <p className="text-stone-400">
          <span className="text-brass-300">Buried:</span> {review.buried.join("; ")}
        </p>
      )}
      {review.missing.length > 0 && (
        <p className="text-stone-400">
          <span className="text-brass-300">Not supported by anything you've given:</span> {review.missing.join("; ")}. Add only what you've really done.
        </p>
      )}
      {review.questions.length > 0 && (
        <div className="rounded-md border border-brass-300/40 p-3">
          <p className="eyebrow text-brass-300">Would raise a score</p>
          <ul className="mt-1.5 space-y-1 text-stone-300">
            {review.questions.map((q, i) => <li key={i}>{q}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

const KINDS: { kind: ReviewKind; label: string; hint: string }[] = [
  { kind: "resume", label: "Base resume", hint: "Reviews your current base resume against your lane." },
  { kind: "linkedin", label: "LinkedIn", hint: "Paste your headline, About and the Experience text, top to bottom." },
  { kind: "cover_letter", label: "Other text", hint: "Paste a resume or letter made elsewhere." },
];

/** Review the base resume or pasted LinkedIn text against his lane, without a posting. */
export function ReviewCard({ profile, baseResume }: { profile: SearchProfileRow | null | undefined; baseResume: string | null | undefined }) {
  const [kind, setKind] = useState<ReviewKind>("resume");
  const [text, setText] = useState("");
  const review = useMutation({
    mutationFn: () => runReview({ kind, text: kind === "resume" ? (baseResume ?? "") : text, ...reviewContext(profile, baseResume), posting: null }),
  });
  const current = KINDS.find((k) => k.kind === kind)!;
  const ready = kind === "resume" ? Boolean(baseResume) : text.trim().length >= 80;

  return (
    <Card>
      <p className="font-medium text-stone-100">Review my materials</p>
      <p className="mt-1 text-xs text-stone-500">A hiring manager and a recruiter score it, red-team it and rewrite the weakest lines, using your positioning and voice.</p>
      <div className="mt-3 flex gap-2">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            className={`cursor-pointer rounded border px-2.5 py-1 text-xs ${kind === k.kind ? "border-sage-500 text-sage-300" : "border-stone-700 text-stone-400"}`}
            onClick={() => setKind(k.kind)}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-stone-500">{current.hint}</p>
      {kind !== "resume" && (
        <div className="mt-2">
          <Label htmlFor="review-text">Text to review</Label>
          <textarea id="review-text" className="field font-mono text-xs" rows={8} maxLength={LIMITS.reviewText} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
      <Button className="mt-3 w-full" disabled={!ready || review.isPending} onClick={() => review.mutate()}>
        {review.isPending ? "Reviewing… (about a minute)" : "Review"}
      </Button>
      {review.error && <p className="mt-2 text-xs text-terracotta-300">{(review.error as Error).message}</p>}
      {review.data && (
        <div className="mt-4">
          <ReviewResult review={review.data.result} />
        </div>
      )}
    </Card>
  );
}
