// Prepares a narrowly scoped, owner-approved production repair. Does not connect.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export async function publicationProductionSql() {
  const root = new URL('../../', import.meta.url);
  const optimized = await readFile(new URL('supabase/review/publication_lookup_optimization.sql', root), 'utf8');
  const originalFile = await readFile(new URL('supabase/migrations/0006_pipeline_operations.sql', root), 'utf8');
  const original = originalFile.match(/create or replace function public\.pipeline_can_publish\([\s\S]*?\n\$\$;/i)?.[0];
  if (!original) throw new Error('Original function not found');
  const bodyHash = sql => createHash('md5').update(sql.match(/\$\$([\s\S]*?)\$\$/)[1]).digest('hex');
  const before = bodyHash(original), after = bodyHash(optimized);
  return `-- OWNER APPROVAL REQUIRED. Main Applyra production, not the Test project.
-- Changes ONE existing function. No grants, RLS policies, listing rows, sources,
-- board settings, importing controls, or committed publishing controls change.
-- Publication is lifted INSIDE this transaction only to verify the real RLS path;
-- other connections continue seeing the committed pause. Both pauses are restored
-- before commit. Failure/timeout rolls the entire repair back.
begin isolation level repeatable read;
set local statement_timeout='30s';
set local lock_timeout='5s';
do $guard$ begin
 if to_regclass('applyra_test.environment') is not null then raise exception 'STOP: this is a Test project, use the Test installer';end if;
 if (select count(*) from public.internships) <> 1191 or
    (select count(*) from public.internships where provider='greenhouse' and board_id='stripe') <> 21 then
   raise exception 'STOP: production baseline changed; refresh preflight';end if;
 if not coalesce((select imports_paused and publishing_paused from public.internship_pipeline_control where id),false) then
   raise exception 'STOP: both production pauses must remain enabled';end if;
 if (select md5(prosrc) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure) not in ('${before}','${after}') then
   raise exception 'STOP: unexpected installed function';end if;
 if current_user <> (select pg_get_userbyid(proowner) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure) then
   raise exception 'STOP: execute as the existing function owner';end if;
end $guard$;
-- This lock prevents a concurrent control change during validation.
select id from public.internship_pipeline_control where id for update;
create temporary table applyra_repair_snapshot(name text primary key, data jsonb) on commit drop;
alter table applyra_repair_snapshot enable row level security;
revoke all on applyra_repair_snapshot from public,anon,authenticated,service_role;
insert into applyra_repair_snapshot values
 ('listings',(select jsonb_agg(to_jsonb(t) order by id) from public.internships t)),
 ('accounts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t)),
 ('profiles',(select coalesce(jsonb_agg(to_jsonb(t) order by user_id),'[]') from public.profiles t)),
 ('bookmarks',(select coalesce(jsonb_agg(to_jsonb(t) order by user_id,internship_id),'[]') from public.saved_internships t)),
 ('boards',(select jsonb_agg(to_jsonb(t) order by id) from public.employer_boards t)),
 ('sources',(select jsonb_agg(to_jsonb(t) order by id) from public.employer_discovery_sources t)),
 ('controls',(select to_jsonb(t) from public.internship_pipeline_control t where id)),
 ('policies',(select jsonb_agg(to_jsonb(t) order by schemaname,tablename,policyname) from pg_policies t)),
 ('table_security',(select jsonb_agg(jsonb_build_object('table',oid::text,'rls',relrowsecurity,'force',relforcerowsecurity,'acl',relacl::text) order by oid) from pg_class where relnamespace in ('public'::regnamespace,'auth'::regnamespace) and relkind='r')),
 ('function_security',(select jsonb_build_object('owner',proowner,'acl',proacl::text,'definer',prosecdef,'volatility',provolatile,'config',proconfig,'parallel',proparallel,'leakproof',proleakproof) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure));
-- Establish the old function's exact authorized IDs efficiently, once per board.
update public.internship_pipeline_control set publishing_paused=false where id;
create temporary table applyra_repair_allowed_boards as
 with keys as materialized (select distinct provider,board_id from public.internships where managed_by_pipeline)
 select k.*,public.pipeline_can_publish(k.provider,k.board_id) permitted from keys k;
alter table applyra_repair_allowed_boards enable row level security;
revoke all on applyra_repair_allowed_boards from public,anon,authenticated,service_role;
create temporary table applyra_repair_expected as
 select i.id,i.application_url from public.internships i where i.is_active and i.is_approved and
 (not i.managed_by_pipeline or ((i.application_deadline is null or i.application_deadline>now()) and exists
 (select 1 from applyra_repair_allowed_boards b where b.provider=i.provider and b.board_id=i.board_id and b.permitted)));
alter table applyra_repair_expected enable row level security;
revoke all on applyra_repair_expected from public,anon,authenticated,service_role;
update public.internship_pipeline_control set publishing_paused=true where id;
${optimized}
create temporary table applyra_repair_results(name text primary key, milliseconds numeric, rows_seen integer) on commit drop;
alter table applyra_repair_results enable row level security;
revoke all on applyra_repair_results from public,anon,authenticated,service_role;
update public.internship_pipeline_control set publishing_paused=false where id;
set local statement_timeout='3s';
-- Same data/count query shape as the site's anonymous feed, with exact count.
do $public$ declare started timestamptz; payload jsonb; begin
 started:=clock_timestamp();set local role anon;
 with page as materialized (select id,provider,board_id,external_id,company,title,location,work_mode,category,opportunity_type,description,source_url,application_url,published_at,application_deadline,first_seen_at,last_verified_at
 from public.internships where is_active and is_approved order by sort_date desc,id asc limit 18)
 select jsonb_build_object('total',(select count(*) from public.internships where is_active and is_approved),'rows',(select jsonb_agg(to_jsonb(p)) from page p)) into payload;
 reset role;
 if (payload->>'total')::integer<>(select count(*) from applyra_repair_expected) or jsonb_array_length(payload->'rows')<>18 then raise exception 'Public feed count/page changed';end if;
 insert into applyra_repair_results values('anonymous_exact_count_and_page',extract(epoch from clock_timestamp()-started)*1000,(payload->>'total')::integer);
end $public$;
do $ids$ declare actual jsonb; expected jsonb; started timestamptz; begin
 started:=clock_timestamp();set local role anon;
 select jsonb_agg(jsonb_build_array(id,application_url) order by id) into actual from public.internships where is_active and is_approved;
 reset role;
 select jsonb_agg(jsonb_build_array(id,application_url) order by id) into expected from applyra_repair_expected;
 if actual is distinct from expected then raise exception 'Authorized IDs or application links changed';end if;
 insert into applyra_repair_results values('exact_authorized_ids_and_links',extract(epoch from clock_timestamp()-started)*1000,jsonb_array_length(actual));
end $ids$;
do $student$ declare n integer; started timestamptz; begin
 started:=clock_timestamp();set local role authenticated;
 select count(*) into n from public.internships where is_active and is_approved;
 reset role;
 if n<>(select count(*) from applyra_repair_expected) then raise exception 'Authenticated visibility changed';end if;
 insert into applyra_repair_results values('authenticated_count',extract(epoch from clock_timestamp()-started)*1000,n);
end $student$;
set local statement_timeout='30s';
update public.internship_pipeline_control set publishing_paused=true where id;
do $preserve$ declare checks jsonb; begin
 checks:=jsonb_build_object(
 'listings',(select data=(select jsonb_agg(to_jsonb(t) order by id) from public.internships t) from applyra_repair_snapshot where name='listings'),
 'accounts',(select data=(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t) from applyra_repair_snapshot where name='accounts'),
 'profiles',(select data=(select coalesce(jsonb_agg(to_jsonb(t) order by user_id),'[]') from public.profiles t) from applyra_repair_snapshot where name='profiles'),
 'bookmarks',(select data=(select coalesce(jsonb_agg(to_jsonb(t) order by user_id,internship_id),'[]') from public.saved_internships t) from applyra_repair_snapshot where name='bookmarks'),
 'boards',(select data=(select jsonb_agg(to_jsonb(t) order by id) from public.employer_boards t) from applyra_repair_snapshot where name='boards'),
 'sources',(select data=(select jsonb_agg(to_jsonb(t) order by id) from public.employer_discovery_sources t) from applyra_repair_snapshot where name='sources'),
 'controls',(select data=(select to_jsonb(t) from public.internship_pipeline_control t where id) from applyra_repair_snapshot where name='controls'),
 'policies',(select data=(select jsonb_agg(to_jsonb(t) order by schemaname,tablename,policyname) from pg_policies t) from applyra_repair_snapshot where name='policies'),
 'table_security',(select data=(select jsonb_agg(jsonb_build_object('table',oid::text,'rls',relrowsecurity,'force',relforcerowsecurity,'acl',relacl::text) order by oid) from pg_class where relnamespace in ('public'::regnamespace,'auth'::regnamespace) and relkind='r') from applyra_repair_snapshot where name='table_security'),
 'function_security',(select data=(select jsonb_build_object('owner',proowner,'acl',proacl::text,'definer',prosecdef,'volatility',provolatile,'config',proconfig,'parallel',proparallel,'leakproof',proleakproof) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure) from applyra_repair_snapshot where name='function_security'));
 if exists(select 1 from jsonb_each(checks) p where p.value is distinct from 'true'::jsonb) then raise exception 'Preservation/security check failed';end if;
 if not coalesce((select imports_paused and publishing_paused from public.internship_pipeline_control where id),false) then raise exception 'Pauses were changed';end if;
 if (select md5(prosrc) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure)<>'${after}' then raise exception 'Function fingerprint mismatch';end if;
end $preserve$;
select jsonb_build_object('repair','publication lookup','functionBodyMD5','${after}',
 'expectedPublicRows',(select count(*) from applyra_repair_expected),'dataAndSecurityPreserved',true,
 'bothPausesRemainEnabled',true,'queryResults',(select jsonb_agg(to_jsonb(r) order by name) from applyra_repair_results r)) as verification;
commit;
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await writeFile(new URL('../../supabase/review/publication_lookup_production.sql', import.meta.url), await publicationProductionSql());
  console.log('Prepared approval-gated production SQL: supabase/review/publication_lookup_production.sql');
}
