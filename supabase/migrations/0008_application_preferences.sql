-- ============================================================================
-- Applyra migration 0008: application preferences and the answer library
--
-- Apply manually AFTER 0001–0007, in the TEST project first.
-- Additive only: creates five new tables. It does not alter, rename or delete
-- any existing table, column, policy, function or row (including the
-- questionnaire, profile entries, résumé storage and the internship pipeline).
--
-- Existing answers are reused, not duplicated:
--   preferred name, work modes, availability seasons  -> public.profiles
--   earliest start date, hours/week, relocation,
--   U.S. work authorization and sponsorship           -> public.questionnaire_responses
--   current employer/role, projects, leadership,
--   accomplishments                                   -> public.profile_entries
--   gender / ethnicity / veteran status (voluntary)   -> public.voluntary_disclosures
--   per-employer "how did you hear"                   -> public.employer_answers
--
-- Every table is private to its owner (row-level security, no anon access).
-- No service-role key is needed by the website for any of them.
-- ============================================================================
begin;

-- ----------------------------------------------------------------------------
-- 1. Application preferences: advanced, optional, one row per student
-- ----------------------------------------------------------------------------
create table if not exists public.application_preferences (
  user_id                     uuid primary key references auth.users (id) on delete cascade,
  -- Specific terms the student is applying for, e.g. {summer_2027, fall_2027}.
  target_terms                text[] not null default '{}'
    check (cardinality(target_terms) <= 12
       and array_to_string(target_terms, ',') ~ '^((spring|summer|fall|winter)_20[0-9]{2}(,|$))*$'),
  latest_end_date             date,
  employment_types            text[] not null default '{}'
    check (employment_types <@ array['full_time', 'part_time']::text[]),
  -- Comfortable working on site five days a week; only auto-used for the
  -- locations the student has confirmed below.
  onsite_five_days            boolean,
  onsite_confirmed_locations  text[] not null default '{}'
    check (cardinality(onsite_confirmed_locations) <= 30),
  expected_pay_amount         numeric(10, 2)
    check (expected_pay_amount is null or expected_pay_amount between 0 and 1000000),
  expected_pay_currency       text check (expected_pay_currency is null or expected_pay_currency ~ '^[A-Z]{3}$'),
  expected_pay_period         text check (expected_pay_period is null or expected_pay_period in ('hour', 'week', 'month', 'year', 'total')),
  pay_negotiable              boolean,
  name_pronunciation          text check (name_pronunciation is null or length(name_pronunciation) <= 200),
  -- Material for drafting essays and cover letters (never sent as-is).
  career_goals                text check (career_goals is null or length(career_goals) <= 4000),
  motivations                 text check (motivations is null or length(motivations) <= 4000),
  challenges                  text check (challenges is null or length(challenges) <= 4000),
  -- Keys the student chose "Prefer not to answer" for. Automation never fills them.
  declined_fields             text[] not null default '{}',
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  check (expected_pay_amount is null or (expected_pay_currency is not null and expected_pay_period is not null))
);

-- ----------------------------------------------------------------------------
-- 2. Work authorization by country (U.S. answers stay in the questionnaire)
--    Proposed only; each application still needs the student's confirmation.
-- ----------------------------------------------------------------------------
create table if not exists public.work_authorizations (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  country_code          text not null check (country_code ~ '^[A-Z]{2}$'),
  authorized            boolean,
  requires_sponsorship  boolean,
  notes                 text check (notes is null or length(notes) <= 1000),
  confirmed_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (user_id, country_code)
);

