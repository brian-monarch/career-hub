import { useState, type FormEvent } from "react";
import { detectAts } from "@shared/jobs-util";
import { GROUPS, groupCompanies, isSorted, matchesPlace, readPlaces, UNSORTED, writePlaces, type PlaceFilter } from "@shared/watchlist";
import { Button } from "@/platform/ui/Button";
import { Card, Empty, Label, PageHeader } from "@/platform/ui/primitives";
import type { Company } from "@/platform/data/types";
import { useCompanies, useOrganizeCompanies, useSaveCompany, useSuggestCompanies } from "./data";

const ATS_LABEL: Record<string, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday", other: "Job sites" };

const FILTERS: { key: PlaceFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "local", label: "Twin Cities" },
  { key: "remote", label: "Remote" },
];

const OPEN_KEY = "watchlist-open-groups";

/** Which groups are expanded, remembered on this device. */
function loadOpen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function WatchlistPage() {
  const { data: companies = [], isLoading } = useCompanies();
  const watch = companies.filter((c) => c.watchlist && c.origin !== "suggested");
  const suggested = companies.filter((c) => c.watchlist && c.origin === "suggested");
  const suggest = useSuggestCompanies();
  const [bulk, setBulk] = useState("");
  const save = useSaveCompany();
  const [moved, setMoved] = useState<Company | null>(null);
  const undo = useSaveCompany();
  const organize = useOrganizeCompanies();
  const [filter, setFilter] = useState<PlaceFilter>("all");
  const [open, setOpenState] = useState<string[]>(loadOpen);
  const groups = groupCompanies(watch.filter((c) => matchesPlace(c.location_policy, filter)));
  const unsorted = [...watch, ...suggested].filter((c) => !isSorted(c)).length;
  const allOpen = groups.length > 0 && groups.every((g) => open.includes(g.name));

  function setOpen(next: string[]) {
    setOpenState(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* private browsing: just not remembered */
    }
  }

  async function addBulk(e: FormEvent) {
    e.preventDefault();
    const names = bulk.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const name of names) {
      const existing = companies.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        // Typing a suggested company's name counts as adding it, so it leaves Suggested too.
        if (!existing.watchlist || existing.origin === "suggested") {
          await save.mutateAsync({ id: existing.id, name: existing.name, watchlist: true, origin: "manual" });
        }
      } else await save.mutateAsync({ name, watchlist: true });
    }
    setBulk("");
    organize.mutate();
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
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Filter by location" className="flex flex-wrap gap-2">
                  {FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      aria-pressed={filter === f.key}
                      onClick={() => setFilter(f.key)}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs transition-colors ${filter === f.key ? "border-sage-400 bg-sage-400/15 text-sage-300" : "border-stone-700 text-stone-400 hover:border-stone-500 hover:text-stone-200"}`}
                    >
                      {f.label} <span className="font-mono">{watch.filter((c) => matchesPlace(c.location_policy, f.key)).length}</span>
                    </button>
                  ))}
                </div>
                {groups.length > 0 && (
                  <Button variant="ghost" className="ml-auto px-2 py-1 text-xs" onClick={() => setOpen(allOpen ? [] : groups.map((g) => g.name))}>
                    {allOpen ? "Collapse all" : "Expand all"}
                  </Button>
                )}
              </div>
              {(unsorted > 0 || organize.isPending) && (
                <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-stone-400">
                  <span>
                    {organize.isPending ? "Sorting new companies into groups…" : `${unsorted} ${unsorted === 1 ? "company needs" : "companies need"} a group or location tags.`}
                  </span>
                  {!organize.isPending && <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => organize.mutate()}>Sort now</Button>}
                </div>
              )}
              {organize.error && <p className="text-sm text-terracotta-300">Couldn&apos;t sort: {(organize.error as Error).message}</p>}
              {groups.length === 0 && <p className="text-sm text-stone-400">No companies with this tag yet.</p>}
              {groups.map((g) => (
                <CompanyGroup
                  key={g.name}
                  name={g.name}
                  companies={g.companies}
                  open={open.includes(g.name)}
                  onToggle={() => setOpen(open.includes(g.name) ? open.filter((n) => n !== g.name) : [...open, g.name])}
                />
              ))}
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
          {(suggested.length > 0 || moved) && (
            <div className="space-y-3 pt-4">
              <p className="eyebrow">Suggested · {suggested.length}</p>
              <p className="-mt-1 text-xs text-stone-500">
                Similar to your list on culture, reputation, location and role fit. Refreshed weekly; only companies with a job board we can scan are added.
                Add the ones you like to your watchlist. Remove any that miss and they won&apos;t be suggested again.
              </p>
              {moved && (
                <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-sage-300">
                  <span>{moved.name} is now in your watchlist{moved.segment ? ` under ${moved.segment}` : ""}.</span>
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    disabled={undo.isPending}
                    onClick={() => undo.mutate({ id: moved.id, name: moved.name, origin: "suggested" }, { onSuccess: () => setMoved(null) })}
                  >
                    Undo
                  </Button>
                  {undo.error && <span className="text-terracotta-300">Couldn&apos;t undo: {(undo.error as Error).message}</span>}
                </div>
              )}
              {suggested.map((c) => <CompanyRow key={c.id} company={c} onMoved={setMoved} />)}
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

function CompanyGroup({ name, companies, open, onToggle }: { name: string; companies: Company[]; open: boolean; onToggle: () => void }) {
  const id = `group-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className="card flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:border-stone-500"
        >
          <svg aria-hidden="true" viewBox="0 0 12 12" className={`h-3 w-3 shrink-0 text-stone-500 transition-transform ${open ? "rotate-90" : ""}`}>
            <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className={`shrink-0 font-medium ${name === UNSORTED ? "text-brass-300" : "text-stone-100"}`}>{name}</span>
          <span className="shrink-0 rounded-full bg-navy-800 px-2 py-0.5 font-mono text-xs text-stone-300">{companies.length}</span>
          {!open && <span className="hidden min-w-0 truncate text-xs text-stone-500 sm:block">{companies.map((c) => c.name).join(", ")}</span>}
        </button>
      </h2>
      <div id={id} hidden={!open} className="mt-2 space-y-2 border-l border-stone-700 pl-3 sm:ml-5">
        {open && companies.map((c) => <CompanyRow key={c.id} company={c} />)}
      </div>
    </section>
  );
}

