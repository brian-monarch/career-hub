-- Career Hub: job status updates read from Gmail.
-- A Google Apps Script in the user's own Gmail (scripts/gmail-sync.gs) sends recent job-related
-- mail to /api/email-status with a personal sync token. Claude reads each email and either moves
-- the matching pipeline role (when confident, with Undo) or leaves a suggestion to accept or dismiss.
-- Run once in Supabase > SQL Editor.

-- Per-user sync settings. The token itself is never stored, only its SHA-256 hash.
alter table public.search_profile
  add column if not exists email_sync_token_hash text,
  add column if not exists email_auto_apply boolean not null default true,
  add column if not exists email_last_sync_at timestamptz;

create unique index if not exists search_profile_email_token_idx
  on public.search_profile (email_sync_token_hash) where email_sync_token_hash is not null;

create table if not exists public.email_updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  gmail_id text not null,                    -- Gmail message id, so a message is read once
  thread_id text,
  received_at timestamptz,
  sender text,
  subject text,
  summary text,                              -- one line from Claude, e.g. "Recruiter asks for times next week"
  kind text not null default 'other' check (kind in (
    'application_received', 'rejection', 'interview_invite', 'assessment', 'offer',
    'recruiter_outreach', 'withdrawn_or_closed', 'other')),
  company text,
  title text,
  posting_id uuid references public.postings on delete set null,
  from_stage text,                           -- the role's stage before this update, for Undo
  to_stage text check (to_stage in ('identified', 'networking', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'closed')),
  confidence text check (confidence in ('high', 'medium', 'low')),
  -- suggested: waiting for the user. applied: the stage was changed (by the app or by the user).
  -- dismissed: the user said no. undone: applied, then reverted. noted: job mail that needs no stage change.
  -- ignored: not about the job search (only the id is kept).
  state text not null default 'suggested' check (state in ('suggested', 'applied', 'dismissed', 'undone', 'noted', 'ignored')),
  auto boolean not null default false,       -- true when the app applied it without asking
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, gmail_id)
);

select public.ch_enable_owner_rls('public.email_updates');
create index if not exists email_updates_state_idx on public.email_updates (user_id, state, created_at desc);
create index if not exists email_updates_posting_idx on public.email_updates (posting_id, created_at desc);
