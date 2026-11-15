-- Applyra migration 0006: pipeline operations (revision 2, after independent review).
--
--   * Pause switches for imports and for automatic publication. BOTH are installed
--     paused, and a missing control row counts as paused (fail closed).
--   * The pause is enforced at write time inside the database. Once a pause has
--     committed, no pipeline worker can claim, ingest, refresh or verify anything,
--     including workers that already hold a lease.
--   * The worker's only entry point is internship_pipeline_v2. Direct service-role
--     access to the 0005 function and to the 0004 refresh function is revoked, so
--     they cannot bypass the pause. The manual (legacy) importer gets its own
--     separate function that refuses boards managed by the pipeline.
--   * Every leased write needs a non-null run ID and a matching, unexpired lease.
--   * Boards whose complete feed has no student roles are recorded as verified,
--     never as closure evidence for automatic reconciliation. A collapsed feed is
--     an error, not a verification.
--   * Reduced feeds on the normal refresh path cannot create, mature or reconcile
--     missing-listing evidence.
--   * An operator-confirmed closure (close_held) that requires a streak of reliable,
--     recent, complete zero-match checks plus the exact listing count.
--   * Richer service-role status and a read-only admin overview.
--
-- Apply manually AFTER 0005, in a TEST project first, then review before production.
-- It changes NO listing, approval flag, bookmark, profile, source or board permission.
-- Rerunnable: every statement is idempotent.
begin;

do $$
declare me oid := (select oid from pg_roles where rolname = current_user);
begin
  if to_regprocedure('public.internship_pipeline(text,jsonb)') is null or
     to_regprocedure('public.refresh_internship_board(text,text,text,timestamptz,jsonb)') is null then
    raise exception 'Apply migrations 0004 and 0005 before 0006';
  end if;
  -- The v2 wrapper runs as this role and keeps calling these after service_role
  -- loses direct access, so they must belong to the same role.
  if (select proowner from pg_proc where oid = 'public.internship_pipeline(text,jsonb)'::regprocedure) <> me or
     (select proowner from pg_proc where oid = 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)'::regprocedure) <> me then
    raise exception 'Run 0006 as the role that owns migrations 0004/0005 (normally postgres, the SQL Editor default)';
  end if;
end $$;

create table if not exists public.internship_pipeline_control (
  id boolean primary key default true check (id),
  imports_paused boolean not null default true,
  publishing_paused boolean not null default true,
  reason text check (reason is null or length(reason) <= 500),
  updated_by text check (updated_by is null or length(updated_by) <= 120),
  updated_at timestamptz not null default now()
);
alter table public.internship_pipeline_control alter column imports_paused set default true;
alter table public.internship_pipeline_control alter column publishing_paused set default true;
insert into public.internship_pipeline_control (id, imports_paused, publishing_paused, reason, updated_by)
  values (true, true, true, 'Installed paused by migration 0006. Resume only after owner approval.', 'migration 0006')
  on conflict (id) do nothing;
-- A row never changed by an operator (e.g. left by an earlier draft of 0006) is paused again.
update public.internship_pipeline_control set imports_paused = true, publishing_paused = true
  where updated_by = 'migration 0006';

alter table public.employer_boards add column if not exists last_source_total integer
  check (last_source_total is null or last_source_total >= 0);
alter table public.employer_boards add column if not exists last_match_count integer
  check (last_match_count is null or last_match_count >= 0);
-- Board-level closure evidence for close_held: consecutive reliable zero-match checks.
alter table public.employer_boards add column if not exists zero_match_streak integer not null default 0
  check (zero_match_streak >= 0);
alter table public.employer_boards add column if not exists zero_match_streak_started_at timestamptz;
alter table public.employer_boards add column if not exists zero_match_last_evidence_at timestamptz;
alter table public.employer_boards add column if not exists zero_match_baseline_total integer
  check (zero_match_baseline_total is null or zero_match_baseline_total > 0);