function PlaceTags({ policy }: { policy: string | null }) {
  const places = readPlaces(policy);
  if (!places) return null;
  const tag = "rounded border px-1.5 py-0.5 text-[11px]";
  return (
    <>
      {places.local && <span className={`${tag} border-terracotta-600 text-terracotta-300`} title="Headquarters or a corporate office in the Twin Cities">Twin Cities</span>}
      {places.remote && <span className={`${tag} border-steel-300/50 text-steel-300`} title="Hires for some fully remote US roles. Check each posting.">Remote</span>}
      {!places.local && !places.remote && (
        <span className={`${tag} border-stone-700 text-stone-500`} title="No Twin Cities office or regular US remote hiring found">Office elsewhere</span>
      )}
    </>
  );
}

function CompanyRow({ company, onMoved }: { company: Company; onMoved?: (c: Company) => void }) {
  const save = useSaveCompany();
  const [url, setUrl] = useState(company.careers_url ?? "");
  const [editing, setEditing] = useState(false);
  const detected = url ? detectAts(url) : null;
  const places = readPlaces(company.location_policy) ?? { local: false, remote: false };

  /** Moving a company to another group or changing a tag saves right away. */
  const file = (patch: Partial<Company>) => save.mutate({ id: company.id, name: company.name, ...patch });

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
        <PlaceTags policy={company.location_policy} />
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
          {company.origin === "suggested" && (
            <Button
              variant="secondary"
              className="px-2 py-1 text-xs"
              disabled={save.isPending}
              onClick={async () => {
                // The page unmounts this row once the list refreshes, so report the move from here, not a mutate callback.
                try {
                  await save.mutateAsync({ id: company.id, name: company.name, watchlist: true, origin: "manual" });
                  onMoved?.(company);
                } catch {
                  /* shown below the row */
                }
              }}
            >
              Add to watchlist
            </Button>
          )}
          {!editing && <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEditing(true)}>Edit</Button>}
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
      {save.error && <p className="mt-2 text-xs text-terracotta-300">Couldn&apos;t save: {(save.error as Error).message}</p>}
      {editing && (
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 text-sm text-stone-300">
            <select
              aria-label="Group"
              className="field w-auto text-sm"
              value={(GROUPS as readonly string[]).includes(company.segment ?? "") ? company.segment! : ""}
              disabled={save.isPending}
              onChange={(e) => file({ segment: e.target.value })}
            >
              <option value="" disabled>Choose a group</option>
              {GROUPS.map((g) => <option key={g}>{g}</option>)}
            </select>
            {([["local", "Twin Cities"], ["remote", "Remote"]] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--color-sage-400)]"
                  checked={places[key]}
                  disabled={save.isPending}
                  onChange={(e) => file({ location_policy: writePlaces({ ...places, [key]: e.target.checked }) })}
                />
                {label}
              </label>
            ))}
          </div>
          <input
            aria-label="Careers page URL"
            className="field min-w-48 flex-1 text-sm"
            placeholder="Careers page URL, e.g. https://company.wd5.myworkdayjobs.com/Careers"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button variant="secondary" onClick={saveUrl} disabled={save.isPending}>Save careers page</Button>
          <Button variant="ghost" onClick={() => { setUrl(company.careers_url ?? ""); setEditing(false); }}>Close</Button>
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
