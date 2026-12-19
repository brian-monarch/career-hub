import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Confidence, EmailKind, PipelineStage, UpdateState } from "@shared/emailStatus";
import { supabase } from "@/platform/data/supabase";
import type { Company } from "@/platform/data/types";

export type EmailUpdate = {
  id: string;
  gmail_id: string;
  thread_id: string | null;
  received_at: string | null;
  sender: string | null;
  subject: string | null;
  summary: string | null;
  kind: EmailKind;
  company: string | null;
  title: string | null;
  posting_id: string | null;
  from_stage: PipelineStage | null;
  to_stage: PipelineStage | null;
  confidence: Confidence | null;
  state: UpdateState;
  auto: boolean;
  decided_at: string | null;
  created_at: string;
};

export type SyncSettings = {
  email_sync_token_hash: string | null;
  email_auto_apply: boolean;
  email_last_sync_at: string | null;
};

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

const userId = async () => (await supabase.auth.getUser()).data.user?.id;
const now = () => new Date().toISOString();

/** Opens the message in Gmail (works when signed in to the same Google account). */
export const gmailLink = (u: Pick<EmailUpdate, "thread_id" | "gmail_id">) => `https://mail.google.com/mail/u/0/#all/${u.thread_id ?? u.gmail_id}`;

/** Job-search emails worth showing: everything except mail the app ignored. Newest first, last 60 days. */
export function useEmailUpdates() {
  return useQuery({
    queryKey: ["email_updates"],
    queryFn: async () =>
      unwrap<EmailUpdate[]>(
        await supabase
          .from("email_updates")
          .select("*")
          .neq("state", "ignored")
          .gte("created_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
          .order("received_at", { ascending: false, nullsFirst: false })
          .limit(200),
      ),
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["email_updates"] });
    qc.invalidateQueries({ queryKey: ["postings"] });
    qc.invalidateQueries({ queryKey: ["companies"] });
  };
}

/** Applies a suggestion: moves the matched role, or adds the role to the pipeline when none matched. */
export function useAcceptUpdate() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (u: EmailUpdate) => {
      if (!u.to_stage) throw new Error("This email doesn't point to a stage.");
      if (u.posting_id) {
        const cur = unwrap<{ stage: PipelineStage }>(await supabase.from("postings").select("stage").eq("id", u.posting_id).single());
        unwrap(await supabase.from("postings").update({ stage: u.to_stage }).eq("id", u.posting_id));
        return unwrap(
          await supabase.from("email_updates").update({ state: "applied", from_stage: cur.stage, auto: false, decided_at: now() }).eq("id", u.id),
        );
      }
      const name = (u.company ?? "").trim() || "Unknown company";
      const existing = unwrap<Company[]>(await supabase.from("companies").select("*").ilike("name", name).limit(1));
      const companyId = existing[0]?.id ?? unwrap<Company>(await supabase.from("companies").insert({ name }).select().single()).id;
      const posting = unwrap<{ id: string }>(
        await supabase
          .from("postings")
          .insert({ company_id: companyId, title: (u.title ?? "").trim() || "Role from email", stage: u.to_stage, source: "email", user_id: await userId() })
          .select("id")
          .single(),
      );
      return unwrap(
        await supabase
          .from("email_updates")
          .update({ state: "applied", posting_id: posting.id, from_stage: null, auto: false, decided_at: now() })
          .eq("id", u.id),
      );
    },
    onSettled: done,
  });
}

export function useDismissUpdate() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (u: EmailUpdate) =>
      unwrap(await supabase.from("email_updates").update({ state: "dismissed", decided_at: now() }).eq("id", u.id)),
    onSettled: done,
  });
}

/** Puts the role back to the stage it had before this email moved it (unless it was moved again since). */
export function useUndoUpdate() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (u: EmailUpdate) => {
      if (!u.posting_id || !u.from_stage || !u.to_stage) throw new Error("Nothing to undo.");
      const moved = unwrap<{ id: string }[]>(
        await supabase.from("postings").update({ stage: u.from_stage }).eq("id", u.posting_id).eq("stage", u.to_stage).select("id"),
      );
      if (!moved.length) throw new Error("The role has moved since. Change its stage by hand.");
      return unwrap(await supabase.from("email_updates").update({ state: "undone", decided_at: now() }).eq("id", u.id));
    },
    onSettled: done,
  });
}

/* ───────────── Sync settings ───────────── */

export function useSyncSettings() {
  return useQuery({
    queryKey: ["search_profile", "email_sync"],
    queryFn: async () =>
      unwrap<SyncSettings | null>(
        await supabase.from("search_profile").select("email_sync_token_hash, email_auto_apply, email_last_sync_at").maybeSingle(),
      ),
  });
}

export function useSaveSyncSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Pick<SyncSettings, "email_auto_apply" | "email_sync_token_hash">>) =>
      unwrap(await supabase.from("search_profile").upsert({ ...patch, user_id: await userId() }).select("user_id").single()),
    onSettled: () => qc.invalidateQueries({ queryKey: ["search_profile"] }),
  });
}

/** A new random sync token. Only its SHA-256 hash is saved; the token is shown once, inside the script. */
export async function makeToken(): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  return { token, hash };
}