-- ----------------------------------------------------------------------------
-- 3. Export-control eligibility (optional; collected only when an employer asks)
--    Never inferred from work authorization, and never used to infer it.
-- ----------------------------------------------------------------------------
create table if not exists public.export_control_eligibility (
  user_id                uuid primary key references auth.users (id) on delete cascade,
  us_person_status       text check (us_person_status is null or us_person_status in
                           ('us_citizen', 'us_permanent_resident', 'refugee', 'asylee', 'none', 'decline')),
  citizenship_countries  text[] not null default '{}'
    check (cardinality(citizenship_countries) <= 10
       and array_to_string(citizenship_countries, ',') ~ '^([A-Z]{2}(,|$))*$'),
  confirmed_at           timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Answer library: student-approved answers to employer-specific questions
--    Reused only for an equivalent question in the same context.
-- ----------------------------------------------------------------------------
create table if not exists public.answer_library (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  question_text      text not null check (length(question_text) between 1 and 2000),
  -- Normalised form used to find equivalent questions (see src/lib/answer-matching.ts).
  question_key       text not null check (length(question_key) between 1 and 500),
  answer_text        text not null check (length(answer_text) between 1 and 20000),
  answer_kind        text not null default 'text' check (answer_kind in ('text', 'choice', 'yes_no', 'date', 'number')),
  -- Where it may be reused: any employer, one employer, or one country.
  scope              text not null default 'any_employer' check (scope in ('any_employer', 'employer', 'country')),
  scope_value        text check (scope_value is null or length(scope_value) <= 200),
  -- Facts the answer depends on (e.g. {"term":"summer_2027"}). Any change blocks reuse.
  context            jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object'),
  provenance         text not null check (provenance in ('student_written', 'ai_draft_edited', 'ai_draft_approved', 'copied_from_application')),
  source_label       text check (source_label is null or length(source_label) <= 300),
  last_confirmed_at  timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((scope = 'any_employer') = (scope_value is null))
);
create unique index if not exists answer_library_user_question_scope_idx
  on public.answer_library (user_id, question_key, scope, lower(coalesce(scope_value, '')));

-- ----------------------------------------------------------------------------
-- 5. Application autofill sessions: per-application permission and decisions
--    Browser autofill may not start until autofill_permission_at is set, because
--    some employer forms (Greenhouse, Ashby) transmit data before submission.
-- ----------------------------------------------------------------------------
create table if not exists public.application_autofill_sessions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  application_url          text not null check (application_url ~ '^https://' and length(application_url) <= 2000),
  employer_name            text not null check (length(employer_name) between 1 and 200),
  job_title                text check (job_title is null or length(job_title) <= 300),
  job_location             text check (job_location is null or length(job_location) <= 300),
  -- Optional reference to a listing. Deliberately no foreign key, so the
  -- internship discovery pipeline is not coupled to this table.
  internship_id            uuid,
  discovery_source         text check (discovery_source is null or discovery_source in
                             ('applyra', 'linkedin', 'handshake', 'referral', 'university_board',
                              'company_website', 'job_board', 'career_fair', 'other')),
  discovery_detail         text check (discovery_detail is null or length(discovery_detail) <= 300),
  autofill_permission_at   timestamptz,
  permission_text_version  text check (permission_text_version is null or permission_text_version = 'autofill-transmit-v1'),
  -- {"workAuthorization:FR": {"answer": true, "confirmedAt": "..."}}
  legal_confirmations      jsonb not null default '{}'::jsonb check (jsonb_typeof(legal_confirmations) = 'object'),
  -- {"<question key>": {"decision": "yes" | "no", "decidedAt": "..."}}
  consent_decisions        jsonb not null default '{}'::jsonb check (jsonb_typeof(consent_decisions) = 'object'),
  share_disclosures        boolean not null default false,
  -- Résumé sharing: the exact file version (storage path) the student chose on the authorization
  -- screen, and the only origin it may be sent to. Replacing the file changes its path and voids this.
  selected_resume_id          uuid references public.resumes (id) on delete set null,
  selected_resume_path        text,
  authorized_origin           text,
  resume_share_authorized_at  timestamptz,
  status                   text not null default 'draft' check (status in ('draft', 'permitted', 'filled', 'abandoned')),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check ((autofill_permission_at is null) = (permission_text_version is null)),
  check (status in ('draft', 'abandoned') or autofill_permission_at is not null)
);
-- Résumé-sharing columns and checks, also for a table created by an earlier draft of this migration
-- (each statement is a no-op when already present).
alter table public.application_autofill_sessions
  add column if not exists selected_resume_id uuid references public.resumes (id) on delete set null,
  add column if not exists selected_resume_path text,
  add column if not exists authorized_origin text,
  add column if not exists resume_share_authorized_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'application_autofill_sessions_resume_fields_check') then
    alter table public.application_autofill_sessions add constraint application_autofill_sessions_resume_fields_check
      check ((selected_resume_path is null or length(selected_resume_path) <= 500)
         and (authorized_origin is null or authorized_origin ~ '^https://[^/]+$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'application_autofill_sessions_resume_share_check') then
    alter table public.application_autofill_sessions add constraint application_autofill_sessions_resume_share_check
      check (resume_share_authorized_at is null or (autofill_permission_at is not null and selected_resume_id is not null
        and selected_resume_path is not null and authorized_origin is not null));
  end if;
end $$;
create index if not exists application_autofill_sessions_user_idx
  on public.application_autofill_sessions (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- Access: each student can read and change only their own rows.
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['application_preferences', 'work_authorizations', 'export_control_eligibility',
                           'answer_library', 'application_autofill_sessions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "Own rows: select" on public.%I', t);
    execute format('drop policy if exists "Own rows: insert" on public.%I', t);
    execute format('drop policy if exists "Own rows: update" on public.%I', t);
    execute format('drop policy if exists "Own rows: delete" on public.%I', t);
    execute format('create policy "Own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "Own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Own rows: delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

commit;
