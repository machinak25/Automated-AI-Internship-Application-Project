-- 0012: One-click "Apply with Aplyvio" (account-limited beta).
--
-- Adds, and changes nothing that exists:
--   * apply_authorizations        standing permissions a student grants BEFORE application time (profile setup)
--   * application_runs            one row per Apply click: status, progress, unanswered questions, evidence
--   * application_run_workers     backend-only worker state (lease, cloud browser id); never visible to students
--   * apply_budget                backend-only spending / browser-minute counters
--   * apply_test_receipts         backend-only receipts from Aplyvio's own controlled test form
--   * functions for atomic leases, browser concurrency and budgets (backend only)
-- Re-creates, only if missing, the access controls from 0009/0010 the backend needs (allowlist, limits, consent
-- records), so this file works on a project that never had 0009/0010 (MAIN) and on one that did (TEST).
--
-- Safe to run more than once. One transaction: a failure changes nothing.
begin;

-- ---------------------------------------------------------------------------------------------------------------
-- Access controls (same definitions as 0009/0010; skipped where they already exist)
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.auto_apply_beta_allowlist (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  approved_by  text not null check (length(approved_by) between 1 and 200),
  note         text check (note is null or length(note) <= 500),
  approved_at  timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  check (expires_at > approved_at)
);
alter table public.auto_apply_beta_allowlist enable row level security;
revoke all on public.auto_apply_beta_allowlist from public, anon, authenticated, service_role;
grant select on public.auto_apply_beta_allowlist to service_role;

