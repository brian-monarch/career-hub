import { useEffect, useState } from "react";
import { LIMITS } from "@shared/apply-limits";
import { Button } from "@/platform/ui/Button";
import { Card, Label } from "@/platform/ui/primitives";
import type { SearchProfileRow } from "@/platform/data/types";
import { RULES_HEADING, useSaveVoice } from "./voice";

/** His voice: a guide and samples of his own writing that every resume and letter is written from. */
export function VoiceCard({ profile }: { profile: SearchProfileRow | null | undefined }) {
  const save = useSaveVoice();
  const [editing, setEditing] = useState(false);
  const [guide, setGuide] = useState("");
  const [samples, setSamples] = useState("");
  useEffect(() => {
    setGuide(profile?.voice_guide ?? "");
    setSamples(profile?.voice_samples ?? "");
  }, [profile?.voice_guide, profile?.voice_samples]);

  const hasVoice = Boolean(profile?.voice_guide || profile?.voice_samples);
  const rules = (profile?.voice_guide ?? "").split(RULES_HEADING)[1]?.split("\n").filter((l) => l.trim().startsWith("-")).length ?? 0;
  const words = (s: string | null | undefined) => (s ? s.split(/\s+/).filter(Boolean).length : 0);

  return (
    <Card>
      <div className="flex items-center justify-between">
        <p className="font-medium text-stone-100">Your voice</p>
        {!editing && (
          <button className="cursor-pointer text-xs text-stone-400 hover:text-stone-200" onClick={() => setEditing(true)}>
            {hasVoice ? "Edit" : "Set up"}
          </button>
        )}
      </div>
      {!editing ? (
        <p className="mt-2 text-xs text-stone-500">
          {hasVoice
            ? `Guide ${words(profile?.voice_guide)} words${rules ? `, ${rules} rule${rules > 1 ? "s" : ""} from your feedback` : ""} · ${words(profile?.voice_samples)} words of your writing. Every draft and revision is written from these.`
            : "Not set. Add a short guide to how you write and a few samples of your own writing (self-reviews, emails, notes), so drafts sound like you."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <Label htmlFor="voice-guide">How I write</Label>
            <textarea
              id="voice-guide"
              className="field font-mono text-xs"
              rows={10}
              maxLength={LIMITS.voiceGuide}
              placeholder="What your writing sounds like, phrases you'd never use, where you want to be pushed."
              value={guide}
              onChange={(e) => setGuide(e.target.value)}
            />
            <p className="mt-1 text-xs text-stone-500">Rules you save from feedback are added under "{RULES_HEADING.replace(/^#+ /, "")}".</p>
          </div>
          <div>
            <Label htmlFor="voice-samples">Samples of my writing</Label>
            <textarea
              id="voice-samples"
              className="field font-mono text-xs"
              rows={8}
              maxLength={LIMITS.voiceSamples}
              placeholder="Paste a few paragraphs you wrote yourself. Keep out anything confidential."
              value={samples}
              onChange={(e) => setSamples(e.target.value)}
            />
            <p className="mt-1 text-right text-xs text-stone-500">
              {samples.length.toLocaleString()} / {LIMITS.voiceSamples.toLocaleString()}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={save.isPending}
              onClick={() => save.mutate({ voice_guide: guide.trim() || null, voice_samples: samples.trim() || null }, { onSuccess: () => setEditing(false) })}
            >
              {save.isPending ? "Saving…" : "Save voice"}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
          {save.error && <p className="text-xs text-terracotta-300">{(save.error as Error).message}</p>}
        </div>
      )}
    </Card>
  );
}
