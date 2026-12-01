-- Career Hub: automated job feed.
-- A scheduled run scans the watchlist, adds only roles never seen before (across
-- sources and reposts), scores them, and deletes unpromoted roles older than 21 days.

-- ── Duplicate key ──────────────────────────────────────────────────────────────
-- Same company + same title (ignoring "(Remote)", "Sr." vs "Senior", punctuation)
-- is treated as the same role, whichever board or alert it came from.
create or replace function public.ch_job_key(company text, title text) returns text
language sql immutable as $$
  select
    trim(regexp_replace(
      regexp_replace(
        regexp_replace(lower(coalesce(company, '')), '[^a-z0-9 ]+', ' ', 'g'),
        '\m(the|inc|llc|ltd|corp|corporation|co|company|plc)\M', '', 'g'),
      '\s+', ' ', 'g'))
    || '|' ||
    trim(regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(lower(coalesce(title, '')),
                '\([^)]*\m(remote|hybrid|on ?-?site|usa?|united states|us only)\M[^)]*\)', '', 'g'),
              '\s[-–—|,]\s*(remote|hybrid|us remote|remote us|remote usa|united states)\s*$', '', 'g'),
            '\msr\M\.?', 'senior', 'g'),
          '&', ' and ', 'g'),
        '[^a-z0-9 ]+', ' ', 'g'),
      '\s+', ' ', 'g'))
$$;

alter table public.job_matches
  add column if not exists dedupe_key text generated always as (public.ch_job_key(company_name, title)) stored;
create index if not exists job_matches_dedupe_idx on public.job_matches (user_id, dedupe_key);
create index if not exists job_matches_age_idx on public.job_matches (user_id, status, found_at);

-- ── Seen roles ─────────────────────────────────────────────────────────────────
-- Remembers every role ever added (by source id and by duplicate key), so a role
-- deleted after 21 days, dismissed, or already in the pipeline never comes back.
-- Also keeps dismiss reasons after the role itself is deleted, so scoring keeps learning.
create table if not exists public.job_seen (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,                  -- 'src:<source>:<external_id>' or 'dk:<dedupe_key>'
  company_name text,
  title text,
  dismiss_reason text,
  dismissed_at timestamptz,
  first_seen_at timestamptz not null default now(),
  primary key (user_id, key)
);
select public.ch_enable_owner_rls('public.job_seen');
create index if not exists job_seen_dismissed_idx on public.job_seen (user_id, dismissed_at desc) where dismissed_at is not null;

create or replace function public.ch_job_seen_on_match() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into public.job_seen (user_id, key, company_name, title)
    values (new.user_id, 'dk:' || new.dedupe_key, new.company_name, new.title)
    on conflict do nothing;
    if new.external_id is not null then
      insert into public.job_seen (user_id, key, company_name, title)
      values (new.user_id, 'src:' || new.source || ':' || new.external_id, new.company_name, new.title)
      on conflict do nothing;
    end if;
  elsif new.status is distinct from old.status or new.dismiss_reason is distinct from old.dismiss_reason then
    update public.job_seen
       set dismiss_reason = case when new.status = 'dismissed' then coalesce(new.dismiss_reason, 'No reason') end,
           dismissed_at   = case when new.status = 'dismissed' then now() end
     where user_id = new.user_id and key = 'dk:' || new.dedupe_key;
  end if;
  return new;
end $$;

drop trigger if exists job_matches_seen on public.job_matches;
create trigger job_matches_seen after insert or update on public.job_matches
  for each row execute function public.ch_job_seen_on_match();

-- Roles added to the pipeline by hand count as seen too.
create or replace function public.ch_job_seen_on_posting() returns trigger
language plpgsql as $$
begin
  insert into public.job_seen (user_id, key, company_name, title)
  select new.user_id, 'dk:' || public.ch_job_key(c.name, new.title), c.name, new.title
    from public.companies c where c.id = new.company_id
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists postings_seen on public.postings;
create trigger postings_seen after insert on public.postings
  for each row execute function public.ch_job_seen_on_posting();

