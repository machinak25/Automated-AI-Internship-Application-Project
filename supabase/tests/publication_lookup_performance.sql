-- APPLYRA TEST ONLY: 2,500 synthetic internships / 2,000 synthetic boards.
-- The marker guard refuses production. Everything, including function/control
-- changes and all synthetic rows, is rolled back. Existing Test data is retained.
begin;
set local statement_timeout = '30s';
do $guard$ begin
  if to_regclass('applyra_test.environment') is null then
    raise exception 'STOP: isolated Applyra Test marker missing';
  end if;
  if not exists (select 1 from applyra_test.environment where purpose = 'Disposable Applyra TEST project. Synthetic data only. Never production.') then
    raise exception 'STOP: unexpected Test marker';
  end if;
  if not coalesce((select imports_paused and publishing_paused from public.internship_pipeline_control where id), false) then
    raise exception 'STOP: Test must start with both pauses enabled';
  end if;
  if current_user <> (select pg_get_userbyid(proowner) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure) then
    raise exception 'STOP: use the existing function owner';
  end if;
  if exists (select 1 from public.employer_boards where board_id like 'applyra_perf_%') then
    raise exception 'STOP: fixture namespace is already in use';
  end if;
end $guard$;
create temporary table applyra_perf_results(name text primary key, passed boolean, milliseconds numeric, detail text) on commit drop;
create temporary table applyra_perf_snapshots(name text primary key, data jsonb) on commit drop;
alter table applyra_perf_results enable row level security;
alter table applyra_perf_snapshots enable row level security;
revoke all on applyra_perf_results,applyra_perf_snapshots from public,anon,authenticated,service_role;
insert into applyra_perf_snapshots values
 ('accounts', (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t)),
 ('profiles', (select coalesce(jsonb_agg(to_jsonb(t) order by user_id),'[]') from public.profiles t)),
 ('bookmarks', (select coalesce(jsonb_agg(to_jsonb(t) order by user_id,internship_id),'[]') from public.saved_internships t)),
 ('existing_listings', (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.internships t)),
 ('policies', (select coalesce(jsonb_agg(to_jsonb(t) order by schemaname,tablename,policyname),'[]') from pg_policies t)),
 ('table_security', (select jsonb_agg(jsonb_build_object('table',oid::text,'rls',relrowsecurity,'acl',relacl::text) order by oid) from pg_class where relnamespace in ('public'::regnamespace,'auth'::regnamespace) and relkind='r')),
 ('function_security', (select jsonb_build_object('owner',proowner,'acl',proacl::text,'definer',prosecdef,'volatility',provolatile,'config',proconfig) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure)),
 ('controls', (select to_jsonb(t) from public.internship_pipeline_control t where id));
-- Baseline visible IDs use the original function before adding fixtures.
create or replace function public.pipeline_can_publish(p_provider text, p_board_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((select c.publishing_paused from public.internship_pipeline_control c where c.id), true)
    and coalesce((select
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'publish') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'store') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'apiAccess')
      from public.employer_boards b where b.provider = p_provider and b.board_id = p_board_id), false)
$$;
update public.internship_pipeline_control set publishing_paused=false where id;
do $baseline$ declare ids jsonb; begin
 set local role anon;
 select coalesce(jsonb_agg(id order by id),'[]') into ids from public.internships where is_active and is_approved;
 reset role;
 insert into applyra_perf_snapshots values ('existing_visible_ids',ids);
end $baseline$;
create temporary table applyra_perf_boards as
 select n, case n%3 when 0 then 'greenhouse' when 1 then 'lever' else 'ashby' end provider,
   'applyra_perf_'||lpad(n::text,4,'0') board_id,
   'SYNTHETIC PERFORMANCE COMPANY '||n company,
   'applyra-perf-'||(n%3)::text||'-'||((n-1)/500)::text source_id
 from generate_series(1,2000) n;
