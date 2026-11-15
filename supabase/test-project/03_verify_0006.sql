-- =============================================================================
-- STEP 6 — VERIFY MIGRATION 0006 ON SUPABASE. Run in the "applyra test" project ONLY,
-- after 0006. Repeatable.
--
-- Every test runs inside its own sub-transaction that is ROLLED BACK at the end, so
-- the suite leaves no trace except one row per check in applyra_test.results. All
-- data is synthetic. Pauses that a test lifts are restored by the rollback.
-- The final query returns a copy-paste report.
-- =============================================================================

do $$
begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: not the prepared Applyra test project (marker missing). Nothing was changed.';
  end if;
  if to_regprocedure('public.internship_pipeline_v2(text,jsonb)') is null then
    raise exception 'STOP: migration 0006 is not installed yet. Nothing was changed.';
  end if;
  if not exists (select 1 from applyra_test.snapshot where label = 'before_0006') then
    raise exception 'STOP: run 02_seed_before_0006.sql before migration 0006. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------- test helpers
create or replace function applyra_test.ok(p_test text, p_passed boolean, p_detail text default null) returns jsonb
language sql immutable as $$ select jsonb_build_object('test', p_test, 'passed', coalesce(p_passed, false), 'detail', p_detail) $$;

-- Listing rows in the importer's normalized shape (example.com links only).
create or replace function applyra_test.rows(p_prefix text, p_n integer, p_from integer default 0) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('external_id', p_prefix || '_' || i, 'title', 'Synthetic Engineering Intern',
    'location', null, 'work_mode', null, 'category', 'engineering', 'opportunity_type', 'internship', 'description', 'Synthetic fixture',
    'source_url', 'https://example.com/job/' || p_prefix || '/' || i, 'application_url', 'https://example.com/apply/' || p_prefix || '/' || i,
    'published_at', null, 'application_deadline', null) order by i), '[]'::jsonb)
  from generate_series(p_from, p_from + p_n - 1) i
$$;

create or replace function applyra_test.v2(p_action text, p_payload jsonb default '{}') returns jsonb
language sql as $$ select public.internship_pipeline_v2(p_action, p_payload) $$;

-- Sets the JWT claims Supabase's auth.uid() reads; the caller then switches role.
create or replace function applyra_test.claims(p_role text, p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (case when p_user is null then jsonb_build_object('role', p_role)
    else jsonb_build_object('sub', p_user, 'role', p_role) end)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  perform set_config('request.jwt.claim.role', p_role, true);
end $$;

-- Returns NULL when the statement succeeds, otherwise its error message.
create or replace function applyra_test.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then return sqlerrm;
end $$;

-- An enabled board on a synthetic source whose (TEST-ONLY) policy authorizes it,
-- registered through the real pipeline actions and claimed by p_run.
create or replace function applyra_test.authorized_board(p_run uuid, p_slug text, p_policy jsonb default null) returns uuid
language plpgsql as $$
declare
  v_policy jsonb := coalesce(p_policy, jsonb_build_object('status', 'approved', 'scope', 'all_records', 'discover', true,
    'apiAccess', true, 'store', true, 'publish', true, 'evidence', 'SYNTHETIC TEST PROJECT ONLY', 'reviewedBy', 'Test suite',
    'expiresAt', '2099-01-01T00:00:00Z'));
  v_source text := 'applyra_test_src_' || p_slug;
  v_board uuid; v_claimed jsonb;
begin
  perform applyra_test.v2('set_control', jsonb_build_object('importsPaused', false, 'reason', 'TEST SUITE: synthetic board (rolled back)'));
  -- Isolation: nothing else is due while this test runs.
  update public.employer_boards set next_check_at = now() + interval '30 days';
  update public.employer_discovery_sources set next_check_at = now() + interval '30 days';
  insert into public.internship_pipeline_runs (id) values (p_run) on conflict do nothing;
  perform applyra_test.v2('configure', jsonb_build_object('config', jsonb_build_object('version', 1, 'boards', '[]'::jsonb,
    'sources', jsonb_build_array(jsonb_build_object('id', v_source, 'kind', 'json_feed', 'url', 'https://feeds.example.com/' || p_slug || '.json',
      'enabled', true, 'autoOnboard', true, 'intervalHours', 24, 'boardIntervalHours', 24, 'policy', v_policy)))));
  update public.employer_discovery_sources set next_check_at = now(), lease = null, lease_until = null where id = v_source;
  v_claimed := applyra_test.v2('claim_sources', jsonb_build_object('runId', p_run, 'limit', 1));
  if v_claimed->0->>'id' is distinct from v_source then raise exception 'test setup: source not claimed'; end if;
  perform applyra_test.v2('ingest', jsonb_build_object('runId', p_run, 'sourceId', v_source, 'complete', true,
    'candidates', jsonb_build_array(jsonb_build_object('company', 'Synthetic Employer ' || p_slug,
      'careerUrl', 'https://jobs.ashbyhq.com/' || p_slug, 'provider', 'ashby', 'boardId', p_slug, 'region', 'global'))));
  select id into strict v_board from public.employer_boards where provider = 'ashby' and board_id = p_slug;
  perform applyra_test.lease(p_run, v_board);
  return v_board;
end $$;

create or replace function applyra_test.lease(p_run uuid, p_board uuid) returns void language plpgsql as $$
declare v_claimed jsonb;
begin
  update public.employer_boards set next_check_at = now(), lease = null, lease_until = null where id = p_board;
  v_claimed := applyra_test.v2('claim_boards', jsonb_build_object('runId', p_run, 'limit', 1));
  if v_claimed->0->>'id' is distinct from p_board::text then raise exception 'test setup: board not claimed'; end if;
end $$;

create or replace function applyra_test.refresh(p_run uuid, p_board uuid, p_total integer, p_rows jsonb) returns jsonb
language sql as $$ select applyra_test.v2('refresh', jsonb_build_object('runId', p_run, 'boardId', p_board,
  'startedAt', clock_timestamp(), 'snapshot', jsonb_build_object('complete', true, 'total', p_total, 'rows', p_rows))) $$;

create or replace function applyra_test.no_matches(p_run uuid, p_board uuid, p_total integer) returns jsonb
language sql as $$ select applyra_test.v2('record_no_matches', jsonb_build_object('runId', p_run, 'boardId', p_board,
  'snapshot', jsonb_build_object('complete', true, 'total', p_total, 'rows', '[]'::jsonb))) $$;

-- Moves a board's evidence back in time, as if checks had been days apart.
create or replace function applyra_test.age(p_board uuid, p_hours integer) returns void language plpgsql as $$
begin
  update public.employer_boards set zero_match_streak_started_at = zero_match_streak_started_at - make_interval(hours => p_hours),
    zero_match_last_evidence_at = zero_match_last_evidence_at - make_interval(hours => p_hours) where id = p_board;
  update public.internship_missing_observations o set first_missing_at = o.first_missing_at - make_interval(hours => p_hours),
    last_missing_at = o.last_missing_at - make_interval(hours => p_hours)
    from public.internships i, public.employer_boards b
    where i.id = o.internship_id and b.id = p_board and i.provider = b.provider and i.board_id = b.board_id;
end $$;

revoke all on all functions in schema applyra_test from public, anon, authenticated, service_role;
-- Only the pure result builder may be called while the suite is acting as a visitor,
-- student or backend role. No applyra_test table or other helper is exposed.
grant usage on schema applyra_test to anon, authenticated, service_role;
grant execute on function applyra_test.ok(text, boolean, text) to anon, authenticated, service_role;

-- ------------------------------------------------------------------ the suite
do $suite$
declare
  me text := current_user;
  r jsonb := '[]'::jsonb;
  t text; e text; run uuid; b uuid; res jsonb; v jsonb; n bigint; n2 bigint; x text; arr integer[]; ok boolean;
  student_a constant uuid := 'a0000000-0000-4000-8000-00000000000a';
  student_b constant uuid := 'b0000000-0000-4000-8000-00000000000b';
  admin_c constant uuid := 'c0000000-0000-4000-8000-00000000000c';
  stripe_rows jsonb;
  control_before jsonb := (select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused)
    from public.internship_pipeline_control where id);
