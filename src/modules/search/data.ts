import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";
import { callApi } from "@/platform/data/api";
import type { Company, FeedRun, JobMatch, Posting, SearchProfileRow, Stage } from "@/platform/data/types";
import type { Fit, ScoreResponse, SearchProfile } from "@shared/jobs";
import type { JobLinkResponse, LinkedPosting } from "@shared/job-link";
import { keepPay, listedPay, reasonTunesScoring } from "@shared/jobs-util";

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

async function userId() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Not signed in.");
  return data.session.user.id;
}

/* ───────────── Search profile ───────────── */

export const EMPTY_PROFILE: SearchProfileRow = {
  headline: "",
  target_titles: [],
  target_levels: [],
  domains: [],
  locations: [],
  remote_ok: true,
  max_travel_pct: null,
  comp_floor_ideal: null,
  comp_floor_good: null,
  must_haves: "",
  deal_breakers: "",
  boosts: "",
  daily_new_limit: 5,
  release_min_score: 6,
};

export function useProfile() {
  return useQuery({
    queryKey: ["search_profile"],
    queryFn: async () => unwrap<SearchProfileRow | null>(await supabase.from("search_profile").select("*").maybeSingle()),
  });
}

export function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: SearchProfileRow) =>
      unwrap(await supabase.from("search_profile").upsert({ ...p, user_id: await userId() }).select().single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["search_profile"] }),
  });
}

export function profileComplete(p: SearchProfileRow | null | undefined): p is SearchProfileRow {
  return Boolean(p && p.target_titles.length && p.locations.length);
}

/* ───────────── Companies / watchlist ───────────── */

export function useCompanies() {
  return useQuery({
    queryKey: ["companies"],
    queryFn: async () => unwrap<Company[]>(await supabase.from("companies").select("*").order("name")),
  });
}

export function useSaveCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...c }: Partial<Company> & { name: string }) => {
      const q = id ? supabase.from("companies").update(c).eq("id", id) : supabase.from("companies").insert(c);
      return unwrap(await q.select().single());
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

export function useDeleteCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from("companies").delete().eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

/* ───────────── Matches (inbox) ───────────── */

/** Every job_matches column a list needs, without the (large) description. */
const LIST_COLS =
  "id, company_id, company_name, source, external_id, title, url, location, posted_at, comp_min, comp_max, fit_score, fit_summary, fit_detail, status, triage_score, released_at, via, dismiss_reason, posting_id, found_at, description_len";

/** Lists roles without descriptions. Before the 2026-12-19 migration adds description_len, falls back to every column. */
async function listMatches(build: (cols: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<JobMatch[]> {
  const res = await build(LIST_COLS);
  if (res.error?.message.includes("description_len")) return unwrap<JobMatch[]>((await build("*")) as { data: JobMatch[] | null; error: { message: string } | null });
  return unwrap<JobMatch[]>(res as { data: JobMatch[] | null; error: { message: string } | null });
}

/** A role's full description, loaded when it's needed (scoring, adding to the pipeline). Empty means the feed looked and found none. */
export async function loadDescription(m: Pick<JobMatch, "id" | "description">): Promise<string | null> {
  if (m.description !== undefined) return m.description || null;
  const row = unwrap<{ description: string | null }>(await supabase.from("job_matches").select("description").eq("id", m.id).single());
  return row.description || null;
}

export const descriptionLength = (m: Pick<JobMatch, "description" | "description_len">) => m.description_len ?? m.description?.length ?? 0;

export function useMatches() {
  return useQuery({
    queryKey: ["job_matches"],
    queryFn: () =>
      listMatches((cols) =>
        supabase
          .from("job_matches")
          .select(cols)
          .neq("status", "held")
          .order("fit_score", { ascending: false, nullsFirst: false })
          .order("found_at", { ascending: false })
          .limit(500),
      ),
  });
}

/** Recent passes and why, kept even after the role itself is cleaned up, so scoring learns his taste. */
async function recentDismissals() {
  const { data } = await supabase
    .from("job_seen")
    .select("title, company_name, dismiss_reason")
    .not("dismissed_at", "is", null)
    .order("dismissed_at", { ascending: false })
    .limit(30);
  return (data ?? [])
    .filter((d) => reasonTunesScoring(d.dismiss_reason as string | null))
    .slice(0, 20)
    .map((d) => ({ title: (d.title as string) ?? "", company: (d.company_name as string) ?? "", reason: (d.dismiss_reason as string | null) ?? null }));
}

async function scoreMatch(profile: SearchProfile, m: Pick<JobMatch, "id" | "title" | "company_name" | "url" | "location" | "comp_min" | "comp_max" | "fit_detail" | "description">) {
  const description = await loadDescription(m);
  if (!description || description.length < 40) return null;
  // On a rescore, pay the last score read from the description isn't the job board's: read it fresh.
  const read = (m.fit_detail as Fit | null)?.parsed;
  const listed = read?.comp_min != null || read?.comp_max != null ? {} : m;
  const res = await callApi<ScoreResponse>("/api/jobs-score", {
    profile,
    dismissals: await recentDismissals(),
    posting: { title: m.title, company: m.company_name, url: m.url ?? undefined, location: m.location ?? undefined, pay: listedPay(listed), description: description.slice(0, 60000) },
  });
  const f = res.fit;
  unwrap(
    await supabase
      .from("job_matches")
      .update({
        fit_score: f.fit_score,
        fit_summary: f.headline,
        fit_detail: f,
        ...keepPay(f.parsed, listed),
      })
      .eq("id", m.id),
  );
  return f;
}

/* ───────────── Automated feed ───────────── */

export type FeedRunResult = Pick<
  FeedRun,
  "companies_scanned" | "found" | "added" | "duplicates" | "too_old" | "scored" | "triaged" | "released" | "pruned" | "sources" | "errors"
>;

/** Roles found but not released yet: they compete for tomorrow's slots until they are 21 days old. */
export function useHeld(enabled: boolean) {
  return useQuery({
    queryKey: ["job_matches", "held"],
    enabled,
    queryFn: () =>
      listMatches((cols) =>
        supabase
          .from("job_matches")
          .select(cols)
          .eq("status", "held")
          .order("fit_score", { ascending: false, nullsFirst: false })
          .order("triage_score", { ascending: false, nullsFirst: false })
          .limit(200),
      ),
  });
}

export type SuggestResult = { proposed: number; added: { name: string; reason: string }[]; unverified: string[] };

/** Asks for companies similar to the watchlist; only ones with a job board we can scan are added. */
export function useSuggestCompanies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => callApi<SuggestResult>("/api/company-suggest", {}),
    onSettled: () => qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

/** Gives companies without a group or location tags both. */
export function useOrganizeCompanies() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => callApi<{ organized: number; remaining: number }>("/api/company-suggest", { action: "organize" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["companies"] }),
  });
}

