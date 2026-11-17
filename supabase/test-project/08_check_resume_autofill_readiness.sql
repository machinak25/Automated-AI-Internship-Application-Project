-- =============================================================================
-- READ-ONLY CHECK: résumé pre-fill (0007), application preferences + résumé
-- authorization (0008), and the private `resumes` Storage bucket.
-- Run in the "applyra test" project. This query changes NOTHING.
-- Copy the `verdict`, `summary` and `report` cells and send them to Claude.
-- =============================================================================
with t8(name) as (values ('application_preferences'), ('work_authorizations'), ('export_control_eligibility'),
                         ('answer_library'), ('application_autofill_sessions')),
checks(id, ok, label) as (values
  ('T0',  to_regclass('applyra_test.environment') is not null, 'this is the Applyra TEST project (private applyra_test marker present)'),
  -- Base résumé storage (0001)
  ('R1',  to_regclass('public.resumes') is not null, 'public.resumes table exists'),
  ('R2',  coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.resumes')), false), 'public.resumes has row-level security on'),
  ('R3',  (select count(*) = 4 from pg_policies where schemaname = 'public' and tablename = 'resumes'
           and roles = array['authenticated']::name[]), 'public.resumes has its 4 own-row policies for signed-in users'),
  ('R4',  to_regclass('public.resumes') is not null and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'resumes'
           and ('anon' = any(roles) or 'public' = any(roles))), 'no policy lets signed-out visitors read résumé records'),
  -- Storage bucket and policies (0001)
  ('S1',  exists (select 1 from storage.buckets where id = 'resumes'), 'Storage bucket "resumes" exists'),
  ('S2',  coalesce((select not public from storage.buckets where id = 'resumes'), false), 'bucket "resumes" is PRIVATE'),
  ('S3',  coalesce((select file_size_limit = 5242880 from storage.buckets where id = 'resumes'), false), 'bucket "resumes" limits files to 5 MB'),
  ('S4',  coalesce((select allowed_mime_types @> array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
                      and cardinality(allowed_mime_types) = 2 from storage.buckets where id = 'resumes'), false), 'bucket "resumes" accepts only PDF and DOCX'),
  ('S5',  coalesce((select relrowsecurity from pg_class where oid = to_regclass('storage.objects')), false), 'storage.objects has row-level security on'),
  ('S6',  (select count(*) = 4 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like '%own resume files'),
          'storage has the 4 "own resume files" policies (read, upload, update, delete)'),
  ('S7',  (select coalesce(bool_and(coalesce(qual, '') || coalesce(with_check, '') like '%resumes%'
                                    and coalesce(qual, '') || coalesce(with_check, '') like '%foldername%'
                                    and coalesce(qual, '') || coalesce(with_check, '') like '%auth.uid()%'
                                    and roles = array['authenticated']::name[]), false)
           from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like '%own resume files'),
          'each résumé storage policy: signed-in users, bucket "resumes", own folder (first folder = auth.uid()) only'),
  -- Migration 0007 (résumé pre-fill)
  ('M7a', to_regclass('public.resume_parse_jobs') is not null and to_regclass('public.resume_answer_sources') is not null
          and to_regclass('public.resume_entry_links') is not null, '0007: résumé pre-fill tables exist'),
  ('M7b', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'contact_email'),
          '0007: profiles.contact_email exists'),
  ('M7c', to_regprocedure('public.claim_resume_parse(uuid,uuid,uuid,text,text,text)') is not null
          and to_regprocedure('public.apply_resume_prefill(uuid,jsonb,jsonb)') is not null, '0007: claim_resume_parse() and apply_resume_prefill() exist'),
  ('M7d', case when to_regprocedure('public.claim_resume_parse(uuid,uuid,uuid,text,text,text)') is null then false
          else not has_function_privilege('authenticated', 'public.claim_resume_parse(uuid,uuid,uuid,text,text,text)', 'execute') end,
          '0007: students cannot claim parse jobs (backend only)'),
  ('M7e', case when to_regprocedure('public.apply_resume_prefill(uuid,jsonb,jsonb)') is null then false
          else has_function_privilege('authenticated', 'public.apply_resume_prefill(uuid,jsonb,jsonb)', 'execute')
           and not has_function_privilege('anon', 'public.apply_resume_prefill(uuid,jsonb,jsonb)', 'execute') end,
          '0007: signed-in students (not visitors) can apply reviewed suggestions'),
  -- Migration 0008 (application preferences, answer library, autofill sessions + résumé authorization)
  ('M8a', (select count(*) = 5 from t8 where to_regclass('public.' || name) is not null), '0008: all 5 tables exist'),
  ('M8b', (select count(*) = 4 from information_schema.columns where table_schema = 'public' and table_name = 'application_autofill_sessions'
           and column_name in ('selected_resume_id', 'selected_resume_path', 'authorized_origin', 'resume_share_authorized_at')),
          '0008 (current version): résumé authorization columns exist'),
  ('M8c', (select count(*) = 2 from pg_constraint where conname in ('application_autofill_sessions_resume_fields_check',
           'application_autofill_sessions_resume_share_check')), '0008 (current version): résumé authorization checks exist'),
  ('M8d', (select count(*) = 5 from t8 join pg_class c on c.oid = to_regclass('public.' || t8.name) where c.relrowsecurity),
          '0008: row-level security on for all 5 tables'),
  ('M8e', (select count(*) = 20 from pg_policies where schemaname = 'public' and policyname like 'Own rows: %'
           and tablename in (select name from t8)), '0008: 4 own-row policies on each of the 5 tables'),
  ('M8f', (select count(*) = 5 from t8 where to_regclass('public.' || name) is not null
           and not has_table_privilege('anon', 'public.' || name, 'select')), '0008: signed-out visitors have no access')
)
select
  case
    when not (select ok from checks where id = 'T0') then 'STOP: this is NOT the Applyra test project (no applyra_test marker). Nothing was changed.'
    when (select bool_and(ok) from checks) then 'READY: 0007, 0008 (current) and the private resumes bucket are configured.'
    when not (select ok from checks where id = 'M7a') and not (select ok from checks where id = 'M8a') then 'NOT APPLIED: migrations 0007 and 0008 are missing in TEST.'
    when not (select ok from checks where id = 'M8a') then 'PARTIAL: 0007 present, 0008 missing in TEST.'
    when not (select ok from checks where id = 'M8b') or not (select ok from checks where id = 'M8c') then 'OUTDATED 0008: re-run the current 0008 (adds résumé authorization fields).'
    else 'ATTENTION: see FAIL lines in the report.'
  end as verdict,
  (select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from checks) as summary,
  (select string_agg(case when ok then 'PASS  ' else 'FAIL  ' end || id || '  ' || label, E'\n' order by id) from checks) as report;
