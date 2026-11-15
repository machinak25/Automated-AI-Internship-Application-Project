-- =============================================================================
-- STEP 8f — JUDGE THE CONCURRENCY SCENARIOS. "applyra test" ONLY. Repeatable.
-- Reads the timestamps both tabs recorded and the resulting data. A scenario only
-- PASSES if the two tabs really overlapped; otherwise it is INCONCLUSIVE (rerun it).
-- =============================================================================
do $judge$
declare
  r jsonb := '[]'::jsonb;
  s1_a_start timestamptz; s1_a_commit timestamptz; s1_b_req timestamptz; s1_b_ret timestamptz;
  s2_b_start timestamptz; s2_b_commit timestamptz; s2_a_req timestamptz; s2_a_out text; s2_a_out_at timestamptz;
  overlap boolean; n bigint; me text := current_user;
begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the Applyra test project.'; end if;
  select max(at) filter (where event = 'A_refresh_started'), max(at) filter (where event = 'A_about_to_commit'),
         max(at) filter (where event = 'B_pause_requested'), max(at) filter (where event = 'B_pause_returned')
    into s1_a_start, s1_a_commit, s1_b_req, s1_b_ret from applyra_test.concurrency_log where scenario = 'S1';
  select max(at) filter (where event = 'B_pause_started'), max(at) filter (where event = 'B_about_to_commit'),
         max(at) filter (where event = 'A_refresh_requested')
    into s2_b_start, s2_b_commit, s2_a_req from applyra_test.concurrency_log where scenario = 'S2';
  select event, at into s2_a_out, s2_a_out_at from applyra_test.concurrency_log
    where scenario = 'S2' and (event like 'A_refresh_refused%' or event = 'A_refresh_WROTE') order by id desc limit 1;

  -- Scenario 1: the pause was requested while the worker held its lock, and only returned after the worker committed.
  overlap := s1_b_req is not null and s1_a_start is not null and s1_a_commit is not null and s1_b_req > s1_a_start and s1_b_req < s1_a_commit;
  r := r || applyra_test.ok(case when overlap then 'C1 scenario 1: the tabs overlapped' else 'C1 scenario 1 INCONCLUSIVE: tabs did not overlap (rerun 8a, 8b, 8c)' end,
    overlap, format('A %s..%s, B requested %s', s1_a_start, s1_a_commit, s1_b_req));
  if overlap then
    r := r || applyra_test.ok('C1 the pause waited until the in-flight worker committed (no write after the pause)', s1_b_ret >= s1_a_commit,
      format('worker committed ~%s, pause returned %s', s1_a_commit, s1_b_ret));
  end if;
  select count(*) into n from public.internships where board_id = 'applyra_test_concurrency' and external_id like 'conc\_s1\_%';
  r := r || applyra_test.ok('C1 the worker''s pre-pause write is stored (5 synthetic listings)', n = 5, n::text);

  -- Scenario 2: the worker arrived while the pause was uncommitted, waited, and was refused once the pause committed.
  overlap := s2_a_req is not null and s2_b_start is not null and s2_b_commit is not null and s2_a_req > s2_b_start and s2_a_req < s2_b_commit;
  r := r || applyra_test.ok(case when overlap then 'C2 scenario 2: the tabs overlapped' else 'C2 scenario 2 INCONCLUSIVE: tabs did not overlap (rerun 8a, 8d, 8e)' end,
    overlap, format('pause %s..%s, worker requested %s', s2_b_start, s2_b_commit, s2_a_req));
  if overlap then
    r := r || applyra_test.ok('C2 the waiting worker was refused after the pause committed', s2_a_out like 'A_refresh_refused%paused%'
      and s2_a_out_at >= s2_b_commit, format('%s at %s', s2_a_out, s2_a_out_at));
  end if;
  select count(*) into n from public.internships where board_id = 'applyra_test_concurrency' and external_id like 'conc\_s2\_%';
  r := r || applyra_test.ok('C2 nothing from the refused worker was written', n = 0 and coalesce(s2_a_out, '') <> 'A_refresh_WROTE', n::text);

  -- Nothing from the synthetic board is visible (publishing paused, and its test permission has publish=false).
  perform applyra_test.claims('anon', null); execute 'set local role anon';
  execute 'select count(*) from public.internships where board_id = ''applyra_test_concurrency''' into n;
  execute format('set local role %I', me);
  r := r || applyra_test.ok('C3 visitors see none of the synthetic concurrency listings', n = 0, n::text);

  delete from applyra_test.results where suite = 'supabase_concurrency';
  insert into applyra_test.results (suite, test, passed, detail)
    select 'supabase_concurrency', el->>'test', (el->>'passed')::boolean, el->>'detail' from jsonb_array_elements(r) el;
end $judge$;

select (select count(*) filter (where passed) from applyra_test.results where suite = 'supabase_concurrency') || ' passed, ' ||
       (select count(*) filter (where not passed) from applyra_test.results where suite = 'supabase_concurrency') || ' not passed' as summary,
  (select string_agg(case when passed then 'PASS  ' else 'FAIL  ' end || test || coalesce('  [' || left(detail, 200) || ']', ''), E'\n' order by id)
     from applyra_test.results where suite = 'supabase_concurrency') as report;
