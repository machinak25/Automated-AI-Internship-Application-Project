-- Applyra migration 0004: safe importer refreshes. Apply manually AFTER 0003.
-- Replaces only the backend refresh function and adds backend count metadata.
-- No student data, listings, approval flags, or bookmarks are changed by this migration.
-- Legacy clients sending a bare rows array now FAIL CLOSED; no fallback is supported.
begin;

alter table public.internship_import_boards
  add column if not exists source_listing_count integer
  check (source_listing_count is null or source_listing_count > 0);

-- Payload v2 must attest source completeness. Empty snapshots always fail.
-- Default writes never deactivate. Reconciliation must be explicitly requested
-- with an exact removal count and cannot remove over 25% of active board rows.
-- All checks run under the same advisory transaction lock as the writes.
create or replace function public.refresh_internship_board(
  p_provider text, p_board_id text, p_company text,
  p_started_at timestamptz, p_listings jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_verified_at timestamptz := clock_timestamp();
  v_count integer;
  v_inactive integer := 0;
  v_existing integer;
  v_missing integer;
  v_missing_ids uuid[];
  v_source_total integer;
  v_previous_source_total integer;
  v_rows jsonb;
  v_reconcile boolean;
  v_expected_removals integer;
begin
  if p_provider is null or p_provider not in ('greenhouse', 'lever', 'ashby') or
     p_board_id is null or p_board_id !~ '^[A-Za-z0-9_-]+$' or
     p_company is null or length(btrim(p_company)) = 0 or
     p_started_at is null or p_started_at > now() + interval '5 minutes' or
     jsonb_typeof(p_listings) is distinct from 'object' or
     (p_listings->>'version') is distinct from '2' or
     (p_listings->'complete') is distinct from 'true'::jsonb or
     jsonb_typeof(p_listings->'rows') is distinct from 'array' or
     jsonb_typeof(p_listings->'source_total') is distinct from 'number' or
     jsonb_typeof(p_listings->'reconcile') is distinct from 'boolean' then
    raise exception 'Invalid board refresh';
  end if;
  v_rows := p_listings->'rows';
  v_source_total := (p_listings->>'source_total')::integer;
  v_reconcile := (p_listings->>'reconcile')::boolean;
  if jsonb_array_length(v_rows) = 0 or v_source_total <= 0 then
    raise exception 'Empty snapshots cannot refresh or deactivate listings';
  end if;
  if jsonb_array_length(v_rows) > v_source_total or
     jsonb_array_length(v_rows) > 10000 then
    raise exception 'Board refresh exceeds safety limit';
  end if;

  if v_reconcile then
    if jsonb_typeof(p_listings->'expected_removals') is distinct from 'number' then
      raise exception 'Reconciliation requires an exact expected removal count';
    end if;
    v_expected_removals := (p_listings->>'expected_removals')::integer;
    if v_expected_removals < 0 or v_expected_removals > 10000 then
      raise exception 'Invalid expected removal count';
    end if;
  elsif (p_listings->'expected_removals') is distinct from 'null'::jsonb then
    raise exception 'Upsert-only refresh cannot request removals';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_board_id, 0));
  if exists (select 1 from public.internship_import_boards
    where provider = p_provider and board_id = p_board_id and last_started_at >= p_started_at) then
    raise exception 'A newer or identical board refresh has already completed';
  end if;
  if exists (select 1 from jsonb_array_elements(v_rows) j
    where j->>'external_id' is null or length(btrim(j->>'external_id')) = 0) or
    (select count(*) from jsonb_array_elements(v_rows)) <>
    (select count(distinct j->>'external_id') from jsonb_array_elements(v_rows) j) then
    raise exception 'Missing or duplicate external posting ID';
  end if;
  if exists (select 1 from public.internships i
    join jsonb_array_elements(v_rows) j on i.external_id = j->>'external_id'
    where i.provider = p_provider and i.board_id <> p_board_id) then
    raise exception 'External posting ID belongs to a different board';
  end if;

  select source_listing_count into v_previous_source_total
  from public.internship_import_boards
  where provider = p_provider and board_id = p_board_id;
  if v_previous_source_total is not null and
     v_source_total < v_previous_source_total * 0.75 then
    raise exception 'Source count fell by more than 25 percent; manual investigation required';
  end if;
  select count(*) into v_existing from public.internships
  where provider = p_provider and board_id = p_board_id and is_active;
  select count(*), coalesce(array_agg(i.id), '{}'::uuid[]) into v_missing, v_missing_ids from public.internships i
  where i.provider = p_provider and i.board_id = p_board_id and i.is_active
    and not exists (select 1 from jsonb_array_elements(v_rows) j where j->>'external_id' = i.external_id);
  if v_reconcile and (v_missing <> v_expected_removals or v_missing > v_existing * 0.25) then
    raise exception 'Removal count changed or exceeds 25 percent; no refresh applied';
  end if;

  insert into public.internships as old (
    provider, board_id, external_id, company, title, location, work_mode, category,
    opportunity_type, description, source_url, application_url,
    published_at, application_deadline, last_verified_at, is_active
  ) select p_provider, p_board_id, j.external_id, p_company, j.title,
    j.location, j.work_mode, j.category, j.opportunity_type, j.description,
    j.source_url, j.application_url, j.published_at, j.application_deadline, v_verified_at, true
  from jsonb_to_recordset(v_rows) as j(
    external_id text, title text, location text, work_mode text, category text,
    opportunity_type text, description text, source_url text, application_url text,
    published_at timestamptz, application_deadline timestamptz
  ) on conflict (provider, external_id) do update set
    company = excluded.company, title = excluded.title, location = excluded.location,
    work_mode = excluded.work_mode, category = excluded.category,
    opportunity_type = excluded.opportunity_type, description = excluded.description,
    source_url = excluded.source_url, application_url = excluded.application_url,
    published_at = excluded.published_at, application_deadline = excluded.application_deadline,
    last_verified_at = excluded.last_verified_at, is_active = true,
    -- Content changes require re-review; identical refreshes preserve approval.
    is_approved = old.is_approved and
      row(old.company, old.title, old.location, old.work_mode, old.category,
          old.opportunity_type, old.description, old.source_url, old.application_url,
          old.published_at, old.application_deadline)
      is not distinct from
      row(excluded.company, excluded.title, excluded.location, excluded.work_mode, excluded.category,
          excluded.opportunity_type, excluded.description, excluded.source_url, excluded.application_url,
          excluded.published_at, excluded.application_deadline)
    where old.board_id = p_board_id;
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(v_rows) then
    raise exception 'Concurrent cross-board posting collision; refresh cancelled';
  end if;

  if v_reconcile then
    -- Freeze the reviewed candidate IDs; never sweep up a concurrent admin insert.
    update public.internships i set is_active = false
    where i.provider = p_provider and i.board_id = p_board_id and i.is_active
      and i.id = any(v_missing_ids);
    get diagnostics v_inactive = row_count;
    if v_inactive <> v_missing then
      raise exception 'Board changed during reconciliation; refresh cancelled';
    end if;
  end if;

  insert into public.internship_import_boards (provider, board_id, last_started_at, last_completed_at, listing_count, source_listing_count)
  values (p_provider, p_board_id, p_started_at, v_verified_at, v_count, v_source_total)
  on conflict (provider, board_id) do update set
    last_started_at = excluded.last_started_at, last_completed_at = excluded.last_completed_at,
    listing_count = excluded.listing_count, source_listing_count = excluded.source_listing_count;
  return jsonb_build_object('refreshed', v_count, 'deactivated', v_inactive, 'would_deactivate', v_missing);
end;
$$;
revoke all on function public.refresh_internship_board(text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.refresh_internship_board(text, text, text, timestamptz, jsonb)
  to service_role;


commit;
