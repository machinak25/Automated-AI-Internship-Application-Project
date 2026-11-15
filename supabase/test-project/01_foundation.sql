-- =============================================================================
-- STEP 1 — FOUNDATION. Run in the "applyra test" project ONLY, once.
--
-- Creates what production already had before migration 0001:
--   * public.profiles in its original shape (user_id, full_name, school, major,
--     graduation_year, updated_at) with the original select/insert/update policies
--   * three SYNTHETIC accounts (no password, cannot sign in, reserved .invalid emails)
-- and a private applyra_test schema that marks this database as the test project.
--
-- Refuses to run if any Applyra table already exists (e.g. in production).
-- All or nothing: if anything fails, nothing is kept.
-- =============================================================================
begin;

do $$
begin
  if to_regclass('applyra_test.environment') is not null or to_regclass('public.profiles') is not null or
     to_regclass('public.internships') is not null or to_regclass('public.questionnaire_responses') is not null then
    raise exception 'STOP: this project already has Applyra tables. Nothing was changed. Run 00_preflight.sql and share the result.';
  end if;
end $$;

-- Private test workspace: marker, helpers, snapshots and results. Students and the
-- backend key cannot see it.
create schema applyra_test;
revoke all on schema applyra_test from public, anon, authenticated, service_role;
create table applyra_test.environment (
  id boolean primary key default true check (id),
  purpose text not null,
  created_at timestamptz not null default now()
);
insert into applyra_test.environment (purpose)
  values ('Disposable Applyra TEST project. Synthetic data only. Never production.');
create table applyra_test.snapshot (label text not null, item text not null, data jsonb, taken_at timestamptz not null default now(), primary key (label, item));
create table applyra_test.results (id bigint generated always as identity primary key, suite text not null, test text not null,
  passed boolean not null, detail text, recorded_at timestamptz not null default now());
create table applyra_test.concurrency_log (id bigint generated always as identity primary key, scenario text not null,
  event text not null, at timestamptz not null default clock_timestamp());
-- The concurrency scripts run as the SQL Editor role and log through these tables.
revoke all on all tables in schema applyra_test from public, anon, authenticated, service_role;

-- The original profiles table, as it existed in production before migration 0001.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  school text,
  major text,
  graduation_year integer,
  updated_at timestamptz default now()
);
alter table public.profiles enable row level security;
create policy "Users can view own profile" on public.profiles for select to authenticated using (auth.uid() = user_id);
create policy "Users can insert own profile" on public.profiles for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update own profile" on public.profiles for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.profiles to authenticated;

-- Synthetic accounts. No password: they exist only so foreign keys and row-level
-- security can be tested. Emails use the reserved, undeliverable .invalid domain.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values
  ('a0000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'synthetic.student.a@applyra-test.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"synthetic":true}', now(), now(), '', '', '', ''),
  ('b0000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'synthetic.student.b@applyra-test.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"synthetic":true}', now(), now(), '', '', '', ''),
  ('c0000000-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'synthetic.admin@applyra-test.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"synthetic":true}', now(), now(), '', '', '', '');

insert into public.profiles (user_id, full_name, school, major, graduation_year) values
  ('a0000000-0000-4000-8000-00000000000a', 'Synthetic Student A', 'Example State University', 'Economics', 2028),
  ('b0000000-0000-4000-8000-00000000000b', 'Synthetic Student B', 'Example Institute of Technology', 'Computer Science', 2027),
  ('c0000000-0000-4000-8000-00000000000c', 'Synthetic Admin', 'Example State University', 'Statistics', 2026);

commit;

select 'STEP 1 DONE: foundation created. Next: run migration 0001.' as result,
  (select count(*) from public.profiles) as synthetic_profiles,
  (select count(*) from auth.users where email like '%@applyra-test.invalid') as synthetic_accounts;
