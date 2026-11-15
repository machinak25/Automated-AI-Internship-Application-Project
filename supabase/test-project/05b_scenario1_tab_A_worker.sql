-- =============================================================================
-- STEP 8b — SCENARIO 1, TAB A ("a worker is mid-write when a pause arrives").
-- Click Run here FIRST, then within 20 seconds run 05c in Tab B.
-- This tab writes 5 synthetic listings and then holds its transaction open for 20 s.
-- Expected: Tab B's pause does not return until this tab finishes.
-- =============================================================================
begin;
do $$ begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the Applyra test project.'; end if;
end $$;
insert into applyra_test.concurrency_log (scenario, event) values ('S1', 'A_refresh_started');
select public.internship_pipeline_v2('refresh', jsonb_build_object(
  'runId', '0c0c0c0c-0000-4000-8000-000000000001',
  'boardId', (select id from public.employer_boards where provider = 'ashby' and board_id = 'applyra_test_concurrency'),
  'startedAt', clock_timestamp(),
  'snapshot', jsonb_build_object('complete', true, 'total', 50, 'rows', applyra_test.rows('conc_s1', 5)))) as refresh_result;
insert into applyra_test.concurrency_log (scenario, event) values ('S1', 'A_refresh_written_lock_held');
select pg_sleep(20);
insert into applyra_test.concurrency_log (scenario, event) values ('S1', 'A_about_to_commit');
commit;
select 'Tab A finished scenario 1' as result, clock_timestamp() as finished_at;
