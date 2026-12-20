import { useEffect, useState } from "react";
import { LIMITS } from "@shared/apply-limits";
import { Button } from "@/platform/ui/Button";
import { Card, Label } from "@/platform/ui/primitives";
import type { SearchProfileRow } from "@/platform/data/types";
import { useSaveVoice } from "./voice";

const PLACEHOLDER = `Lane: the one role, company type and location you're targeting.
Spike: the kind of problem you're best at (aligning teams with competing goals, 0 to 1, domain depth, scaling teams).
Signature proof points: your best 5-10 results, ranked, worded exactly as you'll defend them.
Risks a reader will see, and the one line that answers each.
Never write: confidential figures, internal names, wording you've ruled out.`;

/** His positioning brief: what every draft and review is aimed at. Private; never in the repo. */
export function PositioningCard({ profile }: { profile: SearchProfileRow | null | undefined }) {
  const save = useSaveVoice();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => setText(profile?.positioning ?? ""), [profile?.positioning]);

  const words = (profile?.positioning ?? "").split(/\s+/).filter(Boolean).length;

  return (
    <Card>
      <div className="flex items-center justify-between">
        <p className="font-medium text-stone-100">Your positioning</p>
        {!editing && (
          <button className="cursor-pointer text-xs text-stone-400 hover:text-stone-200" onClick={() => setEditing(true)}>
            {words ? "Edit" : "Set up"}
          </button>
        )}
      </div>
      {!editing ? (
        <p className="mt-2 text-xs text-stone-500">
          {words
            ? `${words} words. Every draft leads with this lane and these proof points, and every review scores against them.`
            : "Not set. Add your target lane, your strongest proof points and anything never to write, so drafts and reviews aim at one role, not every role."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <Label htmlFor="positioning">Lane, spike, proof points, risks and limits</Label>
            <textarea
              id="positioning"
              className="field font-mono text-xs"
              rows={14}
              maxLength={LIMITS.positioning}
              placeholder={PLACEHOLDER}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <p className="mt-1 text-right text-xs text-stone-500">
              {text.length.toLocaleString()} / {LIMITS.positioning.toLocaleString()}
            </p>
          </div>
          <div className="flex gap-2">
            <Button className="flex-1" disabled={save.isPending} onClick={() => save.mutate({ positioning: text.trim() || null }, { onSuccess: () => setEditing(false) })}>
              {save.isPending ? "Saving…" : "Save positioning"}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
          {save.error && <p className="text-xs text-terracotta-300">{(save.error as Error).message}</p>}
        </div>
      )}
    </Card>
  );
}
