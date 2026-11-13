-- =============================================================================
-- STEP 0 — PREFLIGHT (read-only). Run in the "applyra test" project ONLY.
-- This query changes nothing. It shows whether this project is the empty test
-- project and whether the SQL Editor's role can simulate students and the backend.
-- =============================================================================
select
  case
    when to_regclass('applyra_test.environment') is not null
      then 'ALREADY PREPARED: this is the Applyra test project. Continue from the step you reached.'
    when to_regclass('public.profiles') is null and to_regclass('public.internships') is null
         and to_regclass('public.questionnaire_responses') is null
      then 'EMPTY: safe to continue with 01_foundation.sql'
    else 'STOP: this project already has Applyra tables. Do not continue; share this result.'
  end as verdict,
  current_database() as database,
  current_user as sql_editor_role,
  session_user as session_role,
  (select rolsuper from pg_roles where rolname = current_user) as is_superuser,
  pg_has_role(current_user, 'anon', 'member') as can_act_as_anon,
  pg_has_role(current_user, 'authenticated', 'member') as can_act_as_student,
  pg_has_role(current_user, 'service_role', 'member') as can_act_as_backend,
  (select count(*) from auth.users) as existing_auth_users,
  to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null as has_storage,
  to_regprocedure('auth.uid()') is not null as has_auth_uid,
  (select coalesce(string_agg(tablename, ', ' order by tablename), '(none)') from pg_tables where schemaname = 'public') as public_tables,
  (select coalesce(string_agg(proname, ', ' order by proname), '(none)') from pg_proc where pronamespace = 'public'::regnamespace) as public_functions,
  split_part(version(), ' ', 2) as postgres_version;
