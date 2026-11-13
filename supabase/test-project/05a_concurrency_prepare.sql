-- =============================================================================
-- STEP 8a — PREPARE A CONCURRENCY SCENARIO. "applyra test" ONLY.
-- Run this before EACH scenario (8b/8c, then again before 8d/8e).
--
-- Gives a synthetic board (ashby/applyra_test_concurrency) a fresh 15-minute work
-- lease held by a fixed test run, and resumes IMPORTS so a worker could write.
-- Publishing stays paused, and this synthetic board's TEST-ONLY permission has
-- publish = false, so nothing from it can ever be shown. Step 9 pauses imports again.
-- =============================================================================
begin;

do $$
begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: not the prepared Applyra test project (marker missing). Nothing was changed.';
  end if;
  if to_regprocedure('applyra_test.rows(text,integer,integer)') is null then
    raise exception 'STOP: run 03_verify_0006.sql first (it installs the test helpers). Nothing was changed.';
  end if;
end $$;

do $prep$
declare
  v_run constant uuid := '0c0c0c0c-0000-4000-8000-000000000001';
  v_claimed jsonb; v_board uuid;
begin
  perform public.internship_pipeline_v2('set_control', '{"importsPaused": false, "reason": "TEST STEP 8: concurrency scenario"}');
  insert into public.internship_pipeline_runs (id) values (v_run) on conflict do nothing;
  perform public.internship_pipeline_v2('configure', jsonb_build_object('config', jsonb_build_object('version', 1, 'boards', '[]'::jsonb,
    'sources', jsonb_build_array(jsonb_build_object('id', 'applyra-test-concurrency', 'kind', 'json_feed',
      'url', 'https://feeds.example.com/applyra-test-concurrency.json', 'enabled', true, 'autoOnboard', true,
      'intervalHours', 24, 'boardIntervalHours', 24, 'policy', jsonb_build_object('status', 'approved', 'scope', 'all_records',
        'discover', true, 'apiAccess', true, 'store', true, 'publish', false,
        'evidence', 'SYNTHETIC TEST PROJECT ONLY (publish=false)', 'reviewedBy', 'Applyra test suite', 'expiresAt', '2027-05-01T00:00:00Z'))))));
  -- Only this synthetic source and board are due; everything else waits.
  update public.employer_discovery_sources set
    next_check_at = case when id = 'applyra-test-concurrency' then now() else greatest(next_check_at, now() + interval '1 day') end,
    lease = case when id = 'applyra-test-concurrency' then null else lease end,
    lease_until = case when id = 'applyra-test-concurrency' then null else lease_until end;
  update public.employer_boards set next_check_at = greatest(next_check_at, now() + interval '1 day') where board_id <> 'applyra_test_concurrency';
  v_claimed := public.internship_pipeline_v2('claim_sources', jsonb_build_object('runId', v_run, 'limit', 1));
  if v_claimed->0->>'id' is distinct from 'applyra-test-concurrency' then raise exception 'Synthetic source not claimed: %', v_claimed; end if;
  perform public.internship_pipeline_v2('ingest', jsonb_build_object('runId', v_run, 'sourceId', 'applyra-test-concurrency', 'complete', true,
    'candidates', jsonb_build_array(jsonb_build_object('company', 'Synthetic Concurrency Employer',
      'careerUrl', 'https://jobs.ashbyhq.com/applyra_test_concurrency', 'provider', 'ashby', 'boardId', 'applyra_test_concurrency', 'region', 'global'))));
  select id into strict v_board from public.employer_boards where provider = 'ashby' and board_id = 'applyra_test_concurrency';
  update public.employer_boards set enabled = true, blocked = false, next_check_at = now(), lease = null, lease_until = null where id = v_board;
  v_claimed := public.internship_pipeline_v2('claim_boards', jsonb_build_object('runId', v_run, 'limit', 1));
  if v_claimed->0->>'id' is distinct from v_board::text then raise exception 'Synthetic board not claimed: %', v_claimed; end if;
  insert into applyra_test.concurrency_log (scenario, event) values ('prepare', 'lease granted until ' || (select lease_until from public.employer_boards where id = v_board));
end $prep$;

commit;

select 'READY: the synthetic board is leased for 15 minutes. Imports are resumed (test only); publishing is still paused.' as result,
  (select lease_until from public.employer_boards where board_id = 'applyra_test_concurrency') as lease_until,
  (select imports_paused from public.internship_pipeline_control where id) as imports_paused,
  (select publishing_paused from public.internship_pipeline_control where id) as publishing_paused;
