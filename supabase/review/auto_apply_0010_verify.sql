-- READ ONLY. Run manually in the intended project after 0010, never automatically.
-- No tokens, private session payloads, résumé paths or personal data are selected.

-- 1. New tables: RLS on; visitors/students cannot touch the allowlist; students can only READ
--    their own consent records; the backend can read the allowlist but never change it.
select c.relname as table_name, c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', c.oid, 'SELECT') as anon_can_read,
  has_table_privilege('authenticated', c.oid, 'SELECT') as students_can_read,
  has_table_privilege('authenticated', c.oid, 'INSERT') as students_can_insert,
  has_table_privilege('authenticated', c.oid, 'UPDATE') as students_can_update,
  has_table_privilege('authenticated', c.oid, 'DELETE') as students_can_delete,
  has_table_privilege('service_role', c.oid, 'SELECT') as backend_can_read,
  has_table_privilege('service_role', c.oid, 'INSERT') as backend_can_insert,
  has_table_privilege('service_role', c.oid, 'UPDATE') as backend_can_update,
  has_table_privilege('service_role', c.oid, 'DELETE') as backend_can_delete
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('auto_apply_beta_allowlist', 'auto_apply_consent_records')
order by c.relname;
-- Expect:
--   auto_apply_beta_allowlist   rls true; anon/students all false; backend read true, insert/update/delete false.
--   auto_apply_consent_records  rls true; anon false; students read true (own rows only, by policy),
--                               insert/update/delete false; backend read/insert/delete true, update false.

-- 2. Functions: backend only.
select p.proname,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_call,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as students_can_call,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as backend_can_call
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('auto_apply_beta_access', 'reserve_auto_apply_limits', 'claim_auto_apply_browser', 'reserve_auto_apply_limit')
order by 1;
-- Expect: four rows; false, false, true.

-- 3. Policies: exactly one, the students' read-own policy on consent records.
select tablename, policyname, roles, cmd from pg_policies
where schemaname = 'public' and tablename in ('auto_apply_beta_allowlist', 'auto_apply_consent_records');

-- 4. Nobody is approved by installing the migration (counts only).
select count(*) as approved_testers,
  count(*) filter (where revoked_at is null and expires_at > now()) as currently_active
from public.auto_apply_beta_allowlist;
select count(*) as consent_records from public.auto_apply_consent_records;