/** Runs the same job as the daily schedule: clean up, scan the watchlist, add new roles, score them. */
export function useRunFeed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => callApi<FeedRunResult>("/api/job-feed", {}),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["job_matches"] });
      qc.invalidateQueries({ queryKey: ["feed_runs"] });
      qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useFeedRuns() {
  return useQuery({
    queryKey: ["feed_runs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("feed_runs").select("*").order("started_at", { ascending: false }).limit(5);
      // Before the migration runs the table does not exist; show no history rather than an error.
      return error ? [] : (data as FeedRun[]);
    },
    refetchInterval: 60_000,
  });
}

/** Reads the posting behind a link, or finds it by role and company when the site can't be read. */
export const readJobLink = (url: string, hint: string) => callApi<JobLinkResponse>("/api/job-link", { url, hint });

/** The pipeline role this link was already added as, if any, so adding a link twice doesn't make a duplicate card. */
export async function findInPipeline(url: string): Promise<{ id: string; title: string } | null> {
  const { data } = await supabase
    .from("job_matches")
    .select("title, posting_id")
    .eq("source", "pasted")
    .eq("external_id", url)
    .eq("status", "promoted")
    .not("posting_id", "is", null)
    .limit(1);
  const row = data?.[0];
  return row ? { id: row.posting_id as string, title: row.title as string } : null;
}

export type NewPosting = {
  /** The link he gave (cleaned up), which identifies the role. Null when only text was pasted. */
  link: string | null;
  text: string;
  /** Details already read from the page; missing ones come from the description. */
  found?: LinkedPosting;
  /** What he typed. Only guides the reading of pasted text; the saved title and company come from the posting. */
  typed?: { role?: string; company?: string };
};

/** Scores a posting and adds it to the review queue. Returns the saved role. */
export async function addPosting(profile: SearchProfile, { link, text, found, typed }: NewPosting): Promise<JobMatch> {
  const res = await callApi<ScoreResponse>("/api/jobs-score", {
    profile,
    dismissals: await recentDismissals(),
    posting: {
      url: found?.url ?? link ?? undefined,
      title: (found?.title ?? typed?.role) || undefined,
      company: (found?.company ?? typed?.company) || undefined,
      location: found?.location ?? undefined,
      description: text,
    },
  });
  const f = res.fit;
  return unwrap<JobMatch>(
    await supabase
      .from("job_matches")
      .upsert(
        {
          user_id: await userId(),
          company_name: found?.company ?? f.parsed.company,
          source: "pasted",
          external_id: link ?? `pasted-${crypto.randomUUID()}`,
          title: found?.title ?? f.parsed.title,
          url: found?.url ?? link,
          location: found?.location ?? f.parsed.location,
          description: text,
          comp_min: f.parsed.comp_min,
          comp_max: f.parsed.comp_max,
          fit_score: f.fit_score,
          fit_summary: f.headline,
          fit_detail: f,
          status: "new",
        },
        { onConflict: "user_id,source,external_id" },
      )
      .select()
      .single(),
  );
}

