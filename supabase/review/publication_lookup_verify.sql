-- Independent verification. Read-only; does not resume either pause.
select
  md5(p.prosrc) = '4bfc0e581b52fee9c64497b24fe2810d' as expected_function_installed,
  p.prosecdef as security_definer_retained,
  p.provolatile = 's' as stable_retained,
  p.proconfig as pinned_search_path,
  (select imports_paused from public.internship_pipeline_control where id) as imports_paused,
  (select publishing_paused from public.internship_pipeline_control where id) as publishing_paused,
  (select count(*) from public.internships) as stored_internships,
  (select count(*) from public.internships where provider='greenhouse' and board_id='stripe') as stripe_rows,
  (select count(*) from auth.users) as accounts,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.saved_internships) as bookmarks,
  (select bool_and(relrowsecurity) from pg_class where oid in (
    'public.internships'::regclass,'public.saved_internships'::regclass,
    'public.profiles'::regclass,'public.employer_boards'::regclass,
    'public.employer_discovery_sources'::regclass)) as rls_remains_enabled
from pg_proc p where p.oid='public.pipeline_can_publish(text,text)'::regprocedure;

-- Before publication release, expect Stripe's 21. After an authorized release,
-- expect all currently eligible rows (1,191 at the recorded baseline).
begin read only;
set local statement_timeout='3s';
set local role anon;
select count(*) as anonymous_visible_internships from public.internships where is_active and is_approved;
select id,company,title,application_url from public.internships
 where is_active and is_approved order by sort_date desc,id asc limit 18;
reset role;
rollback;
