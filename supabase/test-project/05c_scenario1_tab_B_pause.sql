-- =============================================================================
-- STEP 8c — SCENARIO 1, TAB B. Run within 20 seconds AFTER starting 05b in Tab A.
-- Expected: this tab shows "Running..." until Tab A finishes, then returns.
-- =============================================================================
do $$ begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the Applyra test project.'; end if;
  insert into applyra_test.concurrency_log (scenario, event) values ('S1', 'B_pause_requested');
end $$;
select public.internship_pipeline_v2('set_control', '{"importsPaused": true, "reason": "TEST STEP 8 scenario 1: pause while a worker is mid-write"}') as pause_result;
insert into applyra_test.concurrency_log (scenario, event) values ('S1', 'B_pause_returned');
select 'Tab B finished scenario 1' as result, clock_timestamp() as finished_at;