export function useRescore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ profile, match }: { profile: SearchProfile; match: JobMatch }) => scoreMatch(profile, match),
    onSettled: () => qc.invalidateQueries({ queryKey: ["job_matches"] }),
  });
}

export function useDismissMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string | null }) =>
      unwrap(await supabase.from("job_matches").update({ status: "dismissed", dismiss_reason: reason }).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["job_matches"] }),
  });
}

/** Moves a held role into the review queue by hand (does not use a daily slot). */
export function useReleaseMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from("job_matches").update({ status: "new" }).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["job_matches"] }),
  });
}

export function useRestoreMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.from("job_matches").update({ status: "new", dismiss_reason: null }).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["job_matches"] }),
  });
}

/** Moves a match into the pipeline as an Identified posting, creating the company if needed. */
export function usePromoteMatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (m: JobMatch) => {
      let companyId = m.company_id;
      if (!companyId) {
        const existing = unwrap<Company[]>(await supabase.from("companies").select("*").ilike("name", m.company_name).limit(1));
        companyId = existing[0]?.id ?? unwrap<Company>(await supabase.from("companies").insert({ name: m.company_name }).select().single()).id;
      }
      const fit = m.fit_detail as Fit | null;
      const posting = unwrap<Posting>(
        await supabase
          .from("postings")
          .insert({
            company_id: companyId,
            title: m.title,
            level: fit?.parsed.level ?? null,
            url: m.url,
            comp_min: m.comp_min,
            comp_max: m.comp_max,
            location: m.location,
            source: m.source,
            fit_score: m.fit_score,
            fit_rationale: m.fit_summary,
            fit_detail: m.fit_detail,
            description: await loadDescription(m),
            stage: "identified",
          })
          .select()
          .single(),
      );
      unwrap(await supabase.from("job_matches").update({ status: "promoted", posting_id: posting.id }).eq("id", m.id));
      return posting;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["job_matches"] });
      qc.invalidateQueries({ queryKey: ["postings"] });
      qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

/** Takes back an Add: removes the new Identified posting and puts the role back in the review queue. */
export function useUndoPromote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ matchId, postingId }: { matchId: string; postingId: string }) => {
      unwrap(await supabase.from("job_matches").update({ status: "new", posting_id: null }).eq("id", matchId));
      unwrap(await supabase.from("postings").delete().eq("id", postingId).eq("stage", "identified"));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["job_matches"] });
      qc.invalidateQueries({ queryKey: ["postings"] });
    },
  });
}

/* ───────────── Pipeline ───────────── */

export function usePostings() {
  return useQuery({
    queryKey: ["postings"],
    queryFn: async () =>
      unwrap<Posting[]>(await supabase.from("postings").select("*, companies(name)").order("stage_changed_at", { ascending: false })),
  });
}

export function useMovePosting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stage }: { id: string; stage: Stage }) =>
      unwrap(await supabase.from("postings").update({ stage }).eq("id", id)),
    onMutate: async ({ id, stage }) => {
      await qc.cancelQueries({ queryKey: ["postings"] });
      const prev = qc.getQueryData<Posting[]>(["postings"]);
      qc.setQueryData<Posting[]>(["postings"], (ps) =>
        ps?.map((p) => (p.id === id ? { ...p, stage, stage_changed_at: new Date().toISOString() } : p)),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(["postings"], ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: ["postings"] }),
  });
}

export function useUpdatePosting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<Posting> & { id: string }) =>
      unwrap(await supabase.from("postings").update(patch).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["postings"] }),
  });
}

export function useAddPosting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { company: string; title: string; url?: string; stage: Stage }) => {
      const existing = unwrap<Company[]>(await supabase.from("companies").select("*").ilike("name", p.company).limit(1));
      const companyId = existing[0]?.id ?? unwrap<Company>(await supabase.from("companies").insert({ name: p.company }).select().single()).id;
      return unwrap(
        await supabase.from("postings").insert({ company_id: companyId, title: p.title, url: p.url || null, stage: p.stage, source: "manual" }),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["postings"] });
      qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function profileForApi(p: SearchProfileRow): SearchProfile {
  return { ...p, max_travel_pct: p.max_travel_pct ?? null };
}
