import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";

/** Private Storage bucket; every object lives under <user_id>/. */
export const BUCKET = "documents";

export type DocKind = "base_resume" | "resume" | "cover_letter";

export type Doc = {
  id: string;
  posting_id: string | null;
  kind: DocKind;
  title: string | null;
  label: string | null;
  notes: string | null;
  content: string | null;
  detail: unknown;
  model: string | null;
  source: "generated" | "upload" | "edited";
  is_current: boolean;
  sent_at: string | null;
  company_name: string | null;
  role_title: string | null;
  group_id: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  /** The version this one was revised from, and the feedback that produced it. */
  parent_id?: string | null;
  feedback?: string | null;
  created_at: string;
};

export const KIND_LABEL: Record<DocKind, string> = {
  base_resume: "Base resume",
  resume: "Tailored resume",
  cover_letter: "Cover letter",
};

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

async function userId() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Not signed in.");
  return data.session.user.id;
}

export function useDocs() {
  return useQuery({
    queryKey: ["documents"],
    queryFn: async () =>
      unwrap<Doc[]>(await supabase.from("documents").select("*").order("created_at", { ascending: false }).limit(1000)),
  });
}

/** The base resume tailoring starts from: the one marked current, else the newest with text. */
export function currentBase(docs: Doc[]): Doc | undefined {
  const withText = docs.filter((d) => d.kind === "base_resume" && d.content);
  return withText.find((d) => d.is_current) ?? withText[0];
}

/** A document can be saved in several formats (.docx + .pdf + text); they share a group_id. */
export type DocGroup = { key: string; docs: Doc[]; head: Doc };

export function groupDocs(docs: Doc[]): DocGroup[] {
  const groups = new Map<string, Doc[]>();
  for (const d of docs) {
    const key = d.group_id ?? d.id;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.entries()].map(([key, ds]) => ({
    key,
    docs: ds,
    head: ds.find((d) => d.content) ?? ds[0],
  }));
}

export function fileExt(d: Doc): string {
  const m = d.file_name?.match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toLowerCase() : "text";
}

export async function openFile(d: Doc, download: boolean) {
  if (!d.storage_path) return;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(d.storage_path, 60, download ? { download: d.file_name ?? true } : undefined);
  if (error) throw new Error(error.message);
  if (download) {
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.click();
  } else {
    window.open(data.signedUrl, "_blank", "noopener");
  }
}

export type NewDoc = {
  kind: DocKind;
  posting_id: string | null;
  company_name: string | null;
  role_title: string | null;
  label: string | null;
  notes: string | null;
  sent_at: string | null;
  content: string | null;
  make_current: boolean;
  files: File[];
};

const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, "_").slice(0, 120);

export function useAddDoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewDoc) => {
      const uid = await userId();
      if (!input.files.length && !input.content?.trim()) throw new Error("Add a file or paste the text.");
      const group_id = crypto.randomUUID();
      const title =
        input.kind === "base_resume"
          ? `Base resume${input.label ? ` · ${input.label}` : ""}`
          : `${KIND_LABEL[input.kind]} · ${input.company_name ?? ""} · ${input.role_title ?? ""}`;
      const common = {
        kind: input.kind,
        posting_id: input.posting_id,
        company_name: input.company_name,
        role_title: input.role_title,
        label: input.label,
        notes: input.notes,
        sent_at: input.sent_at,
        title,
        source: "upload" as const,
        group_id,
      };

      const uploaded: string[] = [];
      try {
        const rows: Record<string, unknown>[] = [];
        for (const f of input.files) {
          const path = `${uid}/${crypto.randomUUID()}/${safeName(f.name)}`;
          const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
          if (error) throw new Error(`${f.name}: ${error.message}`);
          uploaded.push(path);
          rows.push({ ...common, storage_path: path, file_name: f.name, mime_type: f.type || null, size_bytes: f.size });
        }
        // Text goes on the first row so tailoring can read it; a text-only entry is its own row.
        if (input.content?.trim()) {
          if (rows.length) rows[0].content = input.content.trim();
          else rows.push({ ...common, content: input.content.trim() });
        }
        if (input.make_current && input.kind === "base_resume") {
          unwrap(await supabase.from("documents").update({ is_current: false }).eq("kind", "base_resume").eq("is_current", true));
          const withText = rows.findIndex((r) => r.content);
          rows[withText >= 0 ? withText : 0].is_current = true;
        }
        unwrap(await supabase.from("documents").insert(rows));
      } catch (e) {
        if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded);
        throw e;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

export function useUpdateDocs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, patch }: { ids: string[]; patch: Partial<Pick<Doc, "label" | "notes" | "sent_at" | "posting_id" | "company_name" | "role_title">> }) =>
      unwrap(await supabase.from("documents").update(patch).in("id", ids)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

export function useMakeCurrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(await supabase.from("documents").update({ is_current: false }).eq("kind", "base_resume").eq("is_current", true));
      unwrap(await supabase.from("documents").update({ is_current: true }).eq("id", id));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}

export function useDeleteDocs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (docs: Doc[]) => {
      const paths = docs.map((d) => d.storage_path).filter((p): p is string => Boolean(p));
      if (paths.length) {
        const { error } = await supabase.storage.from(BUCKET).remove(paths);
        if (error) throw new Error(error.message);
      }
      unwrap(await supabase.from("documents").delete().in("id", docs.map((d) => d.id)));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }),
  });
}
