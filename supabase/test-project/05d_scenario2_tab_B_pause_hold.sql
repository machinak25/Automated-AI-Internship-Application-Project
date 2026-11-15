-- =============================================================================
-- STEP 8d — SCENARIO 2, TAB B ("a pause is being committed when a worker arrives").
-- First run 05a_concurrency_prepare.sql again. Then click Run here FIRST, and
-- within 20 seconds run 05e in Tab A.
-- This tab pauses imports and holds its transaction open for 20 s before committing.
-- =============================================================================
begin;
do $$ begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the Applyra test project.'; end if;
end $$;
insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'B_pause_started');
select public.internship_pipeline_v2('set_control', '{"importsPaused": true, "reason": "TEST STEP 8 scenario 2: pause committed while a worker waits"}') as pause_result;
insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'B_pause_written_lock_held');
select pg_sleep(20);
insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'B_about_to_commit');
commit;
select 'Tab B finished scenario 2' as result, clock_timestamp() as finished_at;
