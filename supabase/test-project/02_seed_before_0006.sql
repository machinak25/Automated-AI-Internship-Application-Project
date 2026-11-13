-- =============================================================================
-- STEP 3 — SEED + SNAPSHOT (after migrations 0001–0005, BEFORE 0006).
-- Run in the "applyra test" project ONLY.
--
-- Adds synthetic student data and Stripe-like listings that mirror production's
-- shape (manually approved, not pipeline-managed), then records an exact snapshot
-- of every protected table and policy so step 6 can prove 0006 changed none of it.
-- Safe to rerun until 0006 is installed (it then refuses, to keep the snapshot honest).
-- =============================================================================
begin;

do $$
begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: not the prepared Applyra test project (marker missing). Nothing was changed.';
  end if;
  if to_regprocedure('public.internship_pipeline(text,jsonb)') is null then
    raise exception 'STOP: run migrations 0001–0005 first. Nothing was changed.';
  end if;
  if to_regprocedure('public.internship_pipeline_v2(text,jsonb)') is not null then
    raise exception 'STOP: migration 0006 is already installed, so a pre-0006 snapshot is no longer possible. Nothing was changed.';
  end if;
end $$;

-- Synthetic student details (columns added by 0001/0002).
update public.profiles set preferred_name = 'Alex', first_name = 'Synthetic', last_name = 'Student A',
  opportunity_types = '{internship}', work_modes = '{remote,hybrid}', fields_of_interest = '{finance,data}',
  academic_year = 'junior', onboarding_step = 4, onboarding_completed_at = timestamptz '2026-11-01 12:00:00+00'
  where user_id = 'a0000000-0000-4000-8000-00000000000a';
update public.profiles set first_name = 'Synthetic', last_name = 'Student B', opportunity_types = '{internship,research}',
  onboarding_step = 2 where user_id = 'b0000000-0000-4000-8000-00000000000b';

insert into public.questionnaire_responses (user_id, authorized_to_work_us, requires_sponsorship, earliest_start_date,
  hours_per_week, technical_skills, declined_questions, professional_summary)
values ('a0000000-0000-4000-8000-00000000000a', true, false, date '2027-06-01', 40, 'SQL, Excel', '{willing_to_relocate}', 'Synthetic summary'),
       ('b0000000-0000-4000-8000-00000000000b', null, null, null, null, 'Python', '{}', null)
on conflict (user_id) do nothing;

insert into public.resumes (id, user_id, file_name, storage_path, file_size, mime_type, is_default)
values ('d0000000-0000-4000-8000-00000000000d', 'a0000000-0000-4000-8000-00000000000a', 'synthetic-resume.pdf',
        'a0000000-0000-4000-8000-00000000000a/synthetic-resume.pdf', 12345, 'application/pdf', true)
on conflict (id) do nothing;

insert into public.profile_entries (id, user_id, entry_type, title, organization, start_month, start_year, is_current)
values ('e0000000-0000-4000-8000-00000000000e', 'a0000000-0000-4000-8000-00000000000a', 'internship', 'Synthetic Analyst Intern',
        'Example Co.', 6, 2026, false)
on conflict (id) do nothing;

insert into public.employer_answers (id, user_id, employer_name, previously_worked, how_heard)
values ('f0000000-0000-4000-8000-00000000000f', 'a0000000-0000-4000-8000-00000000000a', 'Example Co.', false, 'Synthetic')
on conflict do nothing;

insert into public.voluntary_disclosures (user_id, gender, ethnicity, veteran_status)
values ('a0000000-0000-4000-8000-00000000000a', 'decline', 'decline', 'decline')
on conflict (user_id) do nothing;

-- Stripe-like listings, shaped like production's manually approved Stripe rows:
-- two approved and active, one unapproved (must stay hidden). Example.com links only.
insert into public.internships (id, provider, board_id, external_id, company, title, location, category, opportunity_type,
  description, source_url, application_url, published_at, last_verified_at, is_active, is_approved)
values
  ('51000000-0000-4000-8000-000000000001', 'greenhouse', 'stripe', 'synthetic_stripe_1', 'Stripe', 'Synthetic Software Engineer, Intern',
   'Seattle, WA', 'engineering', 'internship', 'Synthetic description', 'https://example.com/stripe/1', 'https://example.com/stripe/1/apply',
   timestamptz '2026-11-06 19:05:04+00', timestamptz '2026-11-11 08:00:00+00', true, true),
  ('51000000-0000-4000-8000-000000000002', 'greenhouse', 'stripe', 'synthetic_stripe_2', 'Stripe', 'Synthetic Data Analyst, Intern',
   'Toronto', 'data', 'internship', 'Synthetic description', 'https://example.com/stripe/2', 'https://example.com/stripe/2/apply',
   timestamptz '2026-10-01 10:00:00+00', timestamptz '2026-11-11 08:00:00+00', true, true),
  ('51000000-0000-4000-8000-000000000003', 'greenhouse', 'stripe', 'synthetic_stripe_3', 'Stripe', 'Synthetic Unreviewed Intern',
   'Remote', 'other', 'internship', 'Synthetic description', 'https://example.com/stripe/3', 'https://example.com/stripe/3/apply',
   null, timestamptz '2026-11-11 08:00:00+00', true, false)
