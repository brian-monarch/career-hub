-- Career Hub: positioning brief that every draft and review is written against.
-- Run once in Supabase > SQL Editor.

-- His lane (target role and company), spike, ranked public-safe proof points, risks a reader
-- will see and how to answer them, and wording limits ("never write the investment size").
-- Kept per user, never in the repo, which is public.
alter table public.search_profile
  add column if not exists positioning text;
