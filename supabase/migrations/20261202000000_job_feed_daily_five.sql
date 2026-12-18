-- Career Hub: job feed v2.
-- More sources (job-site APIs, suggested similar companies), and a daily cap:
-- new roles are held back, triaged and scored, and only the best few per day
-- are released into the review queue.

-- ── Held-back roles ────────────────────────────────────────────────────────────
alter table public.job_matches drop constraint if exists job_matches_status_check;
alter table public.job_matches
  add constraint job_matches_status_check check (status in ('held', 'new', 'promoted', 'dismissed')),
  add column if not exists triage_score smallint check (triage_score between 1 and 10),
  add column if not exists released_at timestamptz,
  add column if not exists via text;       -- the job site a listing came from, e.g. LinkedIn

create index if not exists job_matches_held_idx on public.job_matches (user_id, status, fit_score desc nulls last, triage_score desc nulls last);

-- How many new roles a day go into the review queue, and the lowest fit score that qualifies.
alter table public.search_profile
  add column if not exists daily_new_limit smallint not null default 5 check (daily_new_limit between 1 and 25),
  add column if not exists release_min_score smallint not null default 6 check (release_min_score between 1 and 10);

-- ── Suggested companies ────────────────────────────────────────────────────────
alter table public.companies
  add column if not exists origin text not null default 'manual' check (origin in ('manual', 'suggested')),
  add column if not exists suggest_reason text,
  add column if not exists suggested_at timestamptz;

-- ── Run log ────────────────────────────────────────────────────────────────────
alter table public.feed_runs
  add column if not exists triaged int not null default 0,
  add column if not exists released int not null default 0,
  add column if not exists sources jsonb not null default '{}';   -- roles found per source

-- ── Ingest ─────────────────────────────────────────────────────────────────────
-- Same as before, plus: new roles land as p_status ('held' by default), and when a
-- duplicate arrives with a fuller description than the copy we have, the copy is filled in.
drop function if exists public.ch_ingest_matches(uuid, jsonb, int);
create or replace function public.ch_ingest_matches(p_user uuid, p_rows jsonb, p_max_age_days int default 21, p_status text default 'held')
returns jsonb
language plpgsql as $$
declare
  r jsonb;
  v_posted timestamptz;
  v_src text;
  v_dk text;
  v_desc text;
  v_added int := 0;
  v_dupes int := 0;
  v_old int := 0;
  v_filled int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_posted := nullif(r->>'posted_at', '')::timestamptz;
    if v_posted is not null and v_posted < now() - make_interval(days => p_max_age_days) then
      v_old := v_old + 1;
      continue;
    end if;
    v_dk := 'dk:' || public.ch_job_key(r->>'company_name', r->>'title');
    v_src := case when r->>'external_id' is not null then 'src:' || (r->>'source') || ':' || (r->>'external_id') end;
    v_desc := r->>'description';
    if exists (select 1 from public.job_seen s where s.user_id = p_user and s.key in (v_dk, v_src)) then
      v_dupes := v_dupes + 1;
      if length(coalesce(v_desc, '')) >= 200 then
        update public.job_matches m
           set description = v_desc,
               url = coalesce(m.url, r->>'url'),
               comp_min = coalesce(m.comp_min, nullif(r->>'comp_min', '')::numeric::int),
               comp_max = coalesce(m.comp_max, nullif(r->>'comp_max', '')::numeric::int),
               fit_score = null, fit_summary = null, fit_detail = null, triage_score = null
         where m.user_id = p_user
           and 'dk:' || m.dedupe_key = v_dk
           and m.status in ('held', 'new')
           and length(coalesce(m.description, '')) < 200;
        if found then v_filled := v_filled + 1; end if;
      end if;
      continue;
    end if;
    insert into public.job_matches (user_id, company_id, company_name, source, via, external_id, title, url, location, posted_at, description, comp_min, comp_max, status)
    values (
      p_user,
      nullif(r->>'company_id', '')::uuid,
      r->>'company_name',
      r->>'source',
      r->>'via',
      r->>'external_id',
      r->>'title',
      r->>'url',
      r->>'location',
      v_posted,
      v_desc,
      nullif(r->>'comp_min', '')::numeric::int,
      nullif(r->>'comp_max', '')::numeric::int,
      p_status
    )
    on conflict (user_id, source, external_id) do nothing;
    if found then v_added := v_added + 1; else v_dupes := v_dupes + 1; end if;
  end loop;
  return jsonb_build_object('added', v_added, 'duplicates', v_dupes, 'too_old', v_old, 'filled', v_filled);
end $$;
