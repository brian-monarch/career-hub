import { useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/platform/ui/Button";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import type { Posting } from "@/platform/data/types";
import { usePostings } from "@/modules/search/data";
import {
  KIND_LABEL,
  currentBase,
  fileExt,
  groupDocs,
  openFile,
  useAddDoc,
  useDeleteDocs,
  useDocs,
  useMakeCurrent,
  useUpdateDocs,
  type Doc,
  type DocGroup,
  type DocKind,
} from "./data";
import { exportDoc, type ExportFormat } from "./export";

const fmtDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const today = () => new Date().toLocaleDateString("en-CA");

type RoleBucket = { key: string; company: string; role: string; posting: Posting | null; groups: DocGroup[]; latest: string };

export function LibraryPage() {
  const { data: docs = [], isLoading, error } = useDocs();
  const { data: postings = [] } = usePostings();
  const [params, setParams] = useSearchParams();
  const postingFilter = params.get("posting");
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");

  const byId = useMemo(() => new Map(postings.map((p) => [p.id, p])), [postings]);
  const current = currentBase(docs);

  const baseGroups = groupDocs(docs.filter((d) => d.kind === "base_resume"));

  const roles = useMemo(() => {
    const buckets = new Map<string, RoleBucket>();
    for (const g of groupDocs(docs.filter((d) => d.kind !== "base_resume"))) {
      const h = g.head;
      const posting = h.posting_id ? byId.get(h.posting_id) ?? null : null;
      const company = posting?.companies?.name ?? h.company_name ?? "Unknown company";
      const role = posting?.title ?? h.role_title ?? "";
      const key = h.posting_id ?? `${company}|${role}`.toLowerCase();
      const b = buckets.get(key) ?? { key, company, role, posting, groups: [], latest: h.created_at };
      b.groups.push(g);
      if (h.created_at > b.latest) b.latest = h.created_at;
      buckets.set(key, b);
    }
    const needle = q.trim().toLowerCase();
    return [...buckets.values()]
      .filter((b) => !postingFilter || b.key === postingFilter)
      .filter((b) => !needle || `${b.company} ${b.role}`.toLowerCase().includes(needle))
      .sort((a, b) => b.latest.localeCompare(a.latest));
  }, [docs, byId, q, postingFilter]);

  const filtered = byId.get(postingFilter ?? "");

  return (
    <>
      <PageHeader eyebrow="Apply" title="Library">
        <Button variant={adding ? "secondary" : "primary"} onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "Add a document"}</Button>
      </PageHeader>
      <p className="-mt-5 mb-6 max-w-2xl text-sm text-stone-400">
        Every base resume version and every resume or cover letter you used for a role, with the files you sent. Files are private to your account.
      </p>

      {adding && <AddForm postings={postings} defaultPosting={postingFilter} onDone={() => setAdding(false)} />}
      {error && <p className="mb-4 text-sm text-terracotta-300">{(error as Error).message}</p>}

      {!isLoading && (
        <div className="space-y-10">
          {!postingFilter && (
            <section>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="text-lg font-semibold text-stone-100">Base resume</h2>
                <p className="text-xs text-stone-500">
                  {current ? `Tailoring uses ${current.label ?? "the version saved " + fmtDate(current.created_at)}` : "No base resume with text yet"}
                </p>
              </div>
              {baseGroups.length === 0 ? (
                <Empty title="No base resume yet">Add your resume file and paste its text, so tailoring can start from it.</Empty>
              ) : (
                <div className="space-y-3">
                  {baseGroups.map((g) => <DocItem key={g.key} group={g} currentId={current?.id} baseText={current?.content} />)}
                </div>
              )}
            </section>
          )}

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-stone-100">
                {filtered ? `${filtered.companies?.name ?? ""} · ${filtered.title}` : "By role"}
              </h2>
              {postingFilter ? (
                <button className="cursor-pointer text-sm text-stone-400 hover:text-stone-200" onClick={() => setParams({})}>Show all roles</button>
              ) : (
                <input className="field max-w-60 text-sm" placeholder="Filter by company or role" value={q} onChange={(e) => setQ(e.target.value)} />
              )}
            </div>
            {roles.length === 0 ? (
              <Empty title={postingFilter ? "Nothing saved for this role yet" : "No tailored documents yet"}>
                Add the resume and cover letter you send, or make them in <Link className="text-brass-300 hover:underline" to={postingFilter ? `/apply?posting=${postingFilter}` : "/apply"}>Tailor resume</Link>.
              </Empty>
            ) : (
              <div className="space-y-4">
                {roles.map((b) => (
                  <Card key={b.key}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <p className="font-medium text-stone-100">{b.company}</p>
                        <p className="text-sm text-stone-400">{b.role}</p>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        {b.posting ? (
                          <>
                            <span className="rounded border border-stone-700 px-2 py-0.5 capitalize text-stone-300">{b.posting.stage}</span>
                            <Link to={`/apply?posting=${b.posting.id}`} className="text-brass-300 hover:underline">Tailor again →</Link>
                          </>
                        ) : (
                          <span className="text-stone-500">Not in pipeline</span>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 space-y-3">
                      {b.groups.map((g) => <DocItem key={g.key} group={g} baseText={current?.content} />)}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function DocItem({ group, currentId, baseText }: { group: DocGroup; currentId?: string; baseText?: string | null }) {
  const { head, docs } = group;
  const ids = docs.map((d) => d.id);
  const update = useUpdateDocs();
  const makeCurrent = useMakeCurrent();
  const del = useDeleteDocs();
  const [showText, setShowText] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const files = docs.filter((d) => d.storage_path);
  const isBase = head.kind === "base_resume";
  const isCurrent = isBase && docs.some((d) => d.id === currentId);
  const text = docs.find((d) => d.content)?.content ?? null;
  const sent = docs.find((d) => d.sent_at)?.sent_at ?? null;
  const err = fileErr ?? (update.error || makeCurrent.error || del.error)?.message;

  // Formats with no saved file are built from the text, in the same style as the resume files.
  const textDoc = docs.find((d) => d.content);
  const missing = (["docx", "pdf"] as const).filter((f) => textDoc && !files.some((d) => fileExt(d) === f));
  const [making, setMaking] = useState<ExportFormat | null>(null);
  async function make(format: ExportFormat) {
    if (!textDoc) return;
    setFileErr(null);
    setMaking(format);
    try {
      await exportDoc(textDoc, format, { baseText });
    } catch (e) {
      setFileErr(`Couldn't build the ${format.toUpperCase()}: ${(e as Error).message}`);
    } finally {
      setMaking(null);
    }
  }

  async function open(d: Doc, download: boolean) {
    setFileErr(null);
    try {
      await openFile(d, download);
    } catch (e) {
      setFileErr((e as Error).message);
    }
  }

  return (
    <div className={`rounded-md border p-4 ${isCurrent ? "border-sage-600 bg-sage-400/5" : "border-stone-700 bg-navy-900/40"}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">{KIND_LABEL[head.kind]}</p>
            {isCurrent && <span className="rounded bg-sage-400/15 px-1.5 py-0.5 text-[11px] text-sage-300">Used for tailoring</span>}
            {sent && <span className="rounded bg-brass-300/15 px-1.5 py-0.5 text-[11px] text-brass-300">Sent {fmtDate(sent)}</span>}
            {!isBase && head.source === "generated" && <span className="text-[11px] text-stone-500">made in Tailor</span>}
          </div>
          <p className="mt-1 text-sm text-stone-200">{head.label ?? (isBase ? "Base resume" : head.title?.split(" · ")[0])}</p>
          <p className="text-xs text-stone-500">Saved {fmtDate(head.created_at)}{head.notes ? ` · ${head.notes}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {files.map((d) => (
            <span key={d.id} className="inline-flex overflow-hidden rounded-md border border-stone-700 text-xs">
              {fileExt(d) === "pdf" && (
                <button className="cursor-pointer px-2.5 py-1.5 text-stone-300 hover:bg-navy-800" onClick={() => open(d, false)} title={`Open ${d.file_name}`}>View</button>
              )}
              <button className="cursor-pointer border-l border-stone-700 px-2.5 py-1.5 font-mono uppercase text-stone-200 first:border-l-0 hover:bg-navy-800" onClick={() => open(d, true)} title={`Download ${d.file_name}`}>
                {fileExt(d)} ↓
              </button>
            </span>
          ))}
          {missing.map((f) => (
            <button
              key={f}
              className="cursor-pointer rounded-md border border-stone-700 px-2.5 py-1.5 font-mono text-xs uppercase text-stone-200 hover:bg-navy-800 disabled:opacity-50"
              disabled={making !== null}
              onClick={() => make(f)}
              title={`Download as ${f.toUpperCase()}, built from this version's text`}
            >
              {making === f ? "…" : `${f} ↓`}
            </button>
          ))}
          {text && (
            <>
              <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => setShowText((v) => !v)}>{showText ? "Hide text" : "Text"}</Button>
              <Button
                variant="ghost"
                className="px-2.5 py-1.5 text-xs"
                onClick={async () => {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {isBase && !isCurrent && text && (
          <button className="cursor-pointer text-sage-300 hover:underline" disabled={makeCurrent.isPending} onClick={() => makeCurrent.mutate(docs.find((d) => d.content)!.id)}>
            Use for tailoring
          </button>
        )}
        {isBase && !text && <span className="text-stone-500">No text saved, so it can't be used for tailoring</span>}
        {!isBase && (
          <button className="cursor-pointer text-stone-400 hover:text-stone-200" onClick={() => update.mutate({ ids, patch: { sent_at: sent ? null : today() } })}>
            {sent ? "Not sent" : "Mark as sent"}
          </button>
        )}
        <button className="cursor-pointer text-stone-400 hover:text-stone-200" onClick={() => setEditing((v) => !v)}>{editing ? "Cancel edit" : "Edit"}</button>
        {confirmDelete ? (
          <span className="text-terracotta-300">
            Delete {files.length ? `${files.length} file${files.length > 1 ? "s" : ""} and ` : ""}this entry?{" "}
            <button className="cursor-pointer font-medium hover:underline" onClick={() => del.mutate(docs)}>Delete</button>{" "}
            <button className="cursor-pointer text-stone-400 hover:underline" onClick={() => setConfirmDelete(false)}>Keep</button>
          </span>
        ) : (
          <button className="cursor-pointer text-stone-500 hover:text-terracotta-300" onClick={() => setConfirmDelete(true)}>Delete</button>
        )}
      </div>

      {editing && <EditForm doc={head} onSave={(patch) => update.mutate({ ids, patch }, { onSuccess: () => setEditing(false) })} />}
      {err && <p className="mt-2 text-xs text-terracotta-300">{err}</p>}
      {showText && text && (
        <pre className="mt-3 max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border border-stone-700 bg-navy-950 p-4 font-sans text-sm leading-relaxed text-stone-200">{text}</pre>
      )}
    </div>
  );
}

function EditForm({ doc, onSave }: { doc: Doc; onSave: (p: { label: string | null; notes: string | null; sent_at: string | null }) => void }) {
  const [label, setLabel] = useState(doc.label ?? "");
  const [notes, setNotes] = useState(doc.notes ?? "");
  const [sent, setSent] = useState(doc.sent_at ?? "");
  return (
    <form
      className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ label: label.trim() || null, notes: notes.trim() || null, sent_at: sent || null });
      }}
    >
      <div><Label>Name</Label><input className="field text-sm" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
      <div><Label>Notes</Label><input className="field text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      {doc.kind !== "base_resume" ? <div><Label>Sent on</Label><input type="date" className="field text-sm" value={sent} onChange={(e) => setSent(e.target.value)} /></div> : <div />}
      <Button type="submit" className="text-xs">Save</Button>
    </form>
  );
}

function AddForm({ postings, defaultPosting, onDone }: { postings: Posting[]; defaultPosting: string | null; onDone: () => void }) {
  const add = useAddDoc();
  const [kind, setKind] = useState<DocKind>(defaultPosting ? "resume" : "base_resume");
  const [postingId, setPostingId] = useState(defaultPosting ?? "");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [sent, setSent] = useState("");
  const [content, setContent] = useState("");
  const [makeCurrent, setMakeCurrent] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const isBase = kind === "base_resume";
  const posting = postings.find((p) => p.id === postingId);

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate(
      {
        kind,
        posting_id: isBase ? null : postingId || null,
        company_name: isBase ? null : posting?.companies?.name ?? (company.trim() || null),
        role_title: isBase ? null : posting?.title ?? (role.trim() || null),
        label: label.trim() || null,
        notes: notes.trim() || null,
        sent_at: isBase ? null : sent || null,
        content: content.trim() || null,
        make_current: isBase && makeCurrent && Boolean(content.trim()),
        files,
      },
      { onSuccess: onDone },
    );
  }

  const canSave = (files.length > 0 || content.trim().length > 0) && (isBase || postingId || company.trim());

  return (
    <Card className="mb-8">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor="kind">What is it</Label>
          <select id="kind" className="field text-sm" value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>
            <option value="base_resume">Base resume version</option>
            <option value="resume">Tailored resume for a role</option>
            <option value="cover_letter">Cover letter for a role</option>
          </select>
        </div>
        <div>
          <Label htmlFor="label">Name (optional)</Label>
          <input id="label" className="field text-sm" placeholder={isBase ? "e.g. Dec 2026" : "e.g. v2, shorter summary"} value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>

        {!isBase && (
          <>
            <div>
              <Label htmlFor="posting">Role</Label>
              <select id="posting" className="field text-sm" value={postingId} onChange={(e) => setPostingId(e.target.value)}>
                <option value="">Not in my pipeline</option>
                {postings.map((p) => (
                  <option key={p.id} value={p.id}>{p.companies?.name} · {p.title}</option>
                ))}
              </select>
              {!postingId && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input className="field text-sm" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} />
                  <input className="field text-sm" placeholder="Role title" value={role} onChange={(e) => setRole(e.target.value)} />
                </div>
              )}
            </div>
            <div>
              <Label htmlFor="sent">Sent on (optional)</Label>
              <input id="sent" type="date" className="field text-sm" value={sent} onChange={(e) => setSent(e.target.value)} />
            </div>
          </>
        )}

        <div className="md:col-span-2">
          <Label htmlFor="files">Files (.docx, .pdf; pick both formats of the same document together)</Label>
          <input
            id="files"
            type="file"
            multiple
            accept=".pdf,.docx,.doc,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="field text-sm file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-navy-800 file:px-3 file:py-1 file:text-stone-200"
            onChange={(e) => setFiles([...(e.target.files ?? [])])}
          />
        </div>
        <div className="md:col-span-2">
          <Label htmlFor="text">Text {isBase ? "(needed to tailor from this version)" : "(optional)"}</Label>
          <textarea id="text" className="field font-mono text-xs" rows={6} placeholder="Paste the document's text" value={content} onChange={(e) => setContent(e.target.value)} />
          {isBase && (
            <label className="mt-2 flex items-center gap-2 text-sm text-stone-300">
              <input type="checkbox" checked={makeCurrent} onChange={(e) => setMakeCurrent(e.target.checked)} />
              Use this version for tailoring
            </label>
          )}
        </div>
        <div className="md:col-span-2">
          <Label htmlFor="notes">Notes (optional)</Label>
          <input id="notes" className="field text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex items-center gap-3 md:col-span-2">
          <Button type="submit" disabled={!canSave || add.isPending}>{add.isPending ? "Saving…" : "Save to library"}</Button>
          {add.error && <p className="text-sm text-terracotta-300">{(add.error as Error).message}</p>}
        </div>
      </form>
    </Card>
  );
}