alter table applyra_perf_boards enable row level security;
revoke all on applyra_perf_boards from public,anon,authenticated,service_role;
insert into public.employer_discovery_sources(id,config)
 select source_id, jsonb_build_object('id',source_id,'kind','json_feed','url','https://example.org/synthetic-feed',
 'enabled',true,'autoOnboard',true,'intervalHours',168,'boardIntervalHours',24,
 'policy',jsonb_build_object('status','approved','scope','all_records','discover',true,'apiAccess',true,'store',true,'publish',true,
 'evidence','SYNTHETIC ROLLBACK-ONLY PERFORMANCE FIXTURE. No real publication grant.',
 'reviewedBy','Isolated Test harness','expiresAt','2099-01-01T00:00:00Z','contentMode','metadata_only'),
 'boardAllowlist',jsonb_agg(jsonb_build_object('provider',provider,'boardId',board_id,'displayName',company,'provenance',md5(n::text)) order by n))
 from applyra_perf_boards group by source_id;
insert into public.employer_companies(name_key,name)
 select lower(company),company from applyra_perf_boards;
insert into public.employer_boards(company_id,provider,board_id,career_url,source_id,enabled,verification_status,last_verified_at)
 select c.id,b.provider,b.board_id,'https://example.org/careers/'||b.n,b.source_id,true,'verified',now()
 from applyra_perf_boards b join public.employer_companies c on c.name_key=lower(b.company);
-- Five postings on each of 500 boards: realistic multiple listings per employer.
insert into public.internships(provider,board_id,external_id,company,title,location,work_mode,category,opportunity_type,
 description,source_url,application_url,published_at,application_deadline,first_seen_at,last_verified_at,is_active,is_approved,managed_by_pipeline)
 select b.provider,b.board_id,'applyra_perf_post_'||b.n||'_'||j,b.company,
 case j%3 when 0 then 'Data Science Intern' when 1 then 'Software Engineering Intern' else 'Business Operations Intern' end,
 case b.n%3 when 0 then 'London, UK' when 1 then 'New York, US' else 'Remote' end,
 case b.n%3 when 0 then 'hybrid' when 1 then 'on-site' else 'remote' end,
 case j%3 when 0 then 'data' when 1 then 'engineering' else 'business' end,'internship','',
 'https://example.org/job/'||b.n||'/'||j,'https://example.org/apply/'||b.n||'/'||j,
 now()-make_interval(hours=>b.n%1000),case when j%2=0 then now()+interval '90 days' else null end,
 now()-make_interval(hours=>b.n%1000),now(),true,true,true
 from applyra_perf_boards b cross join generate_series(1,5) j where b.n<=500;
insert into applyra_perf_snapshots values ('all_listing_rows', (select jsonb_agg(to_jsonb(t) order by id) from public.internships t));
-- These fixture statistics affect only the rollback transaction's fixture tables.
analyze public.employer_boards;
analyze public.employer_discovery_sources;
analyze public.internships;
do $old$ declare started timestamptz; n bigint; begin
 started:=clock_timestamp(); set local role anon;
 select count(*) into n from public.internships where is_active and is_approved;
 reset role;
 insert into applyra_perf_results values ('original_count',n=2500+jsonb_array_length((select data from applyra_perf_snapshots where name='existing_visible_ids')),extract(epoch from clock_timestamp()-started)*1000,n||' visible rows');
