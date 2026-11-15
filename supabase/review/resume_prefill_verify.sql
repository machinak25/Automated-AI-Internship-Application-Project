-- READ ONLY. Run as project owner after installing 0007. No personal data output.
select c.relname, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('resume_parse_jobs','resume_answer_sources','resume_entry_links')
order by c.relname;

-- All anon permissions FALSE. Authenticated may SELECT own jobs / sources only;
-- authenticated INSERT/UPDATE on all three and SELECT on links must be FALSE.
select t, has_table_privilege('anon','public.'||t,'SELECT') as anon_select,
  has_table_privilege('authenticated','public.'||t,'SELECT') as student_select,
  has_table_privilege('authenticated','public.'||t,'INSERT') as student_insert,
  has_table_privilege('authenticated','public.'||t,'UPDATE') as student_update
from unnest(array['resume_parse_jobs','resume_answer_sources','resume_entry_links']) t;

select policyname,tablename,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in ('resume_parse_jobs','resume_answer_sources','resume_entry_links')
order by tablename,policyname;

select
  has_function_privilege('anon','public.apply_resume_prefill(uuid,jsonb,jsonb)','EXECUTE') as anon_apply_must_be_false,
  has_function_privilege('authenticated','public.apply_resume_prefill(uuid,jsonb,jsonb)','EXECUTE') as student_apply_must_be_true,
  has_function_privilege('authenticated','public.claim_resume_parse(uuid,uuid,uuid,text,text,text)','EXECUTE') as student_claim_must_be_false,
  has_function_privilege('service_role','public.claim_resume_parse(uuid,uuid,uuid,text,text,text)','EXECUTE') as backend_claim_must_be_true;

-- Compare these counts with the same counts saved BEFORE installation.
select (select count(*) from auth.users) as accounts,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.saved_internships) as bookmarks,
  (select count(*) from public.internships) as internships,
  (select count(*) from public.internships where provider='greenhouse' and board_id='stripe') as stripe,
  (select count(*) from public.internships where provider='greenhouse' and board_id='stripe' and is_active and is_approved) as stripe_visible;

-- Remains private, with the existing size / MIME allowlist and ownership policies.
select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='resumes';
