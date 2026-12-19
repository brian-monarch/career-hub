-- Career Hub: document library.
-- Keeps every base resume version and every tailored resume / cover letter used for a role,
-- as text (for tailoring) and/or the file actually sent (.docx / .pdf in private Storage).

-- A library entry may be a file with no text, so content becomes optional.
alter table public.documents alter column content drop not null;

alter table public.documents
  add column if not exists label text,                     -- e.g. "Dec 2026", "v2 – shorter"
  add column if not exists notes text,
  add column if not exists source text not null default 'generated'
    check (source in ('generated', 'upload', 'edited')),
  add column if not exists is_current boolean not null default false,  -- base resume in use
  add column if not exists sent_at date,                   -- the version that went out for a role
  add column if not exists company_name text,              -- snapshot, survives the role being deleted
  add column if not exists role_title text,
  add column if not exists group_id uuid,                  -- same document in several formats (.docx + .pdf)
  add column if not exists storage_path text,              -- <user_id>/<uuid>/<file name> in bucket "documents"
  add column if not exists file_name text,
  add column if not exists mime_type text,
  add column if not exists size_bytes integer,
  add column if not exists updated_at timestamptz not null default now();

alter table public.documents drop constraint if exists documents_has_body;
alter table public.documents
  add constraint documents_has_body check (content is not null or storage_path is not null);

-- Deleting a role from the pipeline must not delete what was sent for it.
alter table public.documents drop constraint if exists documents_posting_id_fkey;
alter table public.documents
  add constraint documents_posting_id_fkey foreign key (posting_id) references public.postings on delete set null;

-- Backfill the snapshot for existing tailored documents.
update public.documents d
set company_name = c.name, role_title = p.title
from public.postings p left join public.companies c on c.id = p.company_id
where d.posting_id = p.id and d.company_name is null;

-- Until now the newest base resume was the one in use.
update public.documents set is_current = true
where id = (select id from public.documents where kind = 'base_resume' order by created_at desc limit 1);

-- At most one current base resume per user.
create unique index if not exists documents_one_current_base
  on public.documents (user_id) where kind = 'base_resume' and is_current;

drop trigger if exists documents_touch on public.documents;
create trigger documents_touch before update on public.documents
  for each row execute function public.ch_touch_updated_at();

-- ───────────── Storage: private bucket, each user reads and writes only their own folder ─────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'text/plain',
    'text/markdown'
  ]
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "documents: owner reads" on storage.objects;
drop policy if exists "documents: owner writes" on storage.objects;
drop policy if exists "documents: owner updates" on storage.objects;
drop policy if exists "documents: owner deletes" on storage.objects;

create policy "documents: owner reads" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents: owner writes" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents: owner updates" on storage.objects for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "documents: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
