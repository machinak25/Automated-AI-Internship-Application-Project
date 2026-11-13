-- =============================================================================
-- STEP 9 — FINAL STATE AND FULL REPORT. "applyra test" ONLY. Repeatable.
-- Pauses imports again, switches the synthetic concurrency board off, confirms
-- publishing is still paused and only the Stripe-like listings are public, and
-- returns one combined report to copy back.
-- =============================================================================
begin;
do $final$
declare r jsonb := '[]'::jsonb; v jsonb; n bigint; me text := current_user;
begin
  if to_regclass('applyra_test.environment') is null then raise exception 'STOP: not the prepared Applyra test project. Nothing was changed.'; end if;
  if coalesce((select not imports_paused from public.internship_pipeline_control where id), true) then
    perform public.internship_pipeline_v2('set_control', '{"importsPaused": true, "reason": "TEST STEP 9: imports paused at the end of testing"}');
  end if;
  update public.employer_boards set enabled = false where board_id = 'applyra_test_concurrency' and enabled;

  select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused) into v from public.internship_pipeline_control where id;
  r := r || applyra_test.ok('F1 imports are paused', v->>'imports' = 'true', v::text);
  r := r || applyra_test.ok('F2 automatic publishing is still paused (never enabled outside rolled-back tests)', v->>'publishing' = 'true', v::text);
  r := r || applyra_test.ok('F3 no board can publish', (select count(*) from public.employer_boards where public.pipeline_can_publish(provider, board_id)) = 0);
  r := r || applyra_test.ok('F4 no enabled board remains', (select count(*) from public.employer_boards where enabled) = 0,
    (select count(*) from public.employer_boards where enabled)::text);
  r := r || applyra_test.ok('F5 the 11 directory boards are registered, disabled and without permissions',
    (select count(*) from public.employer_boards where source_id = 'applyra-test-directory-01' and not enabled and policy is null) = 11);
  perform applyra_test.claims('anon', null); execute 'set local role anon';
  execute 'select count(*) from public.internships' into n;
  execute format('set local role %I', me);
  r := r || applyra_test.ok('F6 visitors see exactly the 2 approved Stripe-like listings', n = 2, n::text);
  r := r || applyra_test.ok('F7 Stripe-like listings and student data still match the pre-0006 snapshot',
    not exists (select 1 from applyra_test.snapshot s join applyra_test.capture() c on c.item = s.item
      where s.label = 'before_0006' and s.item <> 'pipeline_registry' and c.data is distinct from s.data));
  delete from applyra_test.results where suite = 'supabase_final';
  insert into applyra_test.results (suite, test, passed, detail)
    select 'supabase_final', el->>'test', (el->>'passed')::boolean, el->>'detail' from jsonb_array_elements(r) el;
end $final$;
commit;

with latest_0006 as (
  select * from applyra_test.results where suite = 'supabase_0006'
    and recorded_at = (select max(recorded_at) from applyra_test.results where suite = 'supabase_0006')
), lines as (
  select 1 as part, id, passed, test, detail from latest_0006
  union all select 2, id, passed, test, detail from applyra_test.results where suite = 'supabase_concurrency'
  union all select 3, id, passed, test, detail from applyra_test.results where suite = 'supabase_final'
)
select
  'Supabase test project — ' || to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC — ' ||
    (select count(*) filter (where passed) from lines) || ' passed, ' || (select count(*) filter (where not passed) from lines) || ' not passed' as summary,
  (select string_agg(case part when 1 then '[0006] ' when 2 then '[concurrency] ' else '[final] ' end ||
     case when passed then 'PASS  ' else 'FAIL  ' end || test || case when not passed then coalesce('  [' || left(detail, 200) || ']', '') else '' end,
     E'\n' order by part, id) from lines) as report,
  (select data::text from applyra_test.snapshot where label = 'step7' and item = 'ingest_result') as step7_directory_batch,
  split_part(version(), ' ', 2) as postgres_version;
