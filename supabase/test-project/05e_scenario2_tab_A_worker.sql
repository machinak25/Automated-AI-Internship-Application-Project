-- =============================================================================
-- STEP 8e — SCENARIO 2, TAB A. Run within 20 seconds AFTER starting 05d in Tab B.
-- Expected: this tab waits until Tab B commits, then the worker's write is REFUSED
-- ("Pipeline imports are paused"). The outcome is logged either way.
-- =============================================================================
do $worker$
declare e text;
begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the Applyra test project.'; end if;
  insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'A_refresh_requested');
  begin
    perform public.internship_pipeline_v2('refresh', jsonb_build_object(
      'runId', '0c0c0c0c-0000-4000-8000-000000000001',
      'boardId', (select id from public.employer_boards where provider = 'ashby' and board_id = 'applyra_test_concurrency'),
      'startedAt', clock_timestamp(),
      'snapshot', jsonb_build_object('complete', true, 'total', 50, 'rows', applyra_test.rows('conc_s2', 6))));
    insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'A_refresh_WROTE');
  exception when others then
    e := sqlerrm;
    insert into applyra_test.concurrency_log (scenario, event) values ('S2', 'A_refresh_refused: ' || e);
  end;
end $worker$;
select event, at from applyra_test.concurrency_log where scenario = 'S2' order by id desc limit 1;
