-- =============================================================================
-- OPTIONAL — RESET THE TEST PROJECT TO EMPTY so steps 1–9 can be repeated.
-- "applyra test" ONLY. Never needed for production, and refuses to run there:
--   * the applyra_test marker must exist, AND
--   * every account in the project must be one of the synthetic @applyra-test.invalid ones.
-- Removes every table and function created by steps 1–9 and migrations 0001–0006,
-- plus the synthetic accounts. The private "resumes" storage bucket and its policies
-- are left in place (migration 0001 safely reuses them).
-- =============================================================================
begin;
do $$
begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: not the prepared Applyra test project (marker missing). Nothing was changed.';
  end if;
  if exists (select 1 from auth.users where email is null or email not like '%@applyra-test.invalid') then
    raise exception 'STOP: this project has accounts that are not synthetic test accounts. Nothing was changed.';
  end if;
end $$;

drop function if exists public.pipeline_admin_overview();
drop function if exists public.manual_refresh_internship_board(text, text, text, timestamptz, jsonb);
drop function if exists public.internship_pipeline_v2(text, jsonb);
drop function if exists public.internship_pipeline(text, jsonb);
drop function if exists public.pipeline_policy_expiring(jsonb);
drop table if exists public.internship_publication_audit, public.internship_missing_observations, public.internship_pipeline_events,
  public.internship_pipeline_runs, public.employer_policy_audit, public.employer_board_provenance, public.employer_boards,
  public.employer_companies, public.employer_discovery_sources, public.internship_pipeline_control, public.pipeline_admins,
  public.saved_internships, public.internship_import_boards, public.internships cascade;
drop function if exists public.pipeline_can_publish(text, text);
drop function if exists public.pipeline_effective_policy(uuid);
drop function if exists public.pipeline_policy_allows(jsonb, text);
drop function if exists public.refresh_internship_board(text, text, text, timestamptz, jsonb);
drop table if exists public.voluntary_disclosures, public.employer_answers, public.profile_entries, public.resumes,
  public.questionnaire_responses, public.profiles cascade;
delete from auth.users where email like '%@applyra-test.invalid';
drop schema applyra_test cascade;
commit;

select 'RESET DONE: the test project is empty again. Start from 00_preflight.sql.' as result,
  (select count(*) from pg_tables where schemaname = 'public') as public_tables_left;
