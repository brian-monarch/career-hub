-- Career Hub: notifications (2026-12-22).
-- New roles to review, email from companies, pipeline moves made from email, and follow-ups due.
-- The app keeps the history (bell, /notifications) and pushes to devices where they are turned on.
-- Run once in Supabase > SQL Editor.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('jobs', 'email', 'status', 'task')),
  title text not null,
  body text,
  url text not null default '/notifications' check (url like '/%' and url not like '//%'), -- a page inside the app
  tag text not null,                 -- what it is about, so the same thing never notifies twice
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz,             -- when it was handed to the push step (null while quiet hours hold it)
  unique (user_id, tag)
);
select public.ch_enable_owner_rls('public.notifications');
create index if not exists notifications_recent_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unpushed_idx on public.notifications (user_id) where pushed_at is null;

-- One row per browser or phone with notifications on. Server only: RLS with no policy blocks the browser.
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
grant select, insert, update, delete on public.push_devices to service_role;

-- The key pair that signs pushes, made by the server the first time it is needed (one row). Server only.
create table if not exists public.push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;
grant select, insert, update, delete on public.push_keys to service_role;