-- Accounts allowed to read aggregate pipeline counts in the website. Managed only
-- through the SQL editor; students can neither read nor change this table.
create table if not exists public.pipeline_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (note is null or length(note) <= 200),
  added_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['internship_pipeline_control','pipeline_admins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- The pause and the board/source rules are enforced only by internship_pipeline_v2.
-- Backend code must not be able to go around it.
revoke execute on function public.internship_pipeline(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.refresh_internship_board(text, text, text, timestamptz, jsonb) from public, anon, authenticated, service_role;

-- Same rule as 0005, plus the publication pause. A missing control row means paused.
-- Manually approved (legacy) listings such as Stripe are unaffected because the RLS
-- policy only consults this for pipeline-managed rows.
create or replace function public.pipeline_can_publish(p_provider text, p_board_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((select c.publishing_paused from public.internship_pipeline_control c where c.id), true)
    and coalesce((select
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'publish') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'store') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'apiAccess')
      from public.employer_boards b where b.provider = p_provider and b.board_id = p_board_id), false)
$$;
revoke all on function public.pipeline_can_publish(text, text) from public;
grant execute on function public.pipeline_can_publish(text, text) to anon, authenticated, service_role;

-- True for an approved policy that expires within the next 14 days.
create or replace function public.pipeline_policy_expiring(p jsonb) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return coalesce(p->>'status' = 'approved' and (p->>'expiresAt')::timestamptz > now()
    and (p->>'expiresAt')::timestamptz <= now() + interval '14 days', false);
exception when others then return false;
end $$;
revoke all on function public.pipeline_policy_expiring(jsonb) from public, anon, authenticated;
grant execute on function public.pipeline_policy_expiring(jsonb) to service_role;

