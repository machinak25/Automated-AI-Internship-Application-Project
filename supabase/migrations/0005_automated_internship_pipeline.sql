-- Apply manually in a TEST project after 0004, then review before production.
-- No existing listing, bookmark, profile or authorization is migrated/approved here.
begin;

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public'
    and table_name='internship_import_boards' and column_name='source_listing_count') then
    raise exception 'Apply migration 0004 before 0005';
  end if;
end $$;

create table if not exists public.employer_discovery_sources (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,120}$'),
  config jsonb not null,
  next_check_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  status text not null default 'pending' check (status in ('pending','ok','error')),
  error_code text,
  failures integer not null default 0,
  lease uuid,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.employer_companies (
  id uuid primary key default gen_random_uuid(),
  name_key text not null unique,
  name text not null check (length(name) between 1 and 300),
  created_at timestamptz not null default now()
);
create table if not exists public.employer_boards (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.employer_companies(id),
  provider text not null check (provider in ('greenhouse','lever','ashby')),
  board_id text not null check (board_id ~ '^[A-Za-z0-9_-]{1,120}$'),
  region text not null default 'global' check (region in ('global','eu')),
  career_url text not null,
  country text check (country ~ '^[A-Z]{2}$'),
  source_id text not null references public.employer_discovery_sources(id),
  -- Only operators can set this override. Feed-provided permission claims are ignored.
  policy jsonb,
  enabled boolean not null default false,
  blocked boolean not null default false,
  interval_hours integer not null default 24 check (interval_hours between 1 and 8760),
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','error')),
  next_check_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_verified_at timestamptz,
  last_error text,
  failures integer not null default 0,
  lease uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  check (provider='lever' or region='global')
);
-- Deliberately reject ambiguous case/region aliases rather than importing twice.
create unique index if not exists employer_board_identity on public.employer_boards(provider,lower(board_id));
create index if not exists employer_board_due on public.employer_boards(next_check_at) where enabled and not blocked;
create index if not exists employer_source_due on public.employer_discovery_sources(next_check_at);
create table if not exists public.employer_board_provenance (
  board_id uuid not null references public.employer_boards(id),
  source_id text not null references public.employer_discovery_sources(id),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key(board_id,source_id)
);
create table if not exists public.internship_pipeline_runs (
  id uuid primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb not null default '{}'
);
create table if not exists public.internship_pipeline_events (
  id bigint generated always as identity primary key,
  run_id uuid references public.internship_pipeline_runs(id),
  source_id text,
  board_id uuid,
  kind text not null,
  counts jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists public.employer_policy_audit (
  policy_revision text primary key,
  policy jsonb not null,
  recorded_at timestamptz not null default now()
);
create index if not exists internship_pipeline_event_time on public.internship_pipeline_events(created_at desc);
create table if not exists public.internship_missing_observations (
  internship_id uuid primary key references public.internships(id) on delete cascade,
  first_missing_at timestamptz not null,
  last_missing_at timestamptz not null,
  observations integer not null check (observations > 0)
);
create table if not exists public.internship_publication_audit (
  id bigint generated always as identity primary key,
  internship_id uuid not null references public.internships(id),
  board_id uuid not null references public.employer_boards(id),
  run_id uuid not null references public.internship_pipeline_runs(id),
  decision text not null check (decision in ('published','withheld','closed')),
  reason text not null,
  policy_revision text not null,
  content_hash text not null,
  created_at timestamptz not null default now(),
  unique(internship_id,decision,reason,policy_revision,content_hash)
);
create index if not exists internship_publication_board on public.internship_publication_audit(board_id,created_at desc);

-- Existing manually approved listings (including Stripe) retain their behavior.
alter table public.internships add column if not exists managed_by_pipeline boolean not null default false;

do $$ declare t text; begin
  foreach t in array array['employer_discovery_sources','employer_companies','employer_boards',
    'employer_board_provenance','internship_pipeline_runs','internship_pipeline_events',
    'internship_missing_observations','internship_publication_audit','employer_policy_audit'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;
grant usage, select on sequence public.internship_pipeline_events_id_seq,
  public.internship_publication_audit_id_seq to service_role;

create or replace function public.pipeline_policy_allows(p jsonb, capability text) returns boolean
language plpgsql stable set search_path='' as $$
begin
  return coalesce(p->>'status'='approved' and p->capability='true'::jsonb and
    length(btrim(p->>'evidence'))>0 and length(btrim(p->>'reviewedBy'))>0 and
    (p->>'expiresAt')::timestamptz > now(),false);
exception when others then return false;
end $$;
revoke all on function public.pipeline_policy_allows(jsonb,text) from public,anon,authenticated;
grant execute on function public.pipeline_policy_allows(jsonb,text) to service_role;

create or replace function public.pipeline_effective_policy(p_board uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when b.policy is not null then b.policy
    when s.config->'enabled'='true'::jsonb and s.config->'autoOnboard'='true'::jsonb
      and s.config->'policy'->>'scope'='all_records' then s.config->'policy' else '{}'::jsonb end
  from public.employer_boards b join public.employer_discovery_sources s on s.id=b.source_id
  where b.id=p_board and b.enabled and not b.blocked
$$;
revoke all on function public.pipeline_effective_policy(uuid) from public,anon,authenticated;
grant execute on function public.pipeline_effective_policy(uuid) to service_role;

-- This boolean is the only registry information accessible to students.
-- Revocation/expiry immediately hides pipeline-managed publications, even if workers stop.
create or replace function public.pipeline_can_publish(p_provider text,p_board_id text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select
    public.pipeline_policy_allows(public.pipeline_effective_policy(b.id),'publish') and
    public.pipeline_policy_allows(public.pipeline_effective_policy(b.id),'store') and
    public.pipeline_policy_allows(public.pipeline_effective_policy(b.id),'apiAccess')
    from public.employer_boards b where b.provider=p_provider and b.board_id=p_board_id),false)
$$;
revoke all on function public.pipeline_can_publish(text,text) from public;
grant execute on function public.pipeline_can_publish(text,text) to anon,authenticated,service_role;
drop policy if exists "Public can read approved active internships" on public.internships;
create policy "Public can read approved active internships" on public.internships
  for select to anon,authenticated using (is_active and is_approved and
    (not managed_by_pipeline or ((application_deadline is null or application_deadline>now())
      and public.pipeline_can_publish(provider,board_id))));

-- One narrowly scoped backend RPC. No raw URLs, credentials, bodies or DB exceptions in logs.
create or replace function public.internship_pipeline(p_action text,p_payload jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  s public.employer_discovery_sources%rowtype;
  b public.employer_boards%rowtype;
  c jsonb; cfg jsonb; pol jsonb; rows_json jsonb; result jsonb; item jsonb;
  company_uuid uuid; board_uuid uuid; run_uuid uuid := (p_payload->>'runId')::uuid;
  key_name text; result_array jsonb := '[]'; counter integer := 0; conflicts integer := 0;
  limit_count integer := coalesce((p_payload->>'limit')::integer,1);
  missing_count integer; existing_count integer; mature_count integer;
  published_count integer; closed_count integer; reconcile boolean;
  v_error_code text:=case when p_payload->>'errorCode' in ('unexpected_failure','database_outcome_unknown','source_rate_limited',
    'empty_snapshot','incomplete_snapshot','authorization_or_robots_blocked','source_unavailable','validation_failed')
    then p_payload->>'errorCode' else 'unexpected_failure' end;
  started timestamptz := (p_payload->>'startedAt')::timestamptz;
begin
  if p_action='configure' then
    cfg:=p_payload->'config';
    if cfg->>'version' is distinct from '1' or jsonb_typeof(cfg->'sources') is distinct from 'array'
      or jsonb_typeof(cfg->'boards') is distinct from 'array' or jsonb_array_length(cfg->'sources')>1000 then
      raise exception 'Invalid pipeline configuration';
    end if;
    for c in select value from jsonb_array_elements(cfg->'sources') loop
      if c->>'id' !~ '^[A-Za-z0-9_-]{1,120}$' or c->>'kind' not in ('json_feed','csv_feed','sitemap','employer_page')
        or c->>'url' !~ '^https://[a-zA-Z0-9.-]+/' or c->>'url' ~ '[@?#]'
        or jsonb_typeof(c->'enabled') is distinct from 'boolean'
        or jsonb_typeof(c->'autoOnboard') is distinct from 'boolean'
        or (c->>'intervalHours')::integer not between 1 and 8760
        or (c->>'boardIntervalHours')::integer not between 1 and 8760
        or c->'policy'->>'status' not in ('pending','approved','rejected')
        or c->'policy'->>'scope' not in ('discovery_only','all_records') then
        raise exception 'Invalid source configuration';
      end if;
      if c->'policy'->>'status'='approved' and not public.pipeline_policy_allows(c->'policy','discover') then
        raise exception 'Approved discovery source requires evidence and current authorization';
      end if;
      insert into public.employer_discovery_sources as old(id,config) values(c->>'id',c)
      on conflict(id) do update set config=excluded.config,updated_at=now(),
        next_check_at=case when old.last_checked_at is null then old.next_check_at else
          greatest(old.next_check_at,old.last_checked_at+make_interval(hours=>(excluded.config->>'intervalHours')::integer)) end;
      insert into public.employer_policy_audit(policy_revision,policy) values(md5((c->'policy')::text),c->'policy') on conflict do nothing;
      -- A single reviewed source authorization onboards its existing and future boards.
      -- Explicit board overrides/blocks remain under operator control.
      update public.employer_boards set interval_hours=(c->>'boardIntervalHours')::integer,
        next_check_at=case when last_checked_at is null then next_check_at else
          greatest(next_check_at,last_checked_at+make_interval(hours=>(c->>'boardIntervalHours')::integer)) end,
        enabled=c->'enabled'='true'::jsonb and c->'autoOnboard'='true'::jsonb and c->'policy'->>'scope'='all_records'
          and public.pipeline_policy_allows(c->'policy','apiAccess') and public.pipeline_policy_allows(c->'policy','store')
        where source_id=c->>'id' and policy is null;
      counter:=counter+1;
    end loop;
    for c in select value from jsonb_array_elements(cfg->'boards') loop
      insert into public.employer_policy_audit(policy_revision,policy) values(md5((c->'policy')::text),c->'policy') on conflict do nothing;
      update public.employer_boards set policy=c->'policy',enabled=(c->>'enabled')::boolean,blocked=(c->>'blocked')::boolean
      where provider=c->>'provider' and lower(board_id)=lower(c->>'boardId');
      if not found then raise exception 'Board policy override needs an already discovered board'; end if;
    end loop;
    insert into public.internship_pipeline_events(kind,counts) values('policy_configuration',jsonb_build_object('sources',counter));
    return jsonb_build_object('configured',counter);
  elsif p_action='bootstrap' then
    -- Register actual existing identifiers only; do NOT approve or refresh any listing.
    insert into public.employer_discovery_sources(id,config) values('legacy-listings',
      '{"id":"legacy-listings","kind":"legacy_seed","enabled":false,"autoOnboard":false,"policy":{"status":"pending"}}')
      on conflict(id) do nothing;
    for item in select jsonb_build_object('provider',provider,'boardId',board_id,'company',min(company),
      'region',case when provider='lever' and bool_and(source_url like 'https://jobs.eu.lever.co/%') then 'eu' else 'global' end)
      from public.internships group by provider,board_id having count(distinct company)=1 and
        (provider<>'lever' or bool_and(source_url like 'https://jobs.lever.co/%') or bool_and(source_url like 'https://jobs.eu.lever.co/%')) loop
      key_name:=lower(regexp_replace(btrim(item->>'company'),'\s+',' ','g'));
      insert into public.employer_companies(name_key,name) values(key_name,item->>'company')
        on conflict(name_key) do update set name_key=excluded.name_key returning id into company_uuid;
      insert into public.employer_boards(company_id,provider,board_id,region,career_url,source_id)
        values(company_uuid,item->>'provider',item->>'boardId',item->>'region',
          'https://' || case item->>'provider' when 'greenhouse' then 'job-boards.greenhouse.io/'
            when 'lever' then case when item->>'region'='eu' then 'jobs.eu.lever.co/' else 'jobs.lever.co/' end
            else 'jobs.ashbyhq.com/' end || (item->>'boardId'),'legacy-listings')
        on conflict(provider,lower(board_id)) do nothing;
      get diagnostics conflicts=row_count;counter:=counter+conflicts;
    end loop;
    insert into public.internship_pipeline_events(kind,counts) values('legacy_registry_bootstrap',jsonb_build_object('registered',counter));
    return jsonb_build_object('registered',counter);
  elsif p_action='start' then
    insert into public.internship_pipeline_runs(id) values(run_uuid);
    return jsonb_build_object('started',true);
  elsif p_action='finish' then
    update public.internship_pipeline_runs set finished_at=now(),summary=p_payload->'summary' where id=run_uuid;
    return jsonb_build_object('finished',true);
  elsif p_action='claim_sources' then
    if limit_count not between 1 and 20 then raise exception 'Invalid source batch size'; end if;
    for s in select * from public.employer_discovery_sources
      where config->'enabled'='true'::jsonb and public.pipeline_policy_allows(config->'policy','discover')
        and next_check_at<=now() and (lease_until is null or lease_until<now())
      order by next_check_at,id for update skip locked limit limit_count loop
      update public.employer_discovery_sources set lease=run_uuid,lease_until=now()+interval '45 minutes' where id=s.id;
      result_array:=result_array || jsonb_build_array(s.config);
    end loop;
    return result_array;
  elsif p_action='ingest' then
    select * into strict s from public.employer_discovery_sources where id=p_payload->>'sourceId' for update;
    if s.lease is distinct from run_uuid or s.lease_until<now() or
      s.config->'enabled' is distinct from 'true'::jsonb or not public.pipeline_policy_allows(s.config->'policy','discover')
      or p_payload->'complete' is distinct from 'true'::jsonb or jsonb_typeof(p_payload->'candidates') is distinct from 'array'
      or jsonb_array_length(p_payload->'candidates')>5000 then raise exception 'Unauthorized or incomplete discovery batch'; end if;
    for c in select value from jsonb_array_elements(p_payload->'candidates') loop
      if c->>'provider' not in ('greenhouse','lever','ashby') or c->>'boardId' !~ '^[A-Za-z0-9_-]{1,120}$'
        or length(btrim(c->>'company')) not between 1 and 300 or c->>'careerUrl' !~ '^https://[^[:space:]@]+$'
        or c->>'region' not in ('global','eu') or (c->>'provider'<>'lever' and c->>'region'<>'global') then
        raise exception 'Invalid discovery candidate'; end if;
      key_name:=lower(regexp_replace(btrim(c->>'company'),'\s+',' ','g'));
      insert into public.employer_companies(name_key,name) values(key_name,c->>'company')
        on conflict(name_key) do update set name_key=excluded.name_key returning id into company_uuid;
      select * into b from public.employer_boards where provider=c->>'provider' and lower(board_id)=lower(c->>'boardId');
      if found and (b.company_id<>company_uuid or b.region<>c->>'region') then conflicts:=conflicts+1; continue; end if;
      insert into public.employer_boards(company_id,provider,board_id,region,career_url,country,source_id,enabled,interval_hours)
        values(company_uuid,c->>'provider',c->>'boardId',c->>'region',c->>'careerUrl',c->>'country',s.id,
          s.config->'autoOnboard'='true'::jsonb and s.config->'policy'->>'scope'='all_records' and
          public.pipeline_policy_allows(s.config->'policy','apiAccess') and public.pipeline_policy_allows(s.config->'policy','store'),
          (s.config->>'boardIntervalHours')::integer)
        on conflict(provider,lower(board_id)) do nothing returning id into board_uuid;
      if board_uuid is null then
        -- Re-read after ON CONFLICT: another discoverer may have inserted meanwhile.
        select * into strict b from public.employer_boards where provider=c->>'provider' and lower(board_id)=lower(c->>'boardId') for update;
        if b.company_id<>company_uuid or b.region<>c->>'region' then conflicts:=conflicts+1; continue; end if;
        board_uuid:=b.id;
        -- A subsequently authorized feed can cover a formerly discovery-only board.
        -- Never override an explicit operator policy or takedown block.
        if b.policy is null and not b.blocked and s.config->'autoOnboard'='true'::jsonb
          and s.config->'policy'->>'scope'='all_records'
          and public.pipeline_policy_allows(s.config->'policy','apiAccess')
          and public.pipeline_policy_allows(s.config->'policy','store')
          and public.pipeline_policy_allows(s.config->'policy','publish')
          and not public.pipeline_policy_allows(public.pipeline_effective_policy(b.id),'publish') then
          update public.employer_boards set source_id=s.id,enabled=true,
            interval_hours=(s.config->>'boardIntervalHours')::integer,
            next_check_at=case when last_checked_at is null then next_check_at else
              greatest(next_check_at,last_checked_at+make_interval(hours=>(s.config->>'boardIntervalHours')::integer)) end
            where id=b.id;
        end if;
      else counter:=counter+1; end if;
      insert into public.employer_board_provenance(board_id,source_id) values(board_uuid,s.id)
        on conflict(board_id,source_id) do update set last_seen_at=now();
    end loop;
    update public.employer_discovery_sources set status='ok',error_code=null,failures=0,last_checked_at=now(),last_success_at=now(),
      next_check_at=now()+make_interval(hours=>(s.config->>'intervalHours')::integer),lease=null,lease_until=null where id=s.id;
    result:=jsonb_build_object('discovered',counter,'conflicts',conflicts,'unresolved',coalesce((p_payload->>'unresolved')::integer,0));
    insert into public.internship_pipeline_events(run_id,source_id,kind,counts) values(run_uuid,s.id,'discovery_complete',result);
    return result;
  elsif p_action='claim_boards' then
    if limit_count not between 1 and 100 then raise exception 'Invalid board batch size'; end if;
    for b in select * from public.employer_boards q where enabled and not blocked and next_check_at<=now()
      and (lease_until is null or lease_until<now())
      and public.pipeline_policy_allows(public.pipeline_effective_policy(q.id),'apiAccess')
      and public.pipeline_policy_allows(public.pipeline_effective_policy(q.id),'store')
      order by next_check_at,id for update skip locked limit limit_count loop
      update public.employer_boards set lease=run_uuid,lease_until=now()+interval '15 minutes' where id=b.id;
      select name into key_name from public.employer_companies where id=b.company_id;
      result_array:=result_array || jsonb_build_array(jsonb_build_object('id',b.id,'provider',b.provider,'boardId',b.board_id,
        'company',key_name,'region',b.region,'enabled',true,'accessReviewed',true));
    end loop;
    return result_array;
  elsif p_action='refresh' then
    select * into strict b from public.employer_boards where id=(p_payload->>'boardId')::uuid for update;
    pol:=public.pipeline_effective_policy(b.id);
    if b.lease is distinct from run_uuid or b.lease_until<now() or not public.pipeline_policy_allows(pol,'apiAccess')
      or not public.pipeline_policy_allows(pol,'store') then raise exception 'Board lease or authorization changed'; end if;
    -- Use the SAME advisory lock as 0004, before computing exact removal counts.
    perform pg_advisory_xact_lock(hashtextextended(b.provider||':'||b.board_id,0));
    rows_json:=p_payload->'snapshot'->'rows';
    if p_payload->'snapshot'->'complete' is distinct from 'true'::jsonb or
      jsonb_typeof(rows_json) is distinct from 'array' or jsonb_array_length(rows_json)=0 then
      raise exception 'Incomplete or empty pipeline snapshot'; end if;
    if exists(select 1 from jsonb_array_elements(rows_json) j where
      j->>'application_url' !~ '^https://[^[:space:]@]+$' or j->>'source_url' !~ '^https://[^[:space:]@]+$') then
      raise exception 'Unsafe listing URL'; end if;
    -- Only successful COMPLETE snapshots contribute to missing-job observations.
    insert into public.internship_missing_observations(internship_id,first_missing_at,last_missing_at,observations)
      select i.id,now(),now(),1 from public.internships i where i.provider=b.provider and i.board_id=b.board_id and i.is_active
        and not exists(select 1 from jsonb_array_elements(rows_json) j where j->>'external_id'=i.external_id)
      on conflict(internship_id) do update set
        observations=public.internship_missing_observations.observations+1,last_missing_at=now()
      where public.internship_missing_observations.last_missing_at<=now()-interval '20 hours';
    delete from public.internship_missing_observations o using public.internships i
      where o.internship_id=i.id and i.provider=b.provider and i.board_id=b.board_id
      and exists(select 1 from jsonb_array_elements(rows_json) j where j->>'external_id'=i.external_id);
    select count(*) into existing_count from public.internships where provider=b.provider and board_id=b.board_id and is_active;
    select count(*),count(*) filter(where o.observations>=3 and o.first_missing_at<=now()-interval '48 hours')
      into missing_count,mature_count from public.internships i join public.internship_missing_observations o on o.internship_id=i.id
      where i.provider=b.provider and i.board_id=b.board_id and i.is_active;
    reconcile:=missing_count>0 and mature_count=missing_count and missing_count<=existing_count*0.25;
    select name into key_name from public.employer_companies where id=b.company_id;
    result:=public.refresh_internship_board(b.provider,b.board_id,key_name,started,jsonb_build_object(
      'version',2,'complete',true,'source_total',p_payload->'snapshot'->'total','rows',rows_json,
      'reconcile',reconcile,'expected_removals',case when reconcile then to_jsonb(missing_count) else 'null'::jsonb end));
    -- Approval is derived from current operator policy, never from the feed's claims.
    update public.internships i set managed_by_pipeline=true,
      is_approved=public.pipeline_policy_allows(pol,'publish') and (i.application_deadline is null or i.application_deadline>now()),
      is_active=(i.application_deadline is null or i.application_deadline>now())
      where i.provider=b.provider and i.board_id=b.board_id
      and exists(select 1 from jsonb_array_elements(rows_json) j where j->>'external_id'=i.external_id);
    get diagnostics counter=row_count;
    select count(*) into published_count from public.internships i where i.provider=b.provider and i.board_id=b.board_id
      and i.is_active and i.is_approved and exists(select 1 from jsonb_array_elements(rows_json) j where j->>'external_id'=i.external_id);
    insert into public.internship_publication_audit(internship_id,board_id,run_id,decision,reason,policy_revision,content_hash)
      select i.id,b.id,run_uuid,case when not i.is_active then 'closed' when i.is_approved then 'published' else 'withheld' end,
        case when not i.is_active then 'employer_deadline_elapsed' when i.is_approved then 'verified_source_authorization' else 'publication_not_authorized' end,
        md5(pol::text),md5(j::text) from jsonb_array_elements(rows_json) j join public.internships i
        on i.provider=b.provider and i.board_id=b.board_id and i.external_id=j->>'external_id'
      on conflict do nothing;
    if reconcile then
      insert into public.internship_publication_audit(internship_id,board_id,run_id,decision,reason,policy_revision,content_hash)
        select i.id,b.id,run_uuid,'closed','absent_three_complete_checks_over_48h',md5(pol::text),md5(i.external_id)
        from public.internships i join public.internship_missing_observations o on o.internship_id=i.id
        where i.provider=b.provider and i.board_id=b.board_id and not i.is_active on conflict do nothing;
    end if;
    closed_count:=(result->>'deactivated')::integer;
    update public.employer_boards set verification_status='verified',last_checked_at=now(),last_verified_at=now(),last_error=null,failures=0,
      next_check_at=now()+make_interval(hours=>b.interval_hours),lease=null,lease_until=null where id=b.id;
    result:=result || jsonb_build_object('published',published_count,'withheld',counter-published_count,'closed',closed_count,
      'excludedNonStudent',(p_payload->'snapshot'->>'total')::integer-jsonb_array_length(rows_json));
    insert into public.internship_pipeline_events(run_id,board_id,kind,counts) values(run_uuid,b.id,'refresh_complete',result);
    return result;
  elsif p_action='fail_source' then
    update public.employer_discovery_sources set status='error',error_code=v_error_code,last_checked_at=now(),failures=failures+1,
      next_check_at=now()+make_interval(hours=>greatest((config->>'intervalHours')::integer,
        least(168,((config->>'intervalHours')::integer)*power(2,least(failures,5))::integer))),
      lease=null,lease_until=null where id=p_payload->>'sourceId' and lease=run_uuid;
    insert into public.internship_pipeline_events(run_id,source_id,kind,counts) values(run_uuid,p_payload->>'sourceId','discovery_failed',jsonb_build_object('reason',v_error_code));
    return jsonb_build_object('recorded',true);
  elsif p_action='fail_board' then
    update public.employer_boards set verification_status='error',last_error=v_error_code,last_checked_at=now(),failures=failures+1,
      next_check_at=now()+make_interval(hours=>greatest(interval_hours,least(168,interval_hours*power(2,least(failures,5))::integer))),lease=null,lease_until=null
      where id=(p_payload->>'boardId')::uuid and lease=run_uuid;
    insert into public.internship_pipeline_events(run_id,board_id,kind,counts) values(run_uuid,(p_payload->>'boardId')::uuid,'refresh_failed_or_outcome_unknown',jsonb_build_object('reason',v_error_code));
    return jsonb_build_object('recorded',true);
  elsif p_action='status' then
    return jsonb_build_object('companies',(select count(*) from public.employer_companies),
      'boards',(select count(*) from public.employer_boards),
      'sources',(select count(*) from public.employer_discovery_sources where config->>'kind'<>'legacy_seed'),
      'failedSources',(select count(*) from public.employer_discovery_sources where status='error'),
      'verifiedBoards',(select count(*) from public.employer_boards where verification_status='verified'),
      'reviewQueue',(select count(*) from public.employer_boards q where not enabled or not public.pipeline_policy_allows(public.pipeline_effective_policy(q.id),'publish')),
      'staleBoards',(select count(*) from public.employer_boards where enabled and coalesce(last_verified_at,created_at)<now()-interval '7 days'),
      'failedBoards',(select count(*) from public.employer_boards where verification_status='error'),
      'activePublishedInternships',(select count(*) from public.internships where is_active and is_approved and
        (not managed_by_pipeline or ((application_deadline is null or application_deadline>now()) and public.pipeline_can_publish(provider,board_id)))),
      'latestRun',(select jsonb_build_object('startedAt',started_at,'finishedAt',finished_at,'summary',summary)
        from public.internship_pipeline_runs order by started_at desc limit 1));
  end if;
  raise exception 'Unknown pipeline action';
end $$;
revoke all on function public.internship_pipeline(text,jsonb) from public,anon,authenticated;
grant execute on function public.internship_pipeline(text,jsonb) to service_role;
commit;
