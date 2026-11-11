-- ============================================================================
-- Applyra database setup
--
-- Run this whole file in your Supabase project:
--   Supabase dashboard -> SQL Editor -> New query -> paste -> Run
--
-- It is safe to run more than once. It only ADDS columns, tables, a storage
-- bucket and access policies. It never deletes data and leaves the existing
-- columns of public.profiles untouched.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Profiles: extra columns for the expanded profile and onboarding
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists preferred_name          text,
  add column if not exists phone                   text,
  add column if not exists city                    text,
  add column if not exists state                   text,
  add column if not exists country                 text,
  add column if not exists degree_level            text,
  add column if not exists minor                   text,
  add column if not exists gpa                     numeric(4, 2),
  add column if not exists linkedin_url            text,
  add column if not exists github_url              text,
  add column if not exists portfolio_url           text,
  add column if not exists opportunity_types       text[] not null default '{}',
  add column if not exists work_modes              text[] not null default '{}',
  add column if not exists availability            text[] not null default '{}',
  add column if not exists paid_only               boolean,
  add column if not exists target_roles            text,
  add column if not exists research_interests      text,
  add column if not exists preferred_locations     text,
  add column if not exists onboarding_completed_at timestamptz,
  add column if not exists created_at              timestamptz not null default now();

-- Row Level Security should already be on; this is a no-op if it is.
alter table public.profiles enable row level security;


-- ----------------------------------------------------------------------------
-- 2. Universal questionnaire answers (one row per user)
-- ----------------------------------------------------------------------------
create table if not exists public.questionnaire_responses (
  user_id                     uuid primary key references auth.users (id) on delete cascade,

  -- Work eligibility
  authorized_to_work_us       boolean,
  requires_sponsorship        boolean,
  work_authorization_notes    text,

  -- Availability
  earliest_start_date         date,
  willing_to_relocate         boolean,
  hours_per_week              integer
                                check (hours_per_week is null or hours_per_week between 1 and 80),
  prefers_paid                boolean,

  -- Skills
  technical_skills            text,
  programming_languages       text,

  -- Research background
  has_research_experience     boolean,
  research_experience_summary text,
  lab_techniques              text,

  additional_notes            text,

  completed_at                timestamptz,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

alter table public.questionnaire_responses enable row level security;

drop policy if exists "Users can view own questionnaire"   on public.questionnaire_responses;
drop policy if exists "Users can insert own questionnaire" on public.questionnaire_responses;
drop policy if exists "Users can update own questionnaire" on public.questionnaire_responses;
drop policy if exists "Users can delete own questionnaire" on public.questionnaire_responses;

create policy "Users can view own questionnaire"
  on public.questionnaire_responses for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own questionnaire"
  on public.questionnaire_responses for insert to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own questionnaire"
  on public.questionnaire_responses for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own questionnaire"
  on public.questionnaire_responses for delete to authenticated
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 3. Resume records (the files themselves live in Storage, see section 4)
-- ----------------------------------------------------------------------------
create table if not exists public.resumes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  file_name    text not null,
  storage_path text not null unique,
  file_size    integer not null,
  mime_type    text not null,
  label        text,
  is_default   boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists resumes_user_id_idx on public.resumes (user_id);

-- At most one default resume per user.
create unique index if not exists resumes_one_default_per_user
  on public.resumes (user_id) where is_default;

alter table public.resumes enable row level security;

drop policy if exists "Users can view own resumes"   on public.resumes;
drop policy if exists "Users can insert own resumes" on public.resumes;
drop policy if exists "Users can update own resumes" on public.resumes;
drop policy if exists "Users can delete own resumes" on public.resumes;

create policy "Users can view own resumes"
  on public.resumes for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own resumes"
  on public.resumes for insert to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own resumes"
  on public.resumes for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own resumes"
  on public.resumes for delete to authenticated
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 4. Private storage bucket for resume files
--    Files are stored at  <user_id>/<random>.pdf  and each user can only
--    touch files inside their own folder.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'resumes',
  'resumes',
  false,
  5242880, -- 5 MB
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can read own resume files"   on storage.objects;
drop policy if exists "Users can upload own resume files" on storage.objects;
drop policy if exists "Users can update own resume files" on storage.objects;
drop policy if exists "Users can delete own resume files" on storage.objects;

create policy "Users can read own resume files"
  on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can upload own resume files"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can update own resume files"
  on storage.objects for update to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can delete own resume files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