-- The worker's only entry point. SECURITY DEFINER so it can reach the 0005 function
-- that service_role can no longer call directly; executable by service_role only.
create or replace function public.internship_pipeline_v2(p_action text, p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ctl public.internship_pipeline_control%rowtype;
  have_ctl boolean;
  b public.employer_boards%rowtype;
  s public.employer_discovery_sources%rowtype;
  pol jsonb; result jsonb; base jsonb; v_obs jsonb; v_rows jsonb;
  run_uuid uuid := nullif(p_payload->>'runId', '')::uuid;
  v_total integer; v_matches integer; v_previous integer; v_baseline integer; v_held integer; v_expected integer;
  v_closed integer; v_count integer;
  v_collapse boolean; v_reliable boolean; v_reduced boolean; v_ids uuid[];
begin
  if p_action = 'version' then
    return jsonb_build_object('version', 6, 'revision', 2);

  elsif p_action = 'control_status' then
    select * into ctl from public.internship_pipeline_control c where c.id;
    have_ctl := found;
    return jsonb_build_object('importsPaused', not have_ctl or ctl.imports_paused,
      'publishingPaused', not have_ctl or ctl.publishing_paused, 'controlRowPresent', have_ctl, 'updatedAt', ctl.updated_at);

  elsif p_action = 'set_control' then
    if (p_payload ? 'importsPaused' and jsonb_typeof(p_payload->'importsPaused') <> 'boolean') or
       (p_payload ? 'publishingPaused' and jsonb_typeof(p_payload->'publishingPaused') <> 'boolean') or
       not (p_payload ? 'importsPaused' or p_payload ? 'publishingPaused') or
       length(btrim(coalesce(p_payload->>'reason', ''))) not between 1 and 500 or
       length(coalesce(p_payload->>'updatedBy', '')) > 120 then
      raise exception 'Invalid pipeline control change';
    end if;
    -- Enabling automatic publication is a deliberate, separately confirmed act.
    if p_payload->'publishingPaused' = 'false'::jsonb and
       p_payload->>'confirm' is distinct from 'enable-automatic-publishing' then
      raise exception 'Enabling automatic publishing requires explicit confirmation';
    end if;
    insert into public.internship_pipeline_control (id) values (true) on conflict (id) do nothing;
    -- Row lock: waits for in-flight pipeline writes (which hold FOR SHARE) to finish,
    -- so once this commits no pipeline write can follow a pause.
    update public.internship_pipeline_control c set
      imports_paused = coalesce((p_payload->>'importsPaused')::boolean, c.imports_paused),
      publishing_paused = coalesce((p_payload->>'publishingPaused')::boolean, c.publishing_paused),
      reason = btrim(p_payload->>'reason'), updated_by = coalesce(nullif(btrim(p_payload->>'updatedBy'), ''), 'operator'),
      updated_at = now()
      where c.id returning * into ctl;
    insert into public.internship_pipeline_events (kind, counts) values ('control_changed',
      jsonb_build_object('importsPaused', ctl.imports_paused, 'publishingPaused', ctl.publishing_paused));
    return jsonb_build_object('importsPaused', ctl.imports_paused, 'publishingPaused', ctl.publishing_paused,
      'controlRowPresent', true, 'updatedAt', ctl.updated_at);

  elsif p_action in ('start', 'claim_sources', 'claim_boards', 'ingest', 'refresh', 'record_no_matches') then
    -- Write-time pause check, holding a share lock on the control row until commit.
    select * into ctl from public.internship_pipeline_control c where c.id for share;
    if not found or ctl.imports_paused then
      if p_action in ('claim_sources', 'claim_boards') then return '[]'::jsonb; end if;
      raise exception 'Pipeline imports are paused';
    end if;
    have_ctl := true;

    if p_action in ('start', 'claim_sources', 'claim_boards') then
      return public.internship_pipeline(p_action, p_payload);
    end if;

    if run_uuid is null then raise exception 'A run ID is required'; end if;

    if p_action = 'ingest' then
      select * into strict s from public.employer_discovery_sources where id = p_payload->>'sourceId' for update;
      if s.lease is null or s.lease <> run_uuid or s.lease_until is null or s.lease_until <= now() then
        raise exception 'Source lease is missing, expired or held by another run';
      end if;
      return public.internship_pipeline('ingest', p_payload);
    end if;

    select * into strict b from public.employer_boards where id = (p_payload->>'boardId')::uuid for update;
    if b.lease is null or b.lease <> run_uuid or b.lease_until is null or b.lease_until <= now() then
      raise exception 'Board lease is missing, expired or held by another run';
    end if;
    pol := public.pipeline_effective_policy(b.id);
    if not public.pipeline_policy_allows(pol, 'apiAccess') or not public.pipeline_policy_allows(pol, 'store') then
      raise exception 'Board authorization changed';
    end if;
    if jsonb_typeof(p_payload->'snapshot'->'total') is distinct from 'number' or
       jsonb_typeof(p_payload->'snapshot'->'rows') is distinct from 'array' or
       p_payload->'snapshot'->'complete' is distinct from 'true'::jsonb then
      raise exception 'Invalid or incomplete snapshot';
    end if;
    v_total := (p_payload->'snapshot'->>'total')::integer;
    v_rows := p_payload->'snapshot'->'rows';
    v_matches := jsonb_array_length(v_rows);
    perform pg_advisory_xact_lock(hashtextextended(b.provider || ':' || b.board_id, 0));
    select source_listing_count into v_previous from public.internship_import_boards
      where provider = b.provider and board_id = b.board_id;

    if p_action = 'refresh' then
      -- A feed is "reduced" when there is no baseline yet, or its total or student-role
      -- count fell by more than 25 percent since the last successful check. Such a
      -- snapshot may update listings (0004/0005 rules still apply) but must not add,
      -- mature or act on missing-listing evidence.
      v_reduced := b.last_source_total is null or b.last_match_count is null or
        v_total < b.last_source_total * 0.75 or v_matches < b.last_match_count * 0.75;
      if v_reduced then
        select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) into v_obs
          from public.internship_missing_observations o join public.internships i on i.id = o.internship_id
          where i.provider = b.provider and i.board_id = b.board_id;
        -- Temporarily make existing evidence look fresh and immature, so the 0005
        -- function neither increments it nor reconciles (closes) anything.
        update public.internship_missing_observations o set first_missing_at = now(), last_missing_at = now()
          from public.internships i where i.id = o.internship_id and i.provider = b.provider and i.board_id = b.board_id;
      end if;
      result := public.internship_pipeline('refresh', p_payload);
      if v_reduced then
        -- Undo every evidence change for listings still absent; keep removals for
        -- listings that reappeared (presence is never weaker evidence).
        delete from public.internship_missing_observations o using public.internships i
          where o.internship_id = i.id and i.provider = b.provider and i.board_id = b.board_id
          and not exists (select 1 from jsonb_array_elements(v_rows) j where j->>'external_id' = i.external_id);
        insert into public.internship_missing_observations
          select r.* from jsonb_populate_recordset(null::public.internship_missing_observations, v_obs) r
          join public.internships i on i.id = r.internship_id
          where not exists (select 1 from jsonb_array_elements(v_rows) j where j->>'external_id' = i.external_id)
          on conflict (internship_id) do nothing;
      end if;
      update public.employer_boards set last_source_total = v_total, last_match_count = v_matches,
        zero_match_streak = 0, zero_match_streak_started_at = null, zero_match_last_evidence_at = null,
        zero_match_baseline_total = null
        where id = b.id;
      if ctl.publishing_paused then
        -- Stored, but not shown: record the real decision.
        insert into public.internship_publication_audit (internship_id, board_id, run_id, decision, reason, policy_revision, content_hash)
          select i.id, b.id, run_uuid, 'withheld', 'publishing_paused', md5(pol::text), md5(j::text)
          from jsonb_array_elements(v_rows) j join public.internships i
            on i.provider = b.provider and i.board_id = b.board_id and i.external_id = j->>'external_id'
          where i.is_active
          on conflict do nothing;
        result := result || jsonb_build_object('withheld', coalesce((result->>'withheld')::integer, 0) +
          coalesce((result->>'published')::integer, 0), 'published', 0);
      end if;
      return result || jsonb_build_object('evidenceSuppressed', v_reduced, 'publishingPaused', ctl.publishing_paused);
    end if;

    -- record_no_matches: a complete, nonempty feed with no internship/co-op/student
    -- roles. It never refreshes, approves or closes listings, and never adds
    -- missing-listing observations (zero-match feeds are not automatic closure evidence).
    if v_matches <> 0 then raise exception 'Zero-match verification cannot carry listings'; end if;
    if v_total is null or v_total <= 0 or v_total > 100000 then
      raise exception 'A zero-match verification needs a nonempty complete source';
    end if;
    select count(*) into v_held from public.internships i
      where i.provider = b.provider and i.board_id = b.board_id and i.is_active;
    v_baseline := nullif(greatest(coalesce(b.last_source_total, 0), coalesce(v_previous, 0)), 0);
    v_collapse := v_baseline is not null and (v_total < v_baseline * 0.75 or
      (b.zero_match_baseline_total is not null and v_total < b.zero_match_baseline_total * 0.75));
    if v_collapse then
      -- Not a verification: an error that also discards any closure evidence streak.
      update public.employer_boards set verification_status = 'error', last_error = 'source_count_collapsed',
        last_checked_at = now(), failures = failures + 1,
        next_check_at = now() + make_interval(hours => greatest(interval_hours, least(168, interval_hours * power(2, least(failures, 5))::integer))),
        lease = null, lease_until = null, zero_match_streak = 0, zero_match_streak_started_at = null,
        zero_match_last_evidence_at = null, zero_match_baseline_total = null
        where id = b.id;
      result := jsonb_build_object('verifiedNoMatches', 0, 'sourceCountCollapsed', true, 'sourceTotal', v_total,
        'activeListingsHeld', v_held, 'closureEvidenceChecks', 0);
      insert into public.internship_pipeline_events (run_id, board_id, kind, counts)
        values (run_uuid, b.id, 'zero_match_source_collapsed', result);
      return result;
    end if;
    -- Reliable evidence needs a known baseline: the first check only establishes one.
    v_reliable := v_baseline is not null;
    update public.employer_boards set verification_status = 'verified', last_checked_at = now(), last_verified_at = now(),
      last_error = null, failures = 0, next_check_at = now() + make_interval(hours => b.interval_hours),
      lease = null, lease_until = null, last_source_total = v_total, last_match_count = 0,
      zero_match_streak = case when not v_reliable then 0
        when b.zero_match_streak = 0 then 1
        when b.zero_match_last_evidence_at <= now() - interval '20 hours' then b.zero_match_streak + 1
        else b.zero_match_streak end,
      zero_match_streak_started_at = case when not v_reliable then null
        when b.zero_match_streak = 0 then now() else b.zero_match_streak_started_at end,
      zero_match_last_evidence_at = case when not v_reliable then null
        when b.zero_match_streak = 0 or b.zero_match_last_evidence_at <= now() - interval '20 hours' then now()
        else b.zero_match_last_evidence_at end,
      zero_match_baseline_total = case when not v_reliable then null
        when b.zero_match_streak = 0 then v_baseline else b.zero_match_baseline_total end
      where id = b.id returning zero_match_streak into v_count;
    result := jsonb_build_object('verifiedNoMatches', 1, 'sourceCountCollapsed', false, 'sourceTotal', v_total,
      'activeListingsHeld', v_held, 'closureEvidenceChecks', v_count);
    insert into public.internship_pipeline_events (run_id, board_id, kind, counts)
      values (run_uuid, b.id, 'verified_no_matches', result);
    return result;

  elsif p_action in ('release_board', 'release_source') then
    -- Gives back a lease without recording a failure (e.g. after a pause). Allowed while paused.
    if run_uuid is null then raise exception 'A run ID is required'; end if;
    if p_action = 'release_board' then
      update public.employer_boards set lease = null, lease_until = null
        where id = (p_payload->>'boardId')::uuid and lease = run_uuid;
    else
      update public.employer_discovery_sources set lease = null, lease_until = null
        where id = p_payload->>'sourceId' and lease = run_uuid;
    end if;
    get diagnostics v_count = row_count;
    insert into public.internship_pipeline_events (run_id, kind, counts)
      values (run_uuid, 'lease_released', jsonb_build_object('released', v_count));
    return jsonb_build_object('released', v_count);

  elsif p_action = 'fail_board' then
    result := public.internship_pipeline('fail_board', p_payload);
    -- Any failed check breaks a zero-match evidence streak.
    update public.employer_boards set zero_match_streak = 0, zero_match_streak_started_at = null,
      zero_match_last_evidence_at = null, zero_match_baseline_total = null
      where id = (p_payload->>'boardId')::uuid and verification_status = 'error' and last_checked_at = now();
    return result;

  elsif p_action = 'close_held' then
    -- Operator-confirmed closure of listings still shown on a board whose complete feed
    -- has repeatedly listed no student roles. Administrative: allowed while paused.
    -- Requires a streak of at least three reliable (non-collapsed, baselined) zero-match
    -- checks at least 20 hours apart over 48+ hours, the latest within 36 hours, and the
    -- exact count. Only pipeline-managed rows; manually approved listings are never touched.
    if jsonb_typeof(p_payload->'expectedClosures') is distinct from 'number' or
       length(btrim(coalesce(p_payload->>'reason', ''))) not between 1 and 500 then
      raise exception 'Closure needs an exact expected count and a reason';
    end if;
    v_expected := (p_payload->>'expectedClosures')::integer;
    select * into strict b from public.employer_boards
      where provider = p_payload->>'provider' and lower(board_id) = lower(p_payload->>'boardId') for update;
    perform pg_advisory_xact_lock(hashtextextended(b.provider || ':' || b.board_id, 0));
    if b.verification_status <> 'verified' or b.last_match_count is distinct from 0 or
       b.last_verified_at is null or b.last_verified_at < now() - interval '36 hours' or
       b.zero_match_streak < 3 or b.zero_match_streak_started_at is null or
       b.zero_match_streak_started_at > now() - interval '48 hours' or
       b.zero_match_last_evidence_at is null or b.zero_match_last_evidence_at < now() - interval '36 hours' then
      raise exception 'Board has no recent, reliable zero-match evidence; nothing closed';
    end if;
    -- Listings seen in any feed since the streak began are never eligible.
    select coalesce(array_agg(i.id), '{}') into v_ids from public.internships i
      where i.provider = b.provider and i.board_id = b.board_id and i.is_active and i.managed_by_pipeline
        and i.last_verified_at < b.zero_match_streak_started_at;
    select count(*) into v_count from public.internships i
      where i.provider = b.provider and i.board_id = b.board_id and i.is_active and i.managed_by_pipeline;
    if v_expected < 1 or cardinality(v_ids) <> v_expected or v_count <> v_expected then
      raise exception 'Held listing count changed or includes recently seen listings; nothing closed';
    end if;
    update public.internships set is_active = false where id = any(v_ids);
    get diagnostics v_closed = row_count;
    run_uuid := gen_random_uuid();
    insert into public.internship_pipeline_runs (id, finished_at, summary)
      values (run_uuid, now(), jsonb_build_object('operatorClosure', v_closed));
    insert into public.internship_publication_audit (internship_id, board_id, run_id, decision, reason, policy_revision, content_hash)
      select i.id, b.id, run_uuid, 'closed', 'operator_confirmed_absent_zero_match_board',
        md5(coalesce(public.pipeline_effective_policy(b.id), '{}'::jsonb)::text), md5(i.external_id)
      from public.internships i where i.id = any(v_ids) on conflict do nothing;
    insert into public.internship_pipeline_events (run_id, board_id, kind, counts)
      values (run_uuid, b.id, 'operator_closed_held_listings', jsonb_build_object('closed', v_closed));
    return jsonb_build_object('closed', v_closed);

  elsif p_action = 'status' then
    select * into ctl from public.internship_pipeline_control c where c.id;
    have_ctl := found;
    base := public.internship_pipeline('status', '{}'::jsonb);
    return base || jsonb_build_object(
      'importsPaused', not have_ctl or ctl.imports_paused,
      'publishingPaused', not have_ctl or ctl.publishing_paused,
      'controlRowPresent', have_ctl,
      'authorizedBoards', (select count(*) from public.employer_boards q where q.enabled and not q.blocked
        and public.pipeline_policy_allows(public.pipeline_effective_policy(q.id), 'apiAccess')
        and public.pipeline_policy_allows(public.pipeline_effective_policy(q.id), 'store')),
      'publishingBoards', (select count(*) from public.employer_boards q where q.enabled and not q.blocked
        and public.pipeline_can_publish(q.provider, q.board_id)),
      'pendingPermissionReviews', (select count(*) from public.employer_boards q where not q.blocked
        and not public.pipeline_policy_allows(coalesce(public.pipeline_effective_policy(q.id), '{}'::jsonb), 'publish')),
      'blockedBoards', (select count(*) from public.employer_boards where blocked),
      'boardsWithMatches', (select count(*) from public.employer_boards where last_match_count > 0),
      'boardsVerifiedNoMatches', (select count(*) from public.employer_boards where verification_status = 'verified' and last_match_count = 0),
      'boardsHoldingListingsWithoutMatches', (select count(*) from public.employer_boards q where q.last_match_count = 0
        and exists (select 1 from public.internships i where i.provider = q.provider and i.board_id = q.board_id and i.is_active)),
      'boardsWithClosureEvidence', (select count(*) from public.employer_boards where zero_match_streak >= 3
        and zero_match_streak_started_at <= now() - interval '48 hours'),
      'pipelineManagedActiveInternships', (select count(*) from public.internships where managed_by_pipeline and is_active),
      'newInternships24h', (select count(*) from public.internships where managed_by_pipeline and first_seen_at > now() - interval '24 hours'),
      'newInternships7d', (select count(*) from public.internships where managed_by_pipeline and first_seen_at > now() - interval '7 days'),
      'policiesExpiringSoon', (select count(*) from public.employer_boards where public.pipeline_policy_expiring(policy)) +
        (select count(*) from public.employer_discovery_sources where public.pipeline_policy_expiring(config->'policy')),
      'lastSuccessfulRunAt', (select max(finished_at) from public.internship_pipeline_runs
        where finished_at is not null and summary ? 'failures' and (summary->>'failures') = '0'),
      'lastBoardVerifiedAt', (select max(last_verified_at) from public.employer_boards),
      'failuresByReason', coalesce((select jsonb_object_agg(last_error, n) from (select last_error, count(*) n
        from public.employer_boards where verification_status = 'error' and last_error is not null group by last_error) f), '{}'::jsonb));

  elsif p_action in ('configure', 'bootstrap', 'finish', 'fail_source') then
    -- Administrative or bookkeeping actions; they never write internship data.
    return public.internship_pipeline(p_action, p_payload);
  end if;
  raise exception 'Unknown pipeline action';
