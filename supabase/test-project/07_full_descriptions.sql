-- =============================================================================
-- STEP 10 (optional) — FULL DESCRIPTIONS. "applyra test" ONLY. Run any time after step 6.
--
-- Checks that real Supabase stores, updates and clears full job descriptions the way
-- the Node worker sends them for a board WITH a description grant, and that nothing
-- else changes. The grant check and HTML-to-text sanitization happen in the worker
-- (covered by scripts/internships/tests/full-descriptions.test.mjs); this step sends
-- the plain text that the worker produces.
--
-- Uses one synthetic board (ashby/at_d_descriptions) with a TEST-ONLY policy whose
-- publish = false, inside a block that is rolled back: nothing is kept, nothing is shown.
-- =============================================================================
do $$
begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: not the prepared Applyra test project (marker missing). Nothing was changed.';
  end if;
  if to_regprocedure('applyra_test.authorized_board(uuid,text,jsonb)') is null then
    raise exception 'STOP: run 03_verify_0006.sql first (it installs the test helpers). Nothing was changed.';
  end if;
end $$;

do $suite$
declare
  r jsonb := '[]'; run uuid := gen_random_uuid(); b uuid; v jsonb; n integer; total integer;
  ids_first text; ids_now text; stripe_before text; bookmarks_before text; profiles_before text; control_before jsonb;
  test_policy constant jsonb := jsonb_build_object('status', 'approved', 'scope', 'all_records', 'discover', true, 'apiAccess', true,
    'store', true, 'publish', false, 'evidence', 'SYNTHETIC TEST PROJECT ONLY (publish=false)', 'reviewedBy', 'Test suite',
    'expiresAt', '2099-01-01T00:00:00Z');
  desc_first constant text := E'What you will do\nBuild data pipelines\nShip dashboards\n\nQualifications\nPursuing a degree\nSQL experience\n\nBenefits: housing stipend.';
  desc_edited constant text := replace(desc_first, 'Ship dashboards', 'Ship dashboards and present findings');
begin
  select md5(coalesce(jsonb_agg(to_jsonb(i) order by i.id)::text, '')) into stripe_before from public.internships i where i.board_id = 'stripe';
  select md5(coalesce(jsonb_agg(to_jsonb(s) order by s.user_id, s.internship_id)::text, '')) into bookmarks_before from public.saved_internships s;
  select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.user_id)::text, '')) into profiles_before from public.profiles p;
  select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused) into control_before
    from public.internship_pipeline_control where id;

  begin
    b := applyra_test.authorized_board(run, 'at_d_descriptions', test_policy);

    -- First refresh with full descriptions (what the worker sends for a board with a grant).
    v := applyra_test.refresh(run, b, 2, (select jsonb_agg(el || jsonb_build_object('description', desc_first))
      from jsonb_array_elements(applyra_test.rows('at_d', 2)) el));
    select count(*) filter (where description = desc_first), count(*), string_agg(id::text, ',' order by external_id)
      into n, total, ids_first from public.internships where board_id = 'at_d_descriptions';
    r := r || applyra_test.ok('D1 full descriptions are stored exactly as the worker sends them', n = 2 and total = 2, n || ' of ' || total);
    r := r || applyra_test.ok('D1 they are withheld from visitors while the board may not publish',
      not exists (select 1 from public.internships where board_id = 'at_d_descriptions' and is_approved));

    -- The employer edits the posting; the next refresh updates it in place.
    perform applyra_test.lease(run, b);
    v := applyra_test.refresh(run, b, 2, (select jsonb_agg(el || jsonb_build_object('description', desc_edited))
      from jsonb_array_elements(applyra_test.rows('at_d', 2)) el));
    select count(*) filter (where description = desc_edited), count(*), string_agg(id::text, ',' order by external_id)
      into n, total, ids_now from public.internships where board_id = 'at_d_descriptions';
    r := r || applyra_test.ok('D2 an edited posting updates the description in place', n = 2, n || ' of ' || total);
    r := r || applyra_test.ok('D2 same listing IDs and no duplicates after the update', ids_now = ids_first and total = 2, total::text);

    -- The grant is removed or expires: the worker sends metadata only (empty description).
    perform applyra_test.lease(run, b);
    v := applyra_test.refresh(run, b, 2, (select jsonb_agg(el || jsonb_build_object('description', ''))
      from jsonb_array_elements(applyra_test.rows('at_d', 2)) el));
    select count(*) filter (where description = ''), count(*), string_agg(id::text, ',' order by external_id)
      into n, total, ids_now from public.internships where board_id = 'at_d_descriptions';
    r := r || applyra_test.ok('D3 a metadata-only refresh clears the descriptions in place', n = 2 and ids_now = ids_first and total = 2, n || ' of ' || total);

    raise exception using errcode = 'AT999';
  exception when sqlstate 'AT999' then null;
    when others then r := r || applyra_test.ok('D unexpected error', false, sqlerrm);
  end;

  select md5(coalesce(jsonb_agg(to_jsonb(i) order by i.id)::text, '')) into ids_now from public.internships i where i.board_id = 'stripe';
  r := r || applyra_test.ok('D4 Stripe listings (including their descriptions) are unchanged', ids_now = stripe_before);
  select md5(coalesce(jsonb_agg(to_jsonb(s) order by s.user_id, s.internship_id)::text, '')) into ids_now from public.saved_internships s;
  r := r || applyra_test.ok('D5 saved internships are unchanged', ids_now = bookmarks_before);
  select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.user_id)::text, '')) into ids_now from public.profiles p;
  r := r || applyra_test.ok('D6 student profiles are unchanged', ids_now = profiles_before);
  select jsonb_build_object('imports', imports_paused, 'publishing', publishing_paused) into v from public.internship_pipeline_control where id;
  r := r || applyra_test.ok('D7 nothing was kept: no synthetic board, pause switches as before',
    v is not distinct from control_before and not exists (select 1 from public.employer_boards where board_id = 'at_d_descriptions'),
    coalesce(v::text, 'row missing'));

  insert into applyra_test.results (suite, test, passed, detail)
    select 'supabase_descriptions', el->>'test', (el->>'passed')::boolean, el->>'detail' from jsonb_array_elements(r) el;
end $suite$;

with latest as (
  select * from applyra_test.results
  where suite = 'supabase_descriptions' and recorded_at = (select max(recorded_at) from applyra_test.results where suite = 'supabase_descriptions')
)
select
  (select count(*) filter (where passed) from latest) || ' passed, ' || (select count(*) filter (where not passed) from latest) || ' failed' as summary,
  (select string_agg(case when passed then 'PASS  ' else 'FAIL  ' end || test || case when not passed and detail is not null then '  [' || left(detail, 200) || ']' else '' end,
    E'\n' order by id) from latest) as report;
