-- ============================================================================
-- Applyra migration 0002: onboarding + universal questionnaire
--
-- Run AFTER 0001. Paste this whole file into:
--   Supabase dashboard -> SQL Editor -> New snippet -> Run
--
-- Safe to run more than once. It only ADDS columns, tables and access
-- policies. It does not delete, rename or rewrite any existing data.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Profiles: extra columns
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists first_name               text,
  add column if not exists last_name                text,
  add column if not exists age                      smallint
                                                      check (age is null or age between 13 and 120),
  add column if not exists academic_year            text,
  add column if not exists graduation_month         smallint
                                                      check (graduation_month is null or graduation_month between 1 and 12),
  add column if not exists address_line1            text,
  add column if not exists postal_code              text,
  add column if not exists phone_type               text,
  add column if not exists phone_country_code       text,
  add column if not exists fields_of_interest       text[] not null default '{}',
  add column if not exists fields_of_interest_other text,
  add column if not exists additional_preferences   text,
  -- Furthest onboarding step reached (0-based). NULL = never started the flow.
  add column if not exists onboarding_step          smallint;


-- ----------------------------------------------------------------------------
-- 2. Questionnaire: extra columns
-- ----------------------------------------------------------------------------
alter table public.questionnaire_responses
  -- Keys of questions the user explicitly chose "Prefer not to answer" for.
  -- Automation must never fill these in.
  add column if not exists declined_questions   text[] not null default '{}',
  add column if not exists currently_enrolled   boolean,
  add column if not exists available_full_term  boolean,
  add column if not exists software_tools       text,
  add column if not exists certifications       text,
  add column if not exists languages_spoken     text,
  add column if not exists professional_summary text,
  add column if not exists career_interests     text;


-- ----------------------------------------------------------------------------
-- 3. Profile entries: work, internships, projects, leadership, activities,
--    volunteering, accomplishments and previous schools (many rows per user)
-- ----------------------------------------------------------------------------
create table if not exists public.profile_entries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  entry_type   text not null check (entry_type in (
                 'work', 'internship', 'project', 'leadership',
                 'extracurricular', 'volunteer', 'accomplishment', 'education'
               )),
  title        text not null,
  organization text,
  location     text,
  start_month  smallint check (start_month is null or start_month between 1 and 12),
  start_year   smallint check (start_year  is null or start_year  between 1950 and 2100),
  end_month    smallint check (end_month   is null or end_month   between 1 and 12),
  end_year     smallint check (end_year    is null or end_year    between 1950 and 2100),
  is_current   boolean not null default false,
  description  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists profile_entries_user_type_idx
  on public.profile_entries (user_id, entry_type);

alter table public.profile_entries enable row level security;

drop policy if exists "Users can view own entries"   on public.profile_entries;
drop policy if exists "Users can insert own entries" on public.profile_entries;
drop policy if exists "Users can update own entries" on public.profile_entries;
drop policy if exists "Users can delete own entries" on public.profile_entries;

create policy "Users can view own entries"
  on public.profile_entries for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own entries"
  on public.profile_entries for insert to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own entries"
  on public.profile_entries for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own entries"
  on public.profile_entries for delete to authenticated
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 4. Employer-specific answers (kept separate from universal answers)
--    e.g. "Have you previously worked for this employer?"
-- ----------------------------------------------------------------------------
create table if not exists public.employer_answers (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  employer_name     text not null,
  previously_worked boolean,
  how_heard         text,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- One row per employer per user (case-insensitive).
create unique index if not exists employer_answers_user_employer_idx
  on public.employer_answers (user_id, lower(employer_name));

alter table public.employer_answers enable row level security;

drop policy if exists "Users can view own employer answers"   on public.employer_answers;
drop policy if exists "Users can insert own employer answers" on public.employer_answers;
drop policy if exists "Users can update own employer answers" on public.employer_answers;
drop policy if exists "Users can delete own employer answers" on public.employer_answers;

create policy "Users can view own employer answers"
  on public.employer_answers for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own employer answers"
  on public.employer_answers for insert to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own employer answers"
  on public.employer_answers for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own employer answers"
  on public.employer_answers for delete to authenticated
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 5. Voluntary self-identification (optional, sensitive, kept in its own table)
--    Every column is optional and "decline" is a valid stored answer.
-- ----------------------------------------------------------------------------
create table if not exists public.voluntary_disclosures (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  gender         text,
  ethnicity      text,
  veteran_status text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.voluntary_disclosures enable row level security;

drop policy if exists "Users can view own disclosures"   on public.voluntary_disclosures;
drop policy if exists "Users can insert own disclosures" on public.voluntary_disclosures;
drop policy if exists "Users can update own disclosures" on public.voluntary_disclosures;
drop policy if exists "Users can delete own disclosures" on public.voluntary_disclosures;

create policy "Users can view own disclosures"
  on public.voluntary_disclosures for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own disclosures"
  on public.voluntary_disclosures for insert to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own disclosures"
  on public.voluntary_disclosures for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own disclosures"
  on public.voluntary_disclosures for delete to authenticated
  using (auth.uid() = user_id);
