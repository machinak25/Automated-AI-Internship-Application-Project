-- MANUAL regression test for a DISPOSABLE TEST PROJECT ONLY, after 0003 + 0004.
-- Not executed by npm tests or by the importer. Do not run against production.
-- All fixtures and updates are rolled back. No auth.users/student data is used.
begin;
set local role service_role;

do $$
declare
  v_board text := 'applyra_safety_' || replace(gen_random_uuid()::text, '-', '');
  v_rows jsonb;
  v_result jsonb;
  v_active integer;
  v_rejected boolean;
  v_bad jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'external_id', v_board || '_' || n,
    'title', 'Synthetic Engineering Intern', 'location', null, 'work_mode', null,
    'category', 'engineering', 'opportunity_type', 'internship', 'description', 'Synthetic fixture',
    'source_url', 'https://example.com/fixture', 'application_url', 'https://example.com/apply',
    'published_at', null, 'application_deadline', null
  ) order by n) into v_rows from generate_series(1, 4) n;

  -- Seed through the real RPC; default is explicitly upsert-only.
  v_result := public.refresh_internship_board('greenhouse', v_board, 'Synthetic Test Company', clock_timestamp(),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4, 'rows', v_rows,
      'reconcile', false, 'expected_removals', null));
  if (v_result->>'refreshed')::integer <> 4 then raise exception 'Fixture creation failed'; end if;

  -- Unexpected empty arrays, zero matches, and false completeness must fail.
  for v_bad in select value from jsonb_array_elements(jsonb_build_array(
    '[]'::jsonb,
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 0, 'rows', '[]'::jsonb, 'reconcile', false, 'expected_removals', null),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4, 'rows', '[]'::jsonb, 'reconcile', true, 'expected_removals', 4),
    jsonb_build_object('version', 2, 'complete', false, 'source_total', 4, 'rows', v_rows, 'reconcile', false, 'expected_removals', null)
  )) loop
    v_rejected := false;
    begin
      perform public.refresh_internship_board('greenhouse', v_board, 'Synthetic Test Company', clock_timestamp(), v_bad);
    exception when others then v_rejected := true;
    end;
    if not v_rejected then raise exception 'Unsafe payload was accepted'; end if;
  end loop;

  -- A partial matching set cannot deactivate anything during an ordinary write.
  v_result := public.refresh_internship_board('greenhouse', v_board, 'Synthetic Test Company', clock_timestamp(),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4,
      'rows', jsonb_build_array(v_rows->0), 'reconcile', false, 'expected_removals', null));
  if (v_result->>'deactivated')::integer <> 0 or (v_result->>'would_deactivate')::integer <> 3 then
    raise exception 'Upsert-only mode attempted removals';
  end if;

  -- A cliff in source total, a large removal, and a mismatched count all fail.
  for v_bad in select value from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 1, 'rows', jsonb_build_array(v_rows->0), 'reconcile', false, 'expected_removals', null),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4, 'rows', jsonb_build_array(v_rows->0), 'reconcile', true, 'expected_removals', 3),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4, 'rows', v_rows - 3, 'reconcile', true, 'expected_removals', 0)
  )) loop
    v_rejected := false;
    begin
      perform public.refresh_internship_board('greenhouse', v_board, 'Synthetic Test Company', clock_timestamp(), v_bad);
    exception when others then v_rejected := true;
    end;
    if not v_rejected then raise exception 'Removal safety limit was bypassed'; end if;
  end loop;
  select count(*) into v_active from public.internships where board_id = v_board and is_active;
  if v_active <> 4 then raise exception 'Rejected attempts changed active listings'; end if;

  -- One deliberately reviewed removal out of four (25%) may proceed atomically.
  v_result := public.refresh_internship_board('greenhouse', v_board, 'Synthetic Test Company', clock_timestamp(),
    jsonb_build_object('version', 2, 'complete', true, 'source_total', 4,
      'rows', v_rows - 3, 'reconcile', true, 'expected_removals', 1));
  if (v_result->>'deactivated')::integer <> 1 then raise exception 'Reviewed reconciliation failed'; end if;
  select count(*) into v_active from public.internships where board_id = v_board and is_active;
  if v_active <> 3 then raise exception 'Wrong number of listings deactivated'; end if;

  if has_function_privilege('anon', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)', 'execute') or
     has_function_privilege('authenticated', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)', 'execute') then
    raise exception 'Browser roles can execute the backend refresh function';
  end if;
end;
$$;

rollback;