begin
  -- ===================================================== S0 environment
  r := r || applyra_test.ok('S0 SQL Editor role can act as anon, student and backend roles',
    pg_has_role(me, 'anon', 'member') and pg_has_role(me, 'authenticated', 'member') and pg_has_role(me, 'service_role', 'member'), 'role=' || me);
  r := r || applyra_test.ok('S0 migration 0006 revision 2 installed', applyra_test.v2('version') = '{"version": 6, "revision": 2}'::jsonb,
    applyra_test.v2('version')::text);

  -- ===================================================== S1 preservation
  for x, v in select s.item, s.data from applyra_test.snapshot s where s.label = 'before_0006' order by s.item loop
    if x = 'pipeline_registry' and exists (select 1 from applyra_test.snapshot where label = 'step7') then
      -- Step 7 registers boards on purpose; this check only means something before it.
      r := r || applyra_test.ok('S1 unchanged by 0006: pipeline_registry', true, 'not re-checked: step 7 has since registered boards (expected)');
    else
      r := r || applyra_test.ok('S1 unchanged by 0006: ' || x, (select c.data from applyra_test.capture() c where c.item = x) is not distinct from v);
    end if;
  end loop;

  -- ===================================================== S2 install state, privileges
  select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused, 'by', updated_by) into v
    from public.internship_pipeline_control where id;
  r := r || applyra_test.ok('S2 control row installed with imports AND publishing paused',
    v->>'imports' = 'true' and v->>'publishing' = 'true', coalesce(v::text, 'row missing'));
  r := r || applyra_test.ok('S2 both pause columns default to paused',
    (select string_agg(column_default, ',' order by column_name) from information_schema.columns where table_schema = 'public'
      and table_name = 'internship_pipeline_control' and column_name in ('imports_paused', 'publishing_paused')) = 'true,true');
  select jsonb_object_agg(k, has_function_privilege(rl, fn, 'execute')) into v from (values
    ('anon.v2', 'anon', 'public.internship_pipeline_v2(text,jsonb)'), ('anon.v1', 'anon', 'public.internship_pipeline(text,jsonb)'),
    ('anon.refresh', 'anon', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)'),
    ('anon.manual', 'anon', 'public.manual_refresh_internship_board(text,text,text,timestamptz,jsonb)'),
    ('anon.overview', 'anon', 'public.pipeline_admin_overview()'),
    ('authenticated.v2', 'authenticated', 'public.internship_pipeline_v2(text,jsonb)'), ('authenticated.v1', 'authenticated', 'public.internship_pipeline(text,jsonb)'),
    ('authenticated.refresh', 'authenticated', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)'),
    ('authenticated.manual', 'authenticated', 'public.manual_refresh_internship_board(text,text,text,timestamptz,jsonb)'),
    ('authenticated.overview', 'authenticated', 'public.pipeline_admin_overview()'),
    ('service_role.v2', 'service_role', 'public.internship_pipeline_v2(text,jsonb)'), ('service_role.v1', 'service_role', 'public.internship_pipeline(text,jsonb)'),
    ('service_role.refresh', 'service_role', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)'),
    ('service_role.manual', 'service_role', 'public.manual_refresh_internship_board(text,text,text,timestamptz,jsonb)')
  ) f(k, rl, fn);
  r := r || applyra_test.ok('S2 function privileges: students none, backend only v2 + manual importer',
    v = '{"anon.v1": false, "anon.v2": false, "anon.manual": false, "anon.refresh": false, "anon.overview": false,
          "authenticated.v1": false, "authenticated.v2": false, "authenticated.manual": false, "authenticated.refresh": false,
          "authenticated.overview": true, "service_role.v1": false, "service_role.v2": true, "service_role.manual": true,
          "service_role.refresh": false}'::jsonb, v::text);
  r := r || applyra_test.ok('S2 students have no table privileges on control/admin/registry/audit tables',
    not exists (select 1 from (values ('internship_pipeline_control'), ('pipeline_admins'), ('employer_boards'), ('employer_companies'),
      ('employer_discovery_sources'), ('internship_publication_audit'), ('internship_pipeline_events'), ('internship_missing_observations')) tb(name),
      (values ('anon'), ('authenticated')) rl(name)
      where has_table_privilege(rl.name, 'public.' || tb.name, 'select') or has_table_privilege(rl.name, 'public.' || tb.name, 'update')));
  r := r || applyra_test.ok('S2 row level security enabled on every pipeline and student table',
    not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
      and c.relname in ('internship_pipeline_control', 'pipeline_admins', 'employer_boards', 'employer_companies', 'employer_discovery_sources',
        'employer_board_provenance', 'internship_pipeline_runs', 'internship_pipeline_events', 'internship_publication_audit',
        'employer_policy_audit', 'internship_missing_observations', 'internships', 'saved_internships', 'profiles',
        'questionnaire_responses', 'resumes', 'profile_entries', 'employer_answers', 'voluntary_disclosures')));
  r := r || applyra_test.ok('S2 definer functions pin an empty search_path',
    not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
      and proname in ('internship_pipeline_v2', 'manual_refresh_internship_board', 'pipeline_admin_overview', 'pipeline_can_publish')
      and not coalesce(proconfig, '{}') @> array['search_path=""']));

  -- ===================================================== S3 student and visitor access (RLS)
  begin
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n;
    r := r || applyra_test.ok('S3 visitors see exactly the 2 approved, active Stripe-like listings', n = 2, n::text);
    begin execute 'select count(*) from public.profiles' into n2; exception when others then n2 := 0; end;
    r := r || applyra_test.ok('S3 visitors see no profiles', n2 = 0, n2::text);
    begin execute 'insert into public.internships(provider,board_id,external_id,company,title,opportunity_type,source_url,application_url,last_verified_at,is_approved) values (''ashby'',''x'',''x'',''X'',''X'',''internship'',''https://example.com/x'',''https://example.com/x'',now(),true)'; e := null;
    exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 visitors cannot insert listings', e is not null, e);
    begin perform public.internship_pipeline_v2('status'); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 visitors cannot call the pipeline', e ~* 'permission denied', e);

    execute format('set local role %I', me);
    perform applyra_test.claims('authenticated', student_a); execute 'set local role authenticated';
    execute 'select count(*) from public.profiles' into n;
    execute 'select count(*) from public.profiles where user_id = ''b0000000-0000-4000-8000-00000000000b''' into n2;
    r := r || applyra_test.ok('S3 student A sees only their own profile', n = 1 and n2 = 0, n || '/' || n2);
    execute 'select count(*) from public.saved_internships' into n;
    r := r || applyra_test.ok('S3 student A sees only their own bookmark', n = 1, n::text);
    execute 'select count(*) from public.resumes' into n; execute 'select count(*) from public.questionnaire_responses' into n2;
    r := r || applyra_test.ok('S3 student A sees only their own resume and questionnaire', n = 1 and n2 = 1, n || '/' || n2);
    execute 'with u as (update public.profiles set full_name = ''HACKED'' where user_id = ''b0000000-0000-4000-8000-00000000000b'' returning 1) select count(*) from u' into n;
    r := r || applyra_test.ok('S3 student A cannot change student B''s profile', n = 0, n::text);
    begin execute 'insert into public.saved_internships(user_id, internship_id) values (''a0000000-0000-4000-8000-00000000000a'', ''51000000-0000-4000-8000-000000000002'')'; e := null;
    exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 student A can bookmark an approved listing', e is null, e);
    begin execute 'insert into public.saved_internships(user_id, internship_id) values (''a0000000-0000-4000-8000-00000000000a'', ''51000000-0000-4000-8000-000000000003'')'; e := null;
    exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 student A cannot bookmark an unapproved listing', e is not null, e);
    begin execute 'insert into public.saved_internships(user_id, internship_id) values (''b0000000-0000-4000-8000-00000000000b'', ''51000000-0000-4000-8000-000000000001'')'; e := null;
    exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 student A cannot create a bookmark for student B', e is not null, e);
    ok := true;
    foreach x in array array['employer_boards', 'employer_discovery_sources', 'internship_pipeline_control', 'pipeline_admins', 'internship_publication_audit'] loop
      begin execute format('select count(*) from public.%I', x) into n; ok := false; exception when others then null; end;
    end loop;
    r := r || applyra_test.ok('S3 students cannot read registry, control, admin or audit tables', ok);
    begin perform public.manual_refresh_internship_board('greenhouse', 'stripe', 'Stripe', now(), '{}'::jsonb); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 students cannot call the manual importer', e ~* 'permission denied', e);
    begin perform public.pipeline_admin_overview(); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('S3 a non-admin student is refused the admin overview', e ~* 'not authorized', e);

    execute format('set local role %I', me);
    insert into public.pipeline_admins (user_id, note) values (admin_c, 'synthetic admin (rolled back)');
    perform applyra_test.claims('authenticated', admin_c); execute 'set local role authenticated';
    v := public.pipeline_admin_overview();
    r := r || applyra_test.ok('S3 a listed admin gets aggregate counts only (no names, URLs or evidence)',
      v ? 'activePublishedInternships' and v::text !~ '(Stripe|example\.com|SYNTHETIC|Synthetic|"evidence"|reviewedBy|applyra-test|https://)', left(v::text, 300));
    execute format('set local role %I', me);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('S3 unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- ===================================================== S4 problem 3: publishing fails closed
  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p3_publish');
    res := applyra_test.refresh(run, b, 100, applyra_test.rows('p3', 4));
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n; execute format('set local role %I', me);
    r := r || applyra_test.ok('P3 authorized import is stored but withheld while publishing is paused by default',
      (res->>'published')::int = 0 and (res->>'withheld')::int = 4 and n = 2, res::text || ' visible=' || n);
    r := r || applyra_test.ok('P3 the withheld decision is audited as publishing_paused',
      (select count(*) from public.internship_publication_audit where board_id = b and decision = 'withheld' and reason = 'publishing_paused') = 4);
    e := applyra_test.err($q$select public.internship_pipeline_v2('set_control', '{"publishingPaused": false, "reason": "no confirmation"}')$q$);
    r := r || applyra_test.ok('P3 enabling publishing without confirmation is refused', e ~* 'confirmation', e);
    e := applyra_test.err($q$select public.internship_pipeline_v2('set_control', '{"publishingPaused": false, "reason": "wrong", "confirm": "yes"}')$q$);
    r := r || applyra_test.ok('P3 enabling publishing with the wrong phrase is refused', e ~* 'confirmation', e);
    perform applyra_test.v2('set_control', '{"publishingPaused": false, "reason": "TEST: confirmed", "confirm": "enable-automatic-publishing"}');
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n; execute format('set local role %I', me);
    r := r || applyra_test.ok('P3 a confirmed action publishes authorized listings', n = 6, n::text);
    delete from public.internship_pipeline_control;
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n; execute format('set local role %I', me);
    v := applyra_test.v2('control_status');
    r := r || applyra_test.ok('P3 a missing control row hides pipeline listings (Stripe-like stay visible)', n = 2, n::text);
    r := r || applyra_test.ok('P3 a missing control row reports both paused',
      v->>'importsPaused' = 'true' and v->>'publishingPaused' = 'true' and v->>'controlRowPresent' = 'false', v::text);
    r := r || applyra_test.ok('P3 a missing control row hands out no work',
      applyra_test.v2('claim_boards', jsonb_build_object('runId', run, 'limit', 1)) = '[]'::jsonb);
    perform applyra_test.v2('set_control', '{"importsPaused": false, "publishingPaused": false, "reason": "TEST restore", "confirm": "enable-automatic-publishing"}');
    perform applyra_test.v2('configure', jsonb_build_object('config', jsonb_build_object('version', 1, 'boards', '[]'::jsonb,
      'sources', jsonb_build_array((select config from public.employer_discovery_sources where id = 'applyra_test_src_at_p3_publish')
        || jsonb_build_object('policy', jsonb_build_object('status', 'approved', 'scope', 'all_records', 'discover', true, 'apiAccess', true,
          'store', true, 'publish', false, 'evidence', 'SYNTHETIC', 'reviewedBy', 'Test suite', 'expiresAt', '2099-01-01T00:00:00Z'))))));
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n; execute format('set local role %I', me);
    r := r || applyra_test.ok('P3 withdrawing publish permission hides listings even with publishing on', n = 2, n::text);
    r := r || applyra_test.ok('P3 no approval flag was rewritten by pausing or revoking',
      (select count(*) from public.internships where is_approved) = 6);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P3 unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- ===================================================== S5 problem 2: write-time pause
  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p2_pause');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p2', 4));
    perform applyra_test.lease(run, b);
    update public.employer_discovery_sources set next_check_at = now(), lease = null, lease_until = null where id = 'applyra_test_src_at_p2_pause';
    perform applyra_test.v2('claim_sources', jsonb_build_object('runId', run, 'limit', 1));
    select md5(string_agg(id::text || title || is_active || is_approved || last_verified_at, ',' order by id)) into x from public.internships;
    perform applyra_test.v2('set_control', '{"importsPaused": true, "reason": "TEST: pause while a worker holds leases"}');
    e := applyra_test.err(format($q$select applyra_test.refresh(%L, %L, 100, applyra_test.rows('p2', 5))$q$, run, b));
    r := r || applyra_test.ok('P2 a leased worker cannot refresh after the pause', e ~* 'paused', e);
    e := applyra_test.err(format($q$select applyra_test.no_matches(%L, %L, 100)$q$, run, b));
    r := r || applyra_test.ok('P2 a leased worker cannot record zero-match checks after the pause', e ~* 'paused', e);
    e := applyra_test.err(format($q$select applyra_test.v2('ingest', jsonb_build_object('runId', %L::uuid, 'sourceId', 'applyra_test_src_at_p2_pause', 'complete', true, 'candidates', '[]'::jsonb))$q$, run));
    r := r || applyra_test.ok('P2 a leased discovery worker cannot ingest after the pause', e ~* 'paused', e);
    e := applyra_test.err($q$select applyra_test.v2('start', jsonb_build_object('runId', gen_random_uuid()))$q$);
    r := r || applyra_test.ok('P2 no new run can start while paused', e ~* 'paused', e);
    r := r || applyra_test.ok('P2 no work is handed out while paused',
      applyra_test.v2('claim_boards', jsonb_build_object('runId', run, 'limit', 1)) = '[]'::jsonb);
    r := r || applyra_test.ok('P2 no listing changed after the pause', x = (select md5(string_agg(id::text || title || is_active || is_approved || last_verified_at, ',' order by id)) from public.internships));
    select failures into n from public.employer_boards where id = b;
    res := applyra_test.v2('release_board', jsonb_build_object('runId', run, 'boardId', b));
    r := r || applyra_test.ok('P2 the worker can hand its lease back without a failure',
      (res->>'released')::int = 1 and (select lease is null and failures = n from public.employer_boards where id = b), res::text);
    perform applyra_test.claims('service_role', null); execute 'set local role service_role';
    begin perform public.internship_pipeline('claim_boards', jsonb_build_object('runId', run, 'limit', 1)); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('P2 the backend key cannot call the 0005 function directly', e ~* 'permission denied', e);
    begin perform public.refresh_internship_board('ashby', 'at_p2_pause', 'X', now(), '{}'::jsonb); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('P2 the backend key cannot call the 0004 refresh function directly', e ~* 'permission denied', e);
    execute format('set local role %I', me);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P2 unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- The separate manual importer (as the backend key).
  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p2_manual');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p2m', 4));
    v := jsonb_build_object('version', 2, 'complete', true, 'source_total', 5, 'rows', applyra_test.rows('p2m', 5), 'reconcile', false, 'expected_removals', null);
    select jsonb_agg(jsonb_build_object('external_id', external_id, 'title', title, 'location', location, 'work_mode', work_mode,
      'category', category, 'opportunity_type', opportunity_type, 'description', description, 'source_url', source_url,
      'application_url', application_url, 'published_at', published_at, 'application_deadline', application_deadline) order by external_id)
      into stripe_rows from public.internships where board_id = 'stripe' and is_approved;
    perform applyra_test.claims('service_role', null); execute 'set local role service_role';
    begin perform public.manual_refresh_internship_board('ashby', 'at_p2_manual', 'X', now(), v); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('P2 the manual importer refuses a pipeline-managed (enabled) board', e ~* 'managed by the automated pipeline', e);
    execute format('set local role %I', me);
    update public.employer_boards set enabled = false where id = b;
    perform applyra_test.claims('service_role', null); execute 'set local role service_role';
    begin perform public.manual_refresh_internship_board('ashby', 'at_p2_manual', 'X', now(), v); e := null; exception when others then e := sqlerrm; end;
    r := r || applyra_test.ok('P2 the manual importer refuses a disabled board that still has pipeline listings', e ~* 'managed by the automated pipeline', e);
    begin res := public.manual_refresh_internship_board('greenhouse', 'stripe', 'Stripe', now(), jsonb_build_object('version', 2, 'complete', true,
      'source_total', 2, 'rows', stripe_rows, 'reconcile', false, 'expected_removals', null)); e := null; exception when others then e := sqlerrm; end;
    execute format('set local role %I', me);
    r := r || applyra_test.ok('P2 the manual importer still refreshes the unmanaged Stripe-like board, keeping approvals',
      e is null and (res->>'refreshed')::int = 2 and (select count(*) from public.internships where board_id = 'stripe' and is_approved) = 2, coalesce(e, res::text));
    perform applyra_test.claims('service_role', null); execute 'set local role service_role';
    begin perform public.manual_refresh_internship_board('greenhouse', 'stripe', 'Stripe', now(), jsonb_build_object('version', 2, 'complete', true,
      'source_total', 0, 'rows', '[]'::jsonb, 'reconcile', false, 'expected_removals', null)); e := null; exception when others then e := sqlerrm; end;
    execute format('set local role %I', me);
    r := r || applyra_test.ok('P2 the manual importer keeps the 0004 empty-feed safeguard', e ~* 'empty', e);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P2 manual importer unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- ===================================================== S6 problem 4: leases
  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p4_lease');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p4', 4));
    perform applyra_test.lease(run, b);
    select md5(row(verification_status, last_verified_at, last_source_total, lease)::text) into x from public.employer_boards where id = b;
    ok := true; e := '';
    foreach v in array array[jsonb_build_object('label', 'missing run ID'), jsonb_build_object('label', 'null run ID', 'runId', null),
        jsonb_build_object('label', 'empty run ID', 'runId', ''), jsonb_build_object('label', 'malformed run ID', 'runId', 'not-a-uuid'),
        jsonb_build_object('label', 'another run', 'runId', gen_random_uuid())] loop
      for t in select unnest(array['record_no_matches', 'refresh']) loop
        if applyra_test.err(format('select public.internship_pipeline_v2(%L, %L::jsonb)', t,
            (jsonb_build_object('boardId', b, 'startedAt', clock_timestamp(), 'snapshot', jsonb_build_object('complete', true, 'total', 100,
              'rows', case when t = 'refresh' then applyra_test.rows('p4', 4) else '[]'::jsonb end)) || (v - 'label'))::text)) is null then
          ok := false; e := e || (v->>'label') || '/' || t || ' accepted; ';
        end if;
      end loop;
    end loop;
    r := r || applyra_test.ok('P4 missing, null, empty, malformed and foreign run IDs are all refused', ok, nullif(e, ''));
    r := r || applyra_test.ok('P4 refused attempts changed nothing',
      x = (select md5(row(verification_status, last_verified_at, last_source_total, lease)::text) from public.employer_boards where id = b));
    update public.employer_boards set lease = null, lease_until = null where id = b;
    e := applyra_test.err(format($q$select public.internship_pipeline_v2('record_no_matches', %L::jsonb)$q$,
      jsonb_build_object('boardId', b, 'snapshot', jsonb_build_object('complete', true, 'total', 100, 'rows', '[]'::jsonb))::text));
    r := r || applyra_test.ok('P4 the reviewed case: no lease and no run ID is refused', e is not null, e);
    e := applyra_test.err(format($q$select applyra_test.no_matches(%L, %L, 100)$q$, run, b));
    r := r || applyra_test.ok('P4 a board with no lease is refused', e ~* 'lease', e);
    update public.employer_boards set lease = run, lease_until = null where id = b;
    e := applyra_test.err(format($q$select applyra_test.no_matches(%L, %L, 100)$q$, run, b));
    r := r || applyra_test.ok('P4 a matching lease without an expiry is refused', e ~* 'lease', e);
    update public.employer_boards set lease = run, lease_until = now() - interval '1 second' where id = b;
    e := applyra_test.err(format($q$select applyra_test.no_matches(%L, %L, 100)$q$, run, b));
    r := r || applyra_test.ok('P4 an expired lease is refused (zero-match)', e ~* 'lease', e);
    e := applyra_test.err(format($q$select applyra_test.refresh(%L, %L, 100, applyra_test.rows('p4', 4))$q$, run, b));
    r := r || applyra_test.ok('P4 an expired lease is refused (refresh)', e ~* 'lease', e);
    perform applyra_test.lease(run, b);
    perform applyra_test.v2('release_board', jsonb_build_object('runId', run, 'boardId', b));
    e := applyra_test.err(format($q$select applyra_test.no_matches(%L, %L, 100)$q$, run, b));
    r := r || applyra_test.ok('P4 a released lease cannot be reused', e ~* 'lease', e);
    e := applyra_test.err(format($q$select applyra_test.v2('ingest', jsonb_build_object('runId', %L::uuid, 'sourceId', 'applyra_test_src_at_p4_lease', 'complete', true, 'candidates', '[]'::jsonb))$q$, run));
    r := r || applyra_test.ok('P4 a source without a lease cannot be ingested', e ~* 'lease', e);
    perform applyra_test.lease(run, b);
    res := applyra_test.no_matches(run, b, 100);
    r := r || applyra_test.ok('P4 a valid lease still works', (res->>'verifiedNoMatches')::int = 1, res::text);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P4 unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- ===================================================== S7 problem 1: closure evidence
  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p1_collapse');
    perform applyra_test.v2('set_control', '{"publishingPaused": false, "reason": "TEST visibility", "confirm": "enable-automatic-publishing"}');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p1', 4));
    arr := '{}';
    for i in 1..3 loop
      perform applyra_test.lease(run, b);
      res := applyra_test.no_matches(run, b, 100);
      arr := arr || (res->>'closureEvidenceChecks')::int;
      perform applyra_test.age(b, 25);
    end loop;
    r := r || applyra_test.ok('P1 three spaced reliable zero-match checks build a streak', arr = '{1,2,3}', arr::text);
    r := r || applyra_test.ok('P1 zero-match checks never feed automatic closure evidence',
      (select count(*) from public.internship_missing_observations) = 0);
    select last_verified_at::text into x from public.employer_boards where id = b;
    perform applyra_test.lease(run, b);
    res := applyra_test.no_matches(run, b, 3);
    r := r || applyra_test.ok('P1 a collapsed feed (3 of 100 jobs) is reported as collapsed, not verified',
      res->>'sourceCountCollapsed' = 'true' and (res->>'verifiedNoMatches')::int = 0, res::text);
    select jsonb_build_object('status', verification_status, 'error', last_error, 'verified', last_verified_at::text, 'streak', zero_match_streak,
      'baseline', last_source_total) into v from public.employer_boards where id = b;
    r := r || applyra_test.ok('P1 the board becomes an error, keeps its old verification time and baseline, and loses its streak',
      v->>'status' = 'error' and v->>'error' = 'source_count_collapsed' and v->>'verified' = x and (v->>'streak')::int = 0
        and (v->>'baseline')::int = 100, v::text);
    e := applyra_test.err($q$select applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_collapse", "expectedClosures": 4, "reason": "test"}')$q$);
    r := r || applyra_test.ok('P1 close_held refuses after a collapse', e ~* 'no recent, reliable', e);
    perform applyra_test.claims('anon', null); execute 'set local role anon';
    execute 'select count(*) from public.internships' into n; execute format('set local role %I', me);
    r := r || applyra_test.ok('P1 every valid listing is still visible after the collapse', n = 6, n::text);
    perform applyra_test.lease(run, b); res := applyra_test.no_matches(run, b, 80);
    perform applyra_test.age(b, 25);
    perform applyra_test.lease(run, b); v := applyra_test.no_matches(run, b, 64);
    r := r || applyra_test.ok('P1 slow decay is caught against the streak''s starting baseline (100 → 80 → 64)',
      res->>'sourceCountCollapsed' = 'false' and v->>'sourceCountCollapsed' = 'true', res::text || ' / ' || v::text);
    update public.employer_boards set last_source_total = null, zero_match_streak = 0, zero_match_baseline_total = null where id = b;
    delete from public.internship_import_boards where board_id = 'at_p1_collapse';
    perform applyra_test.lease(run, b); res := applyra_test.no_matches(run, b, 100);
    r := r || applyra_test.ok('P1 a first check with no baseline cannot start closure evidence', (res->>'closureEvidenceChecks')::int = 0, res::text);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P1 collapse unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p1_close');
    perform applyra_test.v2('set_control', '{"publishingPaused": false, "reason": "TEST visibility", "confirm": "enable-automatic-publishing"}');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p1c', 4));
    perform applyra_test.lease(run, b); perform applyra_test.no_matches(run, b, 100);
    perform applyra_test.lease(run, b); res := applyra_test.no_matches(run, b, 100);
    r := r || applyra_test.ok('P1 two checks within 20 hours count once', (res->>'closureEvidenceChecks')::int = 1, res::text);
    perform applyra_test.age(b, 25);
    perform applyra_test.lease(run, b); perform applyra_test.no_matches(run, b, 100);
    perform applyra_test.lease(run, b);
    perform applyra_test.v2('fail_board', jsonb_build_object('runId', run, 'boardId', b, 'errorCode', 'source_unavailable'));
    r := r || applyra_test.ok('P1 a failed check breaks the streak', (select zero_match_streak from public.employer_boards where id = b) = 0);
    for i in 1..3 loop perform applyra_test.lease(run, b); perform applyra_test.no_matches(run, b, 100); perform applyra_test.age(b, 25); end loop;
    perform applyra_test.lease(run, b); perform applyra_test.refresh(run, b, 100, applyra_test.rows('p1c', 4));
    r := r || applyra_test.ok('P1 a feed with student roles breaks the streak', (select zero_match_streak from public.employer_boards where id = b) = 0);
    for i in 1..3 loop perform applyra_test.lease(run, b); perform applyra_test.no_matches(run, b, 100); if i < 3 then perform applyra_test.age(b, 21); end if; end loop;
    update public.internships set last_verified_at = now() - interval '5 days' where board_id = 'at_p1_close';
    e := applyra_test.err($q$select applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_close", "expectedClosures": 4, "reason": "test"}')$q$);
    r := r || applyra_test.ok('P1 close_held refuses a streak younger than 48 hours', e ~* 'no recent, reliable', e);
    update public.employer_boards set zero_match_streak_started_at = now() - interval '50 hours', zero_match_last_evidence_at = now() - interval '40 hours' where id = b;
    e := applyra_test.err($q$select applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_close", "expectedClosures": 4, "reason": "test"}')$q$);
    r := r || applyra_test.ok('P1 close_held refuses stale evidence (last check over 36 hours ago)', e ~* 'no recent, reliable', e);
    update public.employer_boards set zero_match_last_evidence_at = now() where id = b;
    e := applyra_test.err($q$select applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_close", "expectedClosures": 3, "reason": "test"}')$q$);
    r := r || applyra_test.ok('P1 close_held refuses a wrong count', e ~* 'count', e);
    update public.internships set last_verified_at = now() where board_id = 'at_p1_close' and external_id = 'p1c_0';
    e := applyra_test.err($q$select applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_close", "expectedClosures": 4, "reason": "test"}')$q$);
    r := r || applyra_test.ok('P1 close_held refuses listings seen after the streak began', e ~* 'recently seen', e);
    update public.internships set last_verified_at = now() - interval '5 days' where board_id = 'at_p1_close';
    res := applyra_test.v2('close_held', '{"provider": "ashby", "boardId": "at_p1_close", "expectedClosures": 4, "reason": "Absent from feed"}');
    r := r || applyra_test.ok('P1 with mature, reliable evidence and the exact count, close_held closes only that board''s pipeline listings',
      (res->>'closed')::int = 4 and (select count(*) from public.internships where board_id = 'stripe' and is_active and is_approved) = 2, res::text);
    r := r || applyra_test.ok('P1 bookmarks survive a closure', (select count(*) from public.saved_internships) = 2);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P1 close_held unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p1_reduced');
    res := applyra_test.refresh(run, b, 100, applyra_test.rows('p1r', 8));
    r := r || applyra_test.ok('P1 the first refresh (no baseline) records no closure evidence', res->>'evidenceSuppressed' = 'true', res::text);
    perform applyra_test.lease(run, b); res := applyra_test.refresh(run, b, 100, applyra_test.rows('p1r', 7));
    r := r || applyra_test.ok('P1 a normal feed records evidence as 0005 does',
      res->>'evidenceSuppressed' = 'false' and (select count(*) from public.internship_missing_observations) = 1, res::text);
    update public.internship_missing_observations set observations = 2, first_missing_at = now() - interval '60 hours', last_missing_at = now() - interval '25 hours';
    select md5(string_agg(row(internship_id, observations, first_missing_at, last_missing_at)::text, ',' order by internship_id)) into x from public.internship_missing_observations;
    perform applyra_test.lease(run, b); res := applyra_test.refresh(run, b, 100, applyra_test.rows('p1r', 4));
    r := r || applyra_test.ok('P1 a reduced feed (7 → 4 student roles) adds, matures and closes nothing',
      res->>'evidenceSuppressed' = 'true' and (res->>'closed')::int = 0
        and x = (select md5(string_agg(row(internship_id, observations, first_missing_at, last_missing_at)::text, ',' order by internship_id)) from public.internship_missing_observations)
        and (select count(*) from public.internships where board_id = 'at_p1_reduced' and is_active) = 8, res::text);
    perform applyra_test.lease(run, b);
    e := applyra_test.err(format($q$select applyra_test.refresh(%L, %L, 56, applyra_test.rows('p1r', 4))$q$, run, b));
    r := r || applyra_test.ok('P1 a source cliff (100 → 56 jobs) is refused outright by the 0004 safeguard', e is not null, e);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P1 reduced-feed unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  begin
    run := gen_random_uuid(); b := applyra_test.authorized_board(run, 'at_p1_stable');
    perform applyra_test.refresh(run, b, 100, applyra_test.rows('p1s', 8));
    arr := '{}';
    for i in 1..3 loop
      perform applyra_test.lease(run, b);
      arr := arr || (applyra_test.refresh(run, b, 100, applyra_test.rows('p1s', 7))->>'closed')::int;
      update public.internship_missing_observations set first_missing_at = first_missing_at - interval '25 hours', last_missing_at = last_missing_at - interval '25 hours';
    end loop;
    r := r || applyra_test.ok('P1 control: a stable feed still closes a missing listing on the third check after 48h (0005 behaviour)',
      arr = '{0,0,1}', arr::text);
    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('P1 stable control unexpected error', false, sqlerrm);
  end;
  execute format('set local role %I', me);

  -- ===================================================== S8 state after the suite (nothing kept)
  select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused) into v from public.internship_pipeline_control where id;
  r := r || applyra_test.ok('S8 the suite left the pause switches exactly as it found them', v is not distinct from control_before,
    coalesce(v::text, 'row missing') || ' vs ' || coalesce(control_before::text, 'row missing'));
  r := r || applyra_test.ok('S8 automatic publishing is still paused', v->>'publishing' = 'true', coalesce(v::text, 'row missing'));
  r := r || applyra_test.ok('S8 the suite left no synthetic test boards behind',
    not exists (select 1 from public.employer_boards where board_id like 'at\_p%'));
  perform applyra_test.claims('anon', null); execute 'set local role anon';
  execute 'select count(*) from public.internships where managed_by_pipeline' into n; execute format('set local role %I', me);
  r := r || applyra_test.ok('S8 visitors see no pipeline-managed listing', n = 0, n::text);

  insert into applyra_test.results (suite, test, passed, detail)
    select 'supabase_0006', el->>'test', (el->>'passed')::boolean, el->>'detail' from jsonb_array_elements(r) el;
end $suite$;

-- --------------------------------------------------------------------- report
with latest as (
  select * from applyra_test.results
  where suite = 'supabase_0006' and recorded_at = (select max(recorded_at) from applyra_test.results where suite = 'supabase_0006')
)
select
  (select count(*) filter (where passed) from latest) || ' passed, ' || (select count(*) filter (where not passed) from latest) || ' failed' as summary,
  (select string_agg(case when passed then 'PASS  ' else 'FAIL  ' end || test || case when not passed and detail is not null then '  [' || left(detail, 200) || ']' else '' end,
    E'\n' order by id) from latest) as report;
