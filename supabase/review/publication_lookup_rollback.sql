-- Owner-approved recovery only. Keeps the current owner/ACL and all data.
begin;
do $guard$ begin
 if not coalesce((select imports_paused and publishing_paused from public.internship_pipeline_control where id),false) then raise exception 'Keep both pauses enabled before rollback';end if;
end $guard$;
create or replace function public.pipeline_can_publish(p_provider text, p_board_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((select c.publishing_paused from public.internship_pipeline_control c where c.id), true)
    and coalesce((select
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'publish') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'store') and
      public.pipeline_policy_allows(public.pipeline_effective_policy(b.id), 'apiAccess')
      from public.employer_boards b where b.provider = p_provider and b.board_id = p_board_id), false)
$$;
commit;
