-- Career Hub: executive interview playbook (stories in the executive arc, 1-10 coach rubric, private coaching notes).
-- Run once in Supabase > SQL Editor. Safe to re-run.

-- Stories: the executive arc. Existing columns keep their meaning:
--   situation = stakes and context, action = how I aligned the org / led through others,
--   result = outcome, metrics = numbers, my_decision = the call that was mine. task is kept but no longer shown.
alter table public.stories
  add column if not exists headline text,
  add column if not exists tradeoffs text,
  add column if not exists reflection text,
  add column if not exists archetypes text[] not null default '{}',
  add column if not exists script text,
  add column if not exists probes jsonb,
  add column if not exists level_read text;

-- Coach feedback: rubric v2 scores 1-10. v1 rows keep their 1-5 columns.
alter table public.feedback
  add column if not exists rubric_version smallint not null default 1,
  add column if not exists s2_leveling smallint check (s2_leveling between 1 and 10),
  add column if not exists s2_structure smallint check (s2_structure between 1 and 10),
  add column if not exists s2_rigor smallint check (s2_rigor between 1 and 10),
  add column if not exists s2_ownership smallint check (s2_ownership between 1 and 10),
  add column if not exists s2_presence smallint check (s2_presence between 1 and 10),
  add column if not exists verdict text,
  add column if not exists level_read text;

-- His story bank map, known delivery habits and spoken-only limits. Private; never in the repo, which is public.
alter table public.search_profile
  add column if not exists coach_notes text;
