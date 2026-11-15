begin;
do $guard$ begin
 if to_regclass('applyra_test.environment') is null then raise exception 'Not Applyra Test';end if;
 if not coalesce((select imports_paused and publishing_paused from public.internship_pipeline_control where id),false) then raise exception 'Keep both pauses enabled';end if;
end $guard$;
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

select 'APPLYRA TEST FIX INSTALLED' as status,(select md5(prosrc) from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure) as function_body_md5,(select count(*) from public.internships) as internships,(select count(*) from public.employer_boards) as boards,(select imports_paused and publishing_paused from public.internship_pipeline_control where id) as both_paused;
commit;
