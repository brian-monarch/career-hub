-- Career Hub: lock down database helper functions (2026-12-19).
-- Run once in Supabase > SQL Editor. Safe to re-run.
--
-- Postgres lets every role execute a new function by default, so the browser could call these
-- helpers through the API. Row-level security already blocks cross-user writes (they run with the
-- caller's permissions), but only the server jobs need them, so take browser access away.

do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('ch_ingest_matches', 'ch_prune_stale_matches', 'ch_enable_owner_rls')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Lets the Discover list skip full job descriptions (up to 60,000 characters each) and still know
-- whether a role has enough text to score. The app falls back to loading descriptions until this runs.
alter table public.job_matches
  add column if not exists description_len integer generated always as (coalesce(length(description), 0)) stored;
