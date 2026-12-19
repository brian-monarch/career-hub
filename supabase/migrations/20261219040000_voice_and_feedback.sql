-- Career Hub: write in his voice, and revise tailored documents from feedback.
-- Run once in Supabase > SQL Editor.

-- His voice: a short guide (how he writes, what to avoid, where to push him) and excerpts of his
-- own writing. Both are sent with every tailoring request. Kept per user, never in the repo.
alter table public.search_profile
  add column if not exists voice_guide text,
  add column if not exists voice_samples text;

-- Revisions: each revised resume or cover letter is a new row that points at the version it came
-- from and keeps the feedback that produced it.
alter table public.documents
  add column if not exists parent_id uuid references public.documents on delete set null,
  add column if not exists feedback text;

create index if not exists documents_parent_idx on public.documents (parent_id);
