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