end $$;
revoke all on function public.internship_pipeline_v2(text, jsonb) from public, anon, authenticated;
grant execute on function public.internship_pipeline_v2(text, jsonb) to service_role;

-- The manual (legacy) importer's entry point, kept separate from the pipeline. It can
-- refresh only boards the pipeline does NOT manage (for example the existing Stripe
-- board), with every 0004 safeguard. Pipeline boards must go through the pipeline and
-- its pause switch.
create or replace function public.manual_refresh_internship_board(
  p_provider text, p_board_id text, p_company text, p_started_at timestamptz, p_listings jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.employer_boards%rowtype;
begin
  -- Same lock order as the pipeline: board row first, then the 0004 advisory lock.
  select * into b from public.employer_boards where provider = p_provider and lower(board_id) = lower(p_board_id) for share;
  if (found and b.enabled) or exists (select 1 from public.internships i
      where i.provider = p_provider and i.board_id = p_board_id and i.managed_by_pipeline) then
    raise exception 'This board is managed by the automated pipeline; the manual importer cannot write it';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_board_id, 0));
  return public.refresh_internship_board(p_provider, p_board_id, p_company, p_started_at, p_listings);
end $$;
revoke all on function public.manual_refresh_internship_board(text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.manual_refresh_internship_board(text, text, text, timestamptz, jsonb) to service_role;

-- Aggregate counts for the website's admin page. Only accounts listed in
-- pipeline_admins may call it; it returns counts, booleans and timestamps only:
-- no employer names, URLs, policies, evidence, credentials or student data.
create or replace function public.pipeline_admin_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare status jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.pipeline_admins a where a.user_id = auth.uid()) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  status := public.internship_pipeline_v2('status', '{}'::jsonb);
  return (select jsonb_object_agg(key, value) from jsonb_each(status) where key = any (array[
    'companies', 'boards', 'sources', 'verifiedBoards', 'failedBoards', 'failedSources', 'staleBoards', 'reviewQueue',
    'activePublishedInternships', 'importsPaused', 'publishingPaused', 'authorizedBoards', 'publishingBoards',
    'pendingPermissionReviews', 'blockedBoards', 'boardsWithMatches', 'boardsVerifiedNoMatches',
    'boardsHoldingListingsWithoutMatches', 'boardsWithClosureEvidence', 'pipelineManagedActiveInternships',
    'newInternships24h', 'newInternships7d', 'policiesExpiringSoon', 'lastSuccessfulRunAt', 'lastBoardVerifiedAt',
    'failuresByReason', 'latestRun']));
end $$;
revoke all on function public.pipeline_admin_overview() from public, anon;
grant execute on function public.pipeline_admin_overview() to authenticated;

commit;
