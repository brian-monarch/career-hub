import { useState, type FormEvent } from "react";
import { detectAts } from "@shared/jobs-util";
import { Button } from "@/platform/ui/Button";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import type { Company } from "@/platform/data/types";
import { useCompanies, useSaveCompany, useSuggestCompanies } from "./data";

const ATS_LABEL: Record<string, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday", other: "Job sites" };

export function WatchlistPage() {
  const { data: companies = [], isLoading } = useCompanies();
  const watch = companies.filter((c) => c.watchlist && c.origin !== "suggested");
  const suggested = companies.filter((c) => c.watchlist && c.origin === "suggested");
  const suggest = useSuggestCompanies();
  const [bulk, setBulk] = useState("");
  const save = useSaveCompany();

  async function addBulk(e: FormEvent) {
    e.preventDefault();
    const names = bulk.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const name of names) {
      const existing = companies.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        if (!existing.watchlist) await save.mutateAsync({ id: existing.id, name: existing.name, watchlist: true });
      } else await save.mutateAsync({ name, watchlist: true });
    }
    setBulk("");
  }

  const scannable = [...watch, ...suggested].filter((c) => c.ats && c.ats !== "other").length;

  return (
    <>
      <PageHeader eyebrow="Search" title="Watchlist">
        <Button variant="secondary" onClick={() => suggest.mutate()} disabled={suggest.isPending || watch.length === 0}>
          {suggest.isPending ? "Finding companies… (1-3 min)" : "Find similar companies"}
        </Button>
      </PageHeader>
      <p className="-mt-4 mb-6 max-w-2xl text-sm text-stone-400">
        Companies you want to work for. Add each one's careers page: Greenhouse, Lever, Ashby and Workday boards are scanned
        directly every day. Every other company is searched by name on the job sites (Google for Jobs, which carries LinkedIn and
        Indeed), two a day in rotation.
      </p>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-3">
          {isLoading ? null : watch.length === 0 ? (
            <Empty title="No companies yet">Add a few on the right, one per line.</Empty>
          ) : (
            <>
              <p className="eyebrow">
                {watch.length + suggested.length} companies · {scannable} job boards scanned daily · {watch.length + suggested.length - scannable} searched on job sites
              </p>
              {watch.map((c) => <CompanyRow key={c.id} company={c} />)}
            </>
          )}
          {suggest.data && (
            <p className="text-sm text-stone-400">
              {suggest.data.added.length
                ? `Added ${suggest.data.added.length} similar ${suggest.data.added.length === 1 ? "company" : "companies"}.`
                : "No new companies this time."}
              {suggest.data.unverified.length > 0 && ` Skipped ${suggest.data.unverified.length} whose job board couldn't be verified (${suggest.data.unverified.slice(0, 6).join(", ")}${suggest.data.unverified.length > 6 ? "…" : ""}).`}
            </p>
          )}
          {suggest.error && <p className="text-sm text-terracotta-300">{(suggest.error as Error).message}</p>}
          {suggested.length > 0 && (
            <div className="space-y-3 pt-4">
              <p className="eyebrow">Suggested · {suggested.length}</p>
              <p className="-mt-1 text-xs text-stone-500">
                Similar to your list on culture, reputation, location and role fit. Refreshed weekly; only companies with a job board we can scan are added.
                Remove any that miss and they won&apos;t be suggested again.
              </p>
              {suggested.map((c) => <CompanyRow key={c.id} company={c} />)}
            </div>
          )}
        </div>
        <Card className="h-fit">
          <form onSubmit={addBulk} className="space-y-3">
            <Label htmlFor="bulk">Add companies (one per line)</Label>
            <textarea id="bulk" className="field text-sm" rows={8} placeholder={"Acme Corp\nExample Labs\nSample Co"} value={bulk} onChange={(e) => setBulk(e.target.value)} />
            <Button type="submit" className="w-full" disabled={!bulk.trim() || save.isPending}>Add to watchlist</Button>
          </form>
        </Card>
      </div>
    </>
  );
}

function CompanyRow({ company }: { company: Company }) {
  const save = useSaveCompany();
  const [url, setUrl] = useState(company.careers_url ?? "");
  const [editing, setEditing] = useState(false);
  const detected = url ? detectAts(url) : null;

  async function saveUrl() {
    await save.mutateAsync({
      id: company.id,
      name: company.name,
      careers_url: url || null,
      ats: url ? (detected?.ats ?? "other") : null,
      ats_config: detected?.ats_config ?? null,
    });
    setEditing(false);
  }

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-stone-100">{company.name}</span>
        {company.ats && company.ats !== "other" ? (
          <span className="rounded border border-sage-600 px-1.5 py-0.5 text-[11px] text-sage-300">{ATS_LABEL[company.ats]}</span>
        ) : (
          <span className="rounded border border-stone-700 px-1.5 py-0.5 text-[11px] text-stone-400" title="No job board we can read directly, so it is searched by name on the job sites">
            Job sites
          </span>
        )}
        {company.origin === "suggested" && <span className="rounded border border-brass-300/50 px-1.5 py-0.5 text-[11px] text-brass-300">Suggested</span>}
        {company.last_scanned_at && <span className="text-xs text-stone-500">scanned {new Date(company.last_scanned_at).toLocaleDateString()}</span>}
        <div className="ml-auto flex gap-1">
          {!editing && <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(true)}>{company.careers_url ? "Edit" : "Add careers page"}</Button>}
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs"
            onClick={() => save.mutate({ id: company.id, name: company.name, watchlist: false })}
          >
            Remove
          </Button>
        </div>
      </div>
      {company.suggest_reason && <p className="mt-2 text-xs text-stone-400">{company.suggest_reason}</p>}
      {editing && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            className="field flex-1 text-sm"
            placeholder="Careers page URL, e.g. https://company.wd5.myworkdayjobs.com/Careers"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button variant="secondary" onClick={saveUrl} disabled={save.isPending}>Save</Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          {url && (
            <p className={`w-full text-xs ${detected ? "text-sage-300" : "text-stone-500"}`}>
              {detected ? `${ATS_LABEL[detected.ats]} board detected. It will be scanned.` : "Not a board we can read directly. It will be searched by name on the job sites instead."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
