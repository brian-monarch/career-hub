import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";
import type { FollowUp } from "@/platform/data/types";
import { Button } from "@/platform/ui/Button";

/** Local date as YYYY-MM-DD, `days` from today. */
const dayFromNow = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
};
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Next steps on a role, each with a date. The day it's due, it notifies (server/notify.ts) and is in the daily email. */
export function FollowUps({ postingId }: { postingId: string }) {
  const qc = useQueryClient();
  const key = ["follow_ups", postingId];
  const done = () => qc.invalidateQueries({ queryKey: key });
  const [action, setAction] = useState("");
  const [due, setDue] = useState(() => dayFromNow(7));

  const { data: items = [] } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("interactions")
        .select("id, posting_id, next_action, next_action_due")
        .eq("posting_id", postingId)
        .eq("done", false)
        .not("next_action", "is", null)
        .not("next_action_due", "is", null)
        .order("next_action_due");
      if (error) throw new Error(error.message);
      return data as FollowUp[];
    },
  });
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("interactions").insert({ posting_id: postingId, type: "other", next_action: action.trim(), next_action_due: due });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => setAction(""),
    onSettled: done,
  });
  const finish = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("interactions").update({ done: true }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSettled: done,
  });
  const error = add.error ?? finish.error;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (action.trim()) add.mutate();
  }

  return (
    <div className="mt-6">
      <p className="eyebrow">Follow-ups</p>
      {items.length > 0 && (
        <ul className="mt-2 space-y-2">
          {items.map((f) => (
            <li key={f.id} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 text-stone-200">{f.next_action}</span>
              <span className={`shrink-0 font-mono text-xs ${f.next_action_due <= dayFromNow(0) ? "text-terracotta-300" : "text-stone-500"}`}>{shortDay(f.next_action_due)}</span>
              <Button variant="secondary" className="px-3 py-1" disabled={finish.isPending} aria-label={`Mark done: ${f.next_action}`} onClick={() => finish.mutate(f.id)}>Done</Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="mt-2 flex flex-wrap gap-2">
        <input aria-label="Next step" className="field min-w-48 flex-1 text-sm" placeholder="e.g. Check in with the recruiter" maxLength={200} required value={action} onChange={(e) => setAction(e.target.value)} />
        <input aria-label="Due" type="date" className="field max-w-40 text-sm" required value={due} onChange={(e) => setDue(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={add.isPending}>Add</Button>
      </form>
      {error && <p className="mt-2 text-sm text-terracotta-300">{error.message}</p>}
    </div>
  );
}
