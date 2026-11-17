-- READ ONLY. Run manually in the intended project after 0009, never automatically.
-- No tokens, password hashes, private session payloads, résumé paths or PII selected.
select c.relname as table_name,c.relrowsecurity as rls_enabled,
  has_table_privilege('anon',c.oid,'SELECT') as anon_can_read,
  has_table_privilege('authenticated',c.oid,'SELECT') as students_can_read,
  has_table_privilege('authenticated',c.oid,'INSERT') as students_can_insert,
  has_table_privilege('authenticated',c.oid,'UPDATE') as students_can_update,
  has_table_privilege('authenticated',c.oid,'DELETE') as students_can_delete,
  has_table_privilege('service_role',c.oid,'SELECT') as backend_can_read
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in
 ('auto_apply_beta_grants','auto_apply_beta_limits','auto_apply_beta_sessions','auto_apply_beta_leases')
order by c.relname;
-- Expect: four rows, RLS true, anon/student access false, backend true.
select p.proname,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_can_call,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as students_can_call,
 has_function_privilege('service_role',p.oid,'EXECUTE') as backend_can_call
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('reserve_auto_apply_limit','claim_auto_apply_browser');
-- Expect: two rows; false, false, true.
select tablename,policyname,roles,cmd from pg_policies
where schemaname='public' and tablename like 'auto_apply_beta_%';
-- Expect: zero policies (no direct frontend access).
select count(*) as saved_student_profiles from public.profiles;
select count(*) as saved_bookmarks from public.saved_internships;
select count(*) as saved_resumes from public.resumes;
select count(*) as existing_internships,
 count(*) filter(where is_active and is_approved) as approved_active_internships from public.internships;
-- Compare counts and previously captured IDs/links in your preflight backup.