create or replace function public.auto_apply_beta_access(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when u.id is null then 'not_approved'
    when u.email_confirmed_at is null then 'email_unverified'
    when a.user_id is null or a.revoked_at is not null then 'not_approved'
    when a.expires_at <= now() then 'expired'
    else 'allowed' end
  from (select p_user as id) x
  left join auth.users u on u.id = x.id
  left join public.auto_apply_beta_allowlist a on a.user_id = x.id
$$;
revoke all on function public.auto_apply_beta_access(uuid) from public, anon, authenticated;
grant execute on function public.auto_apply_beta_access(uuid) to service_role;

create table if not exists public.auto_apply_beta_limits (
  bucket_key text primary key check (length(bucket_key) <= 200),
  hits integer not null check (hits > 0),
  resets_at timestamptz not null
);
alter table public.auto_apply_beta_limits enable row level security;
revoke all on public.auto_apply_beta_limits from public, anon, authenticated;
grant select, insert, update, delete on public.auto_apply_beta_limits to service_role;

create or replace function public.reserve_auto_apply_limits(p_keys text[], p_limits integer[], p_seconds integer[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare i integer; n integer;
begin
  if p_keys is null or cardinality(p_keys) not between 1 and 8
     or cardinality(p_limits) <> cardinality(p_keys) or cardinality(p_seconds) <> cardinality(p_keys) then
    raise exception 'invalid limits';
  end if;
  for i in 1..cardinality(p_keys) loop
    if p_keys[i] is null or length(p_keys[i]) not between 1 and 200 or p_limits[i] is null or p_limits[i] not between 1 and 1000
       or p_seconds[i] is null or p_seconds[i] not between 1 and 86400 then
      raise exception 'invalid limits';
    end if;
  end loop;
  begin
    for i in 1..cardinality(p_keys) loop
      insert into public.auto_apply_beta_limits(bucket_key, hits, resets_at)
      values (p_keys[i], 1, now() + make_interval(secs => p_seconds[i]))
      on conflict (bucket_key) do update
      set hits = case when auto_apply_beta_limits.resets_at <= now() then 1 else auto_apply_beta_limits.hits + 1 end,
          resets_at = case when auto_apply_beta_limits.resets_at <= now() then now() + make_interval(secs => p_seconds[i])
                           else auto_apply_beta_limits.resets_at end
      returning hits into n;
      if n > p_limits[i] then raise exception using errcode = 'AAL01', message = 'auto apply limit reached'; end if;
    end loop;
  exception when sqlstate 'AAL01' then
    return false; -- every increment in this block is rolled back
  end;
  return true;
end $$;
revoke all on function public.reserve_auto_apply_limits(text[], integer[], integer[]) from public, anon, authenticated;
grant execute on function public.reserve_auto_apply_limits(text[], integer[], integer[]) to service_role;

create table if not exists public.auto_apply_consent_records (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  attempt_id        uuid not null,
  event             text not null,
  consent_version   text not null check (length(consent_version) between 1 and 80),
  employer_name     text check (employer_name is null or length(employer_name) <= 200),
  application_url   text check (application_url is null or (application_url ~ '^https://' and length(application_url) <= 2000)),
  authorized_origin text check (authorized_origin is null or authorized_origin ~ '^https://[^/]+$'),
  internship_id     uuid,
  scope             jsonb not null default '{}'::jsonb
                      check (jsonb_typeof(scope) = 'object' and octet_length(scope::text) <= 16384),
  created_at        timestamptz not null default now(),
  retain_until      timestamptz not null default now() + interval '24 months'
);
create index if not exists auto_apply_consent_records_owner on public.auto_apply_consent_records (user_id, created_at desc);
create index if not exists auto_apply_consent_records_retention on public.auto_apply_consent_records (retain_until);
-- New one-click events are added to the allowed list (earlier events stay valid).
alter table public.auto_apply_consent_records drop constraint if exists auto_apply_consent_records_event_check;
alter table public.auto_apply_consent_records add constraint auto_apply_consent_records_event_check check (event in (
  'ai_processing', 'sharing_authorization', 'browser_control',
  'standing_authorization', 'apply_authorization', 'declaration_answer'));
alter table public.auto_apply_consent_records enable row level security;
revoke all on public.auto_apply_consent_records from public, anon, authenticated, service_role;
grant select, insert, delete on public.auto_apply_consent_records to service_role;
grant select on public.auto_apply_consent_records to authenticated;
drop policy if exists "Students read own consent records" on public.auto_apply_consent_records;
create policy "Students read own consent records" on public.auto_apply_consent_records
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Standing permissions, granted by the student during profile setup (never during an application)
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.apply_authorizations (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  version                  text not null check (version in ('one-click-apply-v1')),
  -- Clicking "Apply with Aplyvio" completes AND submits that one application.
  auto_submit              boolean not null default false,
  -- Tick employer statements that the information provided is true, accurate and complete.
  certify_accuracy         boolean not null default false,
  -- Tick required acknowledgements of the employer's privacy notice / processing for the application itself.
  acknowledge_privacy      boolean not null default false,
  -- Use saved work-authorization, sponsorship and export-control answers for the job's country without asking again.
  use_saved_legal_answers  boolean not null default false,
  -- Voluntary self-identification: leave blank, use saved answers, or choose "decline to answer".
  demographic_mode         text not null default 'leave_blank' check (demographic_mode in ('leave_blank', 'use_saved', 'decline')),
  approved_at              timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
alter table public.apply_authorizations enable row level security;
revoke all on public.apply_authorizations from public, anon, authenticated;
grant select, insert, update, delete on public.apply_authorizations to authenticated;
grant select on public.apply_authorizations to service_role;
drop policy if exists "Students manage own apply authorization" on public.apply_authorizations;
create policy "Students manage own apply authorization" on public.apply_authorizations
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Application runs
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.application_runs (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  internship_id        uuid,
  -- What may not be applied to twice: 'internship:<uuid>' or 'test:<variant>'.
  target_key           text not null check (length(target_key) between 1 and 200),
  kind                 text not null default 'employer' check (kind in ('employer', 'controlled_test')),
  provider             text not null check (provider in ('greenhouse', 'lever', 'ashby', 'aplyvio_test')),
  company              text not null check (length(company) between 1 and 300),
  title                text not null check (length(title) between 1 and 500),
  location             text check (location is null or length(location) <= 500),
  application_url      text not null check (application_url ~ '^https://' and length(application_url) <= 2000),
  status               text not null default 'preparing' check (status in ('preparing', 'applying', 'captcha_required',
                         'needs_attention', 'ready_to_resume', 'submitted', 'failed', 'submission_uncertain', 'cancelled')),
  stage                text not null default 'queued' check (length(stage) <= 60),
  progress             jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object' and octet_length(progress::text) <= 16384),
  -- Unanswered questions with the employer's exact wording and choices.
  missing_questions    jsonb not null default '[]'::jsonb check (jsonb_typeof(missing_questions) = 'array' and octet_length(missing_questions::text) <= 131072),
  -- Answers the student gave for THIS application in the In Progress tab, keyed by question id.
  answers              jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 131072),
  resume_id            uuid,
  resume_name          text check (resume_name is null or length(resume_name) <= 300),
  resume_sha256        text check (resume_sha256 is null or resume_sha256 ~ '^[a-f0-9]{64}$'),
  error_code           text check (error_code is null or length(error_code) <= 80),
  message              text check (message is null or length(message) <= 2000),
  -- Evidence the employer accepted the application (confirmation page, receipt). Never a guess.
  confirmation         jsonb check (confirmation is null or (jsonb_typeof(confirmation) = 'object' and octet_length(confirmation::text) <= 8192)),
  submit_clicks        integer not null default 0 check (submit_clicks between 0 and 5),
  submit_attempted_at  timestamptz,
  submitted_at         timestamptz,
  browser_sessions     integer not null default 0 check (browser_sessions >= 0),
  browser_cost_usd     numeric(10, 4) not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  finished_at          timestamptz,
  check (status <> 'submitted' or (submitted_at is not null and confirmation is not null))
);
create index if not exists application_runs_owner on public.application_runs (user_id, created_at desc);
-- At most one unfinished run per student and posting.
create unique index if not exists application_runs_one_active on public.application_runs (user_id, target_key)
  where status in ('preparing', 'applying', 'captcha_required', 'needs_attention', 'ready_to_resume');
-- Never a second submission to the same real posting (also blocks re-applying after an uncertain result).
create unique index if not exists application_runs_one_submitted on public.application_runs (user_id, target_key)
  where kind = 'employer' and status in ('submitted', 'submission_uncertain');
alter table public.application_runs enable row level security;
revoke all on public.application_runs from public, anon, authenticated;
grant select on public.application_runs to authenticated;
grant select, insert, update, delete on public.application_runs to service_role;
drop policy if exists "Students read own application runs" on public.application_runs;
create policy "Students read own application runs" on public.application_runs
  for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.application_run_workers (
  run_id            uuid primary key references public.application_runs (id) on delete cascade,
  user_id           uuid not null references auth.users (id) on delete cascade,
  lease_token       uuid,
  lease_expires_at  timestamptz,
  cloud_id          text check (cloud_id is null or length(cloud_id) <= 100),
  cloud_expires_at  timestamptz,
  next_wake_at      timestamptz,
  heartbeat_at      timestamptz,
  updated_at        timestamptz not null default now()
);
create index if not exists application_run_workers_due on public.application_run_workers (next_wake_at);
alter table public.application_run_workers enable row level security;
revoke all on public.application_run_workers from public, anon, authenticated;
grant select, insert, update, delete on public.application_run_workers to service_role;

create table if not exists public.apply_budget (
  bucket_key  text primary key check (length(bucket_key) <= 200),
  used        numeric(12, 4) not null check (used >= 0),
  resets_at   timestamptz not null
);
alter table public.apply_budget enable row level security;
revoke all on public.apply_budget from public, anon, authenticated;
grant select, insert, update, delete on public.apply_budget to service_role;

create table if not exists public.apply_test_receipts (
  id               uuid primary key default gen_random_uuid(),
  variant          text not null check (variant in ('auto', 'captcha', 'question')),
  resume_sha256    text check (resume_sha256 is null or resume_sha256 ~ '^[a-f0-9]{64}$'),
  resume_name      text check (resume_name is null or length(resume_name) <= 300),
  resume_bytes     integer,
  fields_present   text[] not null default '{}',
  answers_sha256   text not null check (answers_sha256 ~ '^[a-f0-9]{64}$'),
  captcha_verified boolean not null default false,
  created_at       timestamptz not null default now()
);
alter table public.apply_test_receipts enable row level security;
revoke all on public.apply_test_receipts from public, anon, authenticated;
grant select, insert, delete on public.apply_test_receipts to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Backend-only functions
-- ---------------------------------------------------------------------------------------------------------------
-- One worker at a time per run. Returns true when this token now holds the lease.
create or replace function public.claim_apply_run(p_run uuid, p_token uuid, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_seconds not between 10 and 300 then raise exception 'invalid lease'; end if;
  update public.application_run_workers
     set lease_token = p_token, lease_expires_at = now() + make_interval(secs => p_seconds), heartbeat_at = now(), updated_at = now()
   where run_id = p_run and (lease_token is null or lease_expires_at <= now() or lease_token = p_token);
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.release_apply_run(p_run uuid, p_token uuid, p_next_wake timestamptz)
returns void language sql security definer set search_path = '' as $$
  update public.application_run_workers
     set lease_token = null, lease_expires_at = null, next_wake_at = p_next_wake, updated_at = now()
   where run_id = p_run and lease_token = p_token
$$;

-- Reserve a cloud-browser slot: at most p_global browsers at once overall and one per student.
-- The slot is held from now on (cloud_id 'pending') until the worker records the real id or clears it.
create or replace function public.claim_apply_browser(p_run uuid, p_token uuid, p_global integer, p_minutes integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid; n integer;
begin
  if p_global not between 1 and 20 or p_minutes not between 1 and 60 then raise exception 'invalid browser claim'; end if;
  perform pg_catalog.pg_advisory_xact_lock(903612);
  select user_id into v_user from public.application_run_workers where run_id = p_run and lease_token = p_token;
  if v_user is null then return false; end if;
  if (select count(*) from public.application_run_workers
       where run_id <> p_run and cloud_id is not null and cloud_expires_at > now()) >= p_global then return false; end if;
  if exists (select 1 from public.application_run_workers
       where run_id <> p_run and user_id = v_user and cloud_id is not null and cloud_expires_at > now()) then return false; end if;
  update public.application_run_workers set cloud_id = 'pending', cloud_expires_at = now() + make_interval(mins => p_minutes), updated_at = now()
   where run_id = p_run and lease_token = p_token and (cloud_id is null or cloud_expires_at <= now());
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- All-or-nothing spending reservation: adds p_amount to every bucket, or to none if any would pass its limit.
create or replace function public.reserve_apply_budget(p_keys text[], p_amount numeric, p_limits numeric[], p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare i integer; v numeric;
begin
  if p_keys is null or cardinality(p_keys) not between 1 and 6 or cardinality(p_limits) <> cardinality(p_keys)
     or p_amount is null or p_amount <= 0 or p_amount > 1000 or p_seconds not between 60 and 2678400 then
    raise exception 'invalid budget';
  end if;
  begin
    for i in 1..cardinality(p_keys) loop
      if p_keys[i] is null or length(p_keys[i]) not between 1 and 200 or p_limits[i] is null or p_limits[i] <= 0 then
        raise exception 'invalid budget';
      end if;
      insert into public.apply_budget(bucket_key, used, resets_at) values (p_keys[i], p_amount, now() + make_interval(secs => p_seconds))
      on conflict (bucket_key) do update
      set used = case when apply_budget.resets_at <= now() then p_amount else apply_budget.used + p_amount end,
          resets_at = case when apply_budget.resets_at <= now() then now() + make_interval(secs => p_seconds) else apply_budget.resets_at end
      returning used into v;
      if v > p_limits[i] then raise exception using errcode = 'APB01', message = 'apply budget reached'; end if;
    end loop;
  exception when sqlstate 'APB01' then
    return false;
  end;
  return true;
end $$;

-- Give back what a reservation did not use (e.g. a browser closed after 3 of its 12 reserved minutes). Never below zero.
create or replace function public.refund_apply_budget(p_keys text[], p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_keys is null or cardinality(p_keys) not between 1 and 6 or p_amount is null or p_amount <= 0 or p_amount > 1000 then
    raise exception 'invalid refund';
  end if;
  update public.apply_budget set used = greatest(0, used - p_amount) where bucket_key = any(p_keys) and resets_at > now();
end $$;

revoke all on function public.claim_apply_run(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.release_apply_run(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_apply_browser(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.reserve_apply_budget(text[], numeric, numeric[], integer) from public, anon, authenticated;
grant execute on function public.claim_apply_run(uuid, uuid, integer) to service_role;
grant execute on function public.release_apply_run(uuid, uuid, timestamptz) to service_role;
grant execute on function public.claim_apply_browser(uuid, uuid, integer, integer) to service_role;
grant execute on function public.reserve_apply_budget(text[], numeric, numeric[], integer) to service_role;
revoke all on function public.refund_apply_budget(text[], numeric) from public, anon, authenticated;
grant execute on function public.refund_apply_budget(text[], numeric) to service_role;

commit;