-- Backfill from what is already in the app.
insert into public.job_seen (user_id, key, company_name, title, dismiss_reason, dismissed_at)
select user_id, 'dk:' || dedupe_key, company_name, title,
       case when status = 'dismissed' then coalesce(dismiss_reason, 'No reason') end,
       case when status = 'dismissed' then found_at end
  from public.job_matches
on conflict do nothing;
insert into public.job_seen (user_id, key, company_name, title)
select user_id, 'src:' || source || ':' || external_id, company_name, title
  from public.job_matches where external_id is not null
on conflict do nothing;
insert into public.job_seen (user_id, key, company_name, title)
select p.user_id, 'dk:' || public.ch_job_key(c.name, p.title), c.name, p.title
  from public.postings p join public.companies c on c.id = p.company_id
on conflict do nothing;

-- ── Ingest ─────────────────────────────────────────────────────────────────────
-- Adds roles that are new and under p_max_age_days old. Returns counts.
create or replace function public.ch_ingest_matches(p_user uuid, p_rows jsonb, p_max_age_days int default 21)
returns jsonb
language plpgsql as $$
declare
  r jsonb;
  v_posted timestamptz;
  v_src text;
  v_dk text;
  v_added int := 0;
  v_dupes int := 0;
  v_old int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    v_posted := nullif(r->>'posted_at', '')::timestamptz;
    if v_posted is not null and v_posted < now() - make_interval(days => p_max_age_days) then
      v_old := v_old + 1;
      continue;
    end if;
    v_dk := 'dk:' || public.ch_job_key(r->>'company_name', r->>'title');
    v_src := case when r->>'external_id' is not null then 'src:' || (r->>'source') || ':' || (r->>'external_id') end;
    if exists (select 1 from public.job_seen s where s.user_id = p_user and s.key in (v_dk, v_src)) then
      v_dupes := v_dupes + 1;
      continue;
    end if;
    insert into public.job_matches (user_id, company_id, company_name, source, external_id, title, url, location, posted_at, description, comp_min, comp_max)
    values (
      p_user,
      nullif(r->>'company_id', '')::uuid,
      r->>'company_name',
      r->>'source',
      r->>'external_id',
      r->>'title',
      r->>'url',
      r->>'location',
      v_posted,
      r->>'description',
      nullif(r->>'comp_min', '')::numeric::int,
      nullif(r->>'comp_max', '')::numeric::int
    )
    on conflict (user_id, source, external_id) do nothing;
    if found then v_added := v_added + 1; else v_dupes := v_dupes + 1; end if;
  end loop;
  return jsonb_build_object('added', v_added, 'duplicates', v_dupes, 'too_old', v_old);
end $$;

-- ── Cleanup ────────────────────────────────────────────────────────────────────
-- Deletes roles older than p_days (by posting date, else the date found) that were
-- not added to the pipeline. Their seen keys stay, so they do not come back.
create or replace function public.ch_prune_stale_matches(p_user uuid, p_days int default 21)
returns int
language plpgsql as $$
declare v_count int;
begin
  delete from public.job_matches
   where user_id = p_user
     and status <> 'promoted'
     and coalesce(posted_at, found_at) < now() - make_interval(days => p_days);
  get diagnostics v_count = row_count;
  -- Seen keys only need to outlive a role's time on the boards.
  delete from public.job_seen
   where user_id = p_user and first_seen_at < now() - interval '180 days' and dismissed_at is null;
  return v_count;
end $$;

-- ── Run log ────────────────────────────────────────────────────────────────────
create table if not exists public.feed_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  trigger text not null check (trigger in ('schedule', 'manual')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  companies_scanned int not null default 0,
  found int not null default 0,          -- product-leadership roles on the boards
  added int not null default 0,          -- new to you
  duplicates int not null default 0,
  too_old int not null default 0,
  scored int not null default 0,
  pruned int not null default 0,
  errors jsonb not null default '[]'
);
select public.ch_enable_owner_rls('public.feed_runs');
create index if not exists feed_runs_recent_idx on public.feed_runs (user_id, started_at desc);