end $old$;
-- Existing-function performance repair. Apply only after the accompanying tests.
-- CREATE OR REPLACE retains the existing owner/ACL; no RLS policy or grant changes.
-- pipeline_policy_allows validates status, evidence, reviewer and expiry once.
-- The other capabilities use the same JSON-boolean checks as that helper.
create or replace function public.pipeline_can_publish(p_provider text, p_board_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  with board_policy as materialized (
    select public.pipeline_effective_policy(b.id) as policy
    from public.employer_boards b
    where b.provider = p_provider
      and lower(b.board_id) = lower(p_board_id)
      and b.board_id = p_board_id
  )
  select not coalesce((select c.publishing_paused from public.internship_pipeline_control c where c.id), true)
    and coalesce((select
      public.pipeline_policy_allows(p.policy, 'publish') and
      p.policy->'store' = 'true'::jsonb and
      p.policy->'apiAccess' = 'true'::jsonb
      from board_policy p), false)
$$;

-- A timeout in any of these statements aborts and rolls back the entire test.
-- Same 3-second ceiling as the hosted anonymous role; do not raise it for the fix.
set local statement_timeout='3s';
do $count$ declare started timestamptz; n bigint; begin
 started:=clock_timestamp(); set local role anon;
 select count(*) into n from public.internships where is_active and is_approved;
 reset role;
 insert into applyra_perf_results values ('optimized_count_3s',n=2500+jsonb_array_length((select data from applyra_perf_snapshots where name='existing_visible_ids')),extract(epoch from clock_timestamp()-started)*1000,n||' visible rows');
end $count$;
do $page$ declare started timestamptz; n integer; begin
 started:=clock_timestamp(); set local role anon;
 select count(*) into n from (select id,provider,board_id,external_id,company,title,location,work_mode,category,opportunity_type,description,source_url,application_url,published_at,application_deadline,first_seen_at,last_verified_at
 from public.internships where is_active and is_approved order by sort_date desc,id asc limit 18) t;
 reset role;
 insert into applyra_perf_results values ('first_page_3s',n=18,extract(epoch from clock_timestamp()-started)*1000,n||' rows');
end $page$;
do $offset$ declare started timestamptz; n integer; begin
 started:=clock_timestamp(); set local role anon;
 select count(*) into n from (select id,company,title,application_url from public.internships where is_active and is_approved order by sort_date desc,id asc offset 2000 limit 18) t;
 reset role;
 insert into applyra_perf_results values ('page_beyond_2000_3s',n=18,extract(epoch from clock_timestamp()-started)*1000,n||' rows');
end $offset$;
do $search$ declare started timestamptz; n integer; begin
 started:=clock_timestamp(); set local role anon;
 select count(*) into n from public.internships where is_active and is_approved and search_document @@ websearch_to_tsquery('english','Software');
 reset role;
 insert into applyra_perf_results values ('keyword_search_3s',n>=1000,extract(epoch from clock_timestamp()-started)*1000,n||' matching rows');
end $search$;
do $deadline$ declare started timestamptz; n integer; begin
 started:=clock_timestamp(); set local role authenticated;
 select count(*) into n from (select id,application_url from public.internships where is_active and is_approved order by application_deadline asc nulls last,sort_date desc,id asc limit 18) t;
 reset role;
 insert into applyra_perf_results values ('authenticated_deadline_page_3s',n=18,extract(epoch from clock_timestamp()-started)*1000,n||' rows');
end $deadline$;
-- Security mutations below are confined to this rollback-only Test transaction.
set local statement_timeout='30s';
do $security$ declare n bigint; k text; v jsonb; begin
 foreach k in array array['publish','store','apiAccess'] loop
   update public.employer_discovery_sources set config=jsonb_set(config,array['policy',k],'false'::jsonb) where id like 'applyra-perf-%';
   set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
   insert into applyra_perf_results values ('denied_'||k,n=0,null,n||' fixture rows visible');
   update public.employer_discovery_sources set config=jsonb_set(config,array['policy',k],'true'::jsonb) where id like 'applyra-perf-%';
 end loop;
 foreach k in array array['expired','pending','missing_evidence','bad_expiry'] loop
   if k='expired' then update public.employer_discovery_sources set config=jsonb_set(config,'{policy,expiresAt}','"2000-01-01T00:00:00Z"') where id like 'applyra-perf-%';
   elsif k='pending' then update public.employer_discovery_sources set config=jsonb_set(config,'{policy,status}','"pending"') where id like 'applyra-perf-%';
   elsif k='missing_evidence' then update public.employer_discovery_sources set config=jsonb_set(config,'{policy,evidence}','""') where id like 'applyra-perf-%';
   else update public.employer_discovery_sources set config=jsonb_set(config,'{policy,expiresAt}','"invalid"') where id like 'applyra-perf-%'; end if;
   set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
   insert into applyra_perf_results values (k||'_denied',n=0,null,n||' fixture rows visible');
   update public.employer_discovery_sources set config=jsonb_set(jsonb_set(jsonb_set(config,'{policy,expiresAt}','"2099-01-01T00:00:00Z"'),'{policy,status}','"approved"'),'{policy,evidence}','"SYNTHETIC ROLLBACK-ONLY PERFORMANCE FIXTURE. No real publication grant."') where id like 'applyra-perf-%';
 end loop;
 update public.employer_boards set blocked=true where board_id like 'applyra_perf_%';
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('blocked_boards_hidden',n=0,null,null);
 update public.employer_boards set blocked=false,enabled=false where board_id like 'applyra_perf_%';
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('disabled_boards_hidden',n=0,null,null);
 update public.employer_boards set enabled=true where board_id like 'applyra_perf_%';
 update public.internship_pipeline_control set publishing_paused=true where id;
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('publishing_pause_hides_pipeline',n=0,null,null);
 update public.internship_pipeline_control set publishing_paused=false where id;
 insert into applyra_perf_results values ('private_registry_stays_private',not has_table_privilege('anon','public.employer_boards','select') and not has_table_privilege('authenticated','public.employer_boards','select'),null,null);
 insert into applyra_perf_results values ('missing_board_denied',not public.pipeline_can_publish('greenhouse','applyra_missing_fixture'),null,null);
end $security$;
insert into applyra_perf_results
 select 'all_ids_links_and_listing_values_preserved',data=(select jsonb_agg(to_jsonb(t) order by id) from public.internships t),null,null from applyra_perf_snapshots where name='all_listing_rows';
insert into applyra_perf_results
 select 'existing_listings_including_stripe_preserved',data=(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.internships t where external_id not like 'applyra_perf_post_%'),null,null from applyra_perf_snapshots where name='existing_listings';
insert into applyra_perf_results
 select 'accounts_preserved',data=(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t),null,null from applyra_perf_snapshots where name='accounts';
insert into applyra_perf_results
 select 'profiles_preserved',data=(select coalesce(jsonb_agg(to_jsonb(t) order by user_id),'[]') from public.profiles t),null,null from applyra_perf_snapshots where name='profiles';
insert into applyra_perf_results
 select 'bookmarks_preserved',data=(select coalesce(jsonb_agg(to_jsonb(t) order by user_id,internship_id),'[]') from public.saved_internships t),null,null from applyra_perf_snapshots where name='bookmarks';
insert into applyra_perf_results
 select 'rls_policies_unchanged',data=(select coalesce(jsonb_agg(to_jsonb(t) order by schemaname,tablename,policyname),'[]') from pg_policies t),null,null from applyra_perf_snapshots where name='policies';
insert into applyra_perf_results
 select 'table_rls_and_grants_unchanged',data=(select jsonb_agg(jsonb_build_object('table',oid::text,'rls',relrowsecurity,'acl',relacl::text) order by oid) from pg_class where relnamespace in ('public'::regnamespace,'auth'::regnamespace) and relkind='r'),null,null from applyra_perf_snapshots where name='table_security';
insert into applyra_perf_results
 select 'function_owner_acl_security_unchanged',data=(select jsonb_build_object('owner',proowner,'acl',proacl::text,'definer',prosecdef,'volatility',provolatile,'config',proconfig) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure),null,null from applyra_perf_snapshots where name='function_security';
-- Unapproved/inactive/expired rows remain hidden under the existing SELECT policy.
do $rows$ declare n integer; begin
 update public.internships set is_approved=false where external_id like 'applyra_perf_post_%';
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('unapproved_rows_hidden',n=0,null,null);
 update public.internships set is_approved=true,is_active=false where external_id like 'applyra_perf_post_%';
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('inactive_rows_hidden',n=0,null,null);
 update public.internships set is_active=true,application_deadline=now()-interval '1 day' where external_id like 'applyra_perf_post_%';
 set local role anon; select count(*) into n from public.internships where external_id like 'applyra_perf_post_%'; reset role;
 insert into applyra_perf_results values ('expired_rows_hidden',n=0,null,null);
end $rows$;
-- Abort rather than reporting success when any assertion fails.
do $assert$ begin
 if exists(select 1 from applyra_perf_results where passed is distinct from true) then raise exception 'Publication performance/security assertion failed';end if;
end $assert$;
select jsonb_build_object('test','Applyra publication repair','fixtureInternships',2500,'fixtureBoards',2000,
 'passed',(select count(*) from applyra_perf_results where passed),'failed',(select count(*) from applyra_perf_results where not passed),
 'threeSecondQueries',(select jsonb_object_agg(name,round(milliseconds,2)) from applyra_perf_results where name like '%_3s'),
 'originalCountMs',(select round(milliseconds,2) from applyra_perf_results where name='original_count'),
 'optimizedCountMs',(select round(milliseconds,2) from applyra_perf_results where name='optimized_count_3s'),
 'optimizedFunctionBodyMD5',(select md5(prosrc) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure),
 'allChangesRolledBack',true,'results',(select jsonb_agg(to_jsonb(r) order by name) from applyra_perf_results r)) as verification;
rollback;