on conflict (id) do nothing;

insert into public.saved_internships (user_id, internship_id, created_at) values
  ('a0000000-0000-4000-8000-00000000000a', '51000000-0000-4000-8000-000000000001', timestamptz '2026-11-10 12:00:00+00'),
  ('b0000000-0000-4000-8000-00000000000b', '51000000-0000-4000-8000-000000000002', timestamptz '2026-11-10 12:00:00+00')
on conflict do nothing;

-- Exact snapshot of everything 0006 must not change. The same function is used
-- after 0006, so both sides are captured with identical queries.
create or replace function applyra_test.capture() returns table (item text, data jsonb)
language plpgsql stable as $fn$
begin
  return query select v.item, v.data from (values
    ('profiles', (select jsonb_agg(to_jsonb(t) order by user_id) from public.profiles t)),
    ('questionnaire_responses', (select jsonb_agg(to_jsonb(t) order by user_id) from public.questionnaire_responses t)),
    ('resumes', (select jsonb_agg(to_jsonb(t) order by id) from public.resumes t)),
    ('profile_entries', (select jsonb_agg(to_jsonb(t) order by id) from public.profile_entries t)),
    ('employer_answers', (select jsonb_agg(to_jsonb(t) order by id) from public.employer_answers t)),
    ('voluntary_disclosures', (select jsonb_agg(to_jsonb(t) order by user_id) from public.voluntary_disclosures t)),
    ('saved_internships', (select jsonb_agg(to_jsonb(t) order by user_id, internship_id) from public.saved_internships t)),
    -- The pre-existing (Stripe-like) listings. Later steps add other boards on purpose.
    ('internships', (select jsonb_agg(to_jsonb(t) order by id) from public.internships t where t.board_id = 'stripe')),
    ('auth_users', (select jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email) order by u.id) from auth.users u)),
    ('resume_bucket', (select jsonb_agg(jsonb_build_object('id', bk.id, 'public', bk.public, 'file_size_limit', bk.file_size_limit,
      'allowed_mime_types', bk.allowed_mime_types)) from storage.buckets bk where bk.id = 'resumes')),
    ('student_policies', (select jsonb_agg(jsonb_build_object('schema', p.schemaname, 'table', p.tablename, 'policy', p.policyname,
        'cmd', p.cmd, 'roles', p.roles, 'qual', p.qual, 'with_check', p.with_check) order by p.schemaname, p.tablename, p.policyname)
      from pg_policies p where (p.schemaname = 'public' and p.tablename in ('profiles', 'questionnaire_responses', 'resumes', 'profile_entries',
        'employer_answers', 'voluntary_disclosures', 'saved_internships', 'internships')) or (p.schemaname = 'storage' and p.tablename = 'objects'))),
    ('student_table_grants', (select jsonb_agg(jsonb_build_object('table', g.table_name, 'grantee', g.grantee, 'privilege', g.privilege_type)
        order by g.table_name, g.grantee, g.privilege_type) from information_schema.role_table_grants g
      where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated') and g.table_name in ('profiles', 'questionnaire_responses',
        'resumes', 'profile_entries', 'employer_answers', 'voluntary_disclosures', 'saved_internships', 'internships'))),
    ('pipeline_registry', (select jsonb_build_object('sources', (select count(*) from public.employer_discovery_sources),
        'boards', (select count(*) from public.employer_boards), 'companies', (select count(*) from public.employer_companies))))
  ) as v(item, data);
end $fn$;
revoke all on function applyra_test.capture() from public, anon, authenticated, service_role;

delete from applyra_test.snapshot where label = 'before_0006';
insert into applyra_test.snapshot (label, item, data) select 'before_0006', c.item, c.data from applyra_test.capture() c;

commit;

select 'STEP 3 DONE: synthetic data seeded and snapshot taken. Next: run migration 0006.' as result,
  (select count(*) from public.internships where is_active and is_approved) as approved_stripe_like_listings,
  (select count(*) from public.saved_internships) as bookmarks,
  (select count(*) from applyra_test.snapshot where label = 'before_0006') as snapshot_items;
