// Applies migrations 0009 + 0010 to the Applyra TEST Supabase project ONLY, after verifying its identity.
//
//   node scripts/supabase-test/activate-beta-migrations.mjs            preflight only (read-only)
//   node scripts/supabase-test/activate-beta-migrations.mjs --apply    preflight, apply, verify
//   node scripts/supabase-test/activate-beta-migrations.mjs --verify   verify an already-migrated TEST project
//
// Reads TEST_DATABASE_URL from the Git-ignored .env.supabase-test-admin.local. Never prints the
// connection string, password, tokens or personal data. Refuses the production project, refuses a
// database without the private applyra_test marker, and changes nothing unless every check passes.
// Behaviour checks run inside a transaction that is always rolled back.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const TEST_REF = 'fuhcepacsnnqfovlhkof';
const PRODUCTION_REF = 'hkwrkcaktrfwistwdclo';
const MODE = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--verify') ? 'verify' : 'preflight';
const root = new URL('../../', import.meta.url);
const file = name => readFile(new URL(name, root), 'utf8');
const results = [];
const check = (ok, label, detail = '') => { results.push({ ok: Boolean(ok), label }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const stop = message => { console.error(`\nSTOPPED before changing anything: ${message}`); process.exit(1); };

// ---------- 1. Environment file ----------
let ignored = false;
try { execFileSync('git', ['check-ignore', '-q', '.env.supabase-test-admin.local'], { cwd: root }); ignored = true; } catch { /* not ignored */ }
let text;
try { text = await file('.env.supabase-test-admin.local'); } catch { stop('.env.supabase-test-admin.local was not found.'); }
check(ignored, 'credentials file is Git-ignored');
const line = text.split(/\r?\n/).find(l => /^\s*TEST_DATABASE_URL\s*=/.test(l));
const raw = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
if (!raw) stop('TEST_DATABASE_URL is missing or empty.');
let url;
try { url = new URL(raw); } catch { stop('TEST_DATABASE_URL is not a valid connection URL (a special character in the password may need URL-encoding).'); }
const user = decodeURIComponent(url.username), host = url.hostname;
const direct = host === `db.${TEST_REF}.supabase.co`;
const pooler = /\.pooler\.supabase\.com$/.test(host) && user === `postgres.${TEST_REF}`;
check(['postgres:', 'postgresql:'].includes(url.protocol) && Boolean(url.password), 'connection string has the expected form and includes a password');
check(!raw.includes(PRODUCTION_REF), 'connection string does not reference the MAIN project');
check(direct || pooler, `connection string targets the TEST project ${TEST_REF}`, direct ? 'direct connection' : pooler ? `pooler, port ${url.port || 5432}` : 'host/user do not match TEST');
if (!ignored || raw.includes(PRODUCTION_REF) || !(direct || pooler) || !url.password) stop('the credentials file did not pass the checks above.');

// ---------- 2. Connect ----------
const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000,
  application_name: 'applyra-test-activation' });
try { await client.connect(); } catch (e) { stop(`could not connect to the database (${e.code ?? 'error'}). No credentials were printed.`); }
const q = async (sql, params) => (await client.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
check(true, 'database connection succeeded');
await q("set statement_timeout = '60s'; set lock_timeout = '10s'");

try {
  // ---------- 3. Identity (read-only) ----------
  const marker = await one("select to_regclass('applyra_test.environment') is not null as present");
  check(marker.present, 'private applyra_test marker schema exists');
  if (!marker.present) stop('this database does not carry the Applyra TEST marker.');
  const environment = await q('select * from applyra_test.environment');
  const purpose = String(environment[0]?.purpose ?? '');
  check(environment.length === 1 && /test/i.test(purpose), 'marker row identifies this as the Applyra test project', `purpose: "${purpose.slice(0, 80)}"`);
  const listings = await one(`select count(*)::int total, count(*) filter (where application_url ~ '^https://example\\.com')::int synthetic from public.internships`);
  const users = await one("select count(*)::int total, count(*) filter (where email like '%@applyra-test.invalid')::int synthetic from auth.users");
  check(listings.total <= 50 && listings.synthetic > 0, 'listings look like the synthetic TEST seed, not MAIN', `${listings.total} listings, ${listings.synthetic} on example.com`);
  console.log(`      accounts: ${users.total} total, ${users.synthetic} synthetic @applyra-test.invalid`);
  if (environment.length !== 1 || !/test/i.test(purpose) || listings.total > 50) stop('the database identity checks did not pass.');

  // ---------- 4. Migrations 0001–0008 present; 0009/0010 state ----------
  const readiness = await one(await file('supabase/test-project/08_check_resume_autofill_readiness.sql'));
  check(/^READY/.test(readiness.verdict), 'migrations 0001–0008 and the private résumé bucket (repository readiness check)', `${readiness.verdict} ${readiness.summary}`);
  const exists = async name => (await one('select to_regclass($1) is not null as yes', [`public.${name}`])).yes;
  const base = ['profiles', 'questionnaire_responses', 'resumes', 'profile_entries', 'employer_answers', 'voluntary_disclosures', 'internships',
    'saved_internships', 'employer_boards', 'internship_pipeline_control', 'resume_parse_jobs', 'application_preferences', 'answer_library', 'application_autofill_sessions'];
  const missingBase = []; for (const t of base) if (!await exists(t)) missingBase.push(t);
  check(!missingBase.length, 'tables from migrations 0001–0008 exist', missingBase.length ? `missing: ${missingBase.join(', ')}` : `${base.length} checked`);
  const T9 = ['auto_apply_beta_grants', 'auto_apply_beta_limits', 'auto_apply_beta_sessions', 'auto_apply_beta_leases'];
  const T10 = ['auto_apply_beta_allowlist', 'auto_apply_consent_records'];
  const F9 = ['reserve_auto_apply_limit', 'claim_auto_apply_browser'], F10 = ['auto_apply_beta_access', 'reserve_auto_apply_limits'];
  const present = async (tables, fns) => {
    const t = []; for (const n of tables) if (await exists(n)) t.push(n);
    const f = (await q("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname = any($1)", [fns])).map(r => r.proname);
    return [...t, ...f];
  };
  const have9 = await present(T9, F9), have10 = await present(T10, F10);
  const full9 = have9.length === T9.length + F9.length, full10 = have10.length === T10.length + F10.length;
  if (MODE !== 'verify') {
    check(!have9.length, 'migration 0009 is not installed yet', have9.length ? `found: ${have9.join(', ')}` : '');
    check(!have10.length, 'migration 0010 is not installed yet', have10.length ? `found: ${have10.join(', ')}` : '');
  }
  if (!/^READY/.test(readiness.verdict) || missingBase.length) stop('migrations 0001–0008 are not all present and current.');
  if (MODE !== 'verify' && (have9.length || have10.length)) stop('0009 or 0010 objects already exist (possibly a partial install). Review before applying; use --verify for a completed install.');
  if (MODE === 'verify' && !(full9 && full10)) stop('0009/0010 are not fully installed.');

  // Snapshot of everything that must NOT change.
  const NEW = [...T9, ...T10];
  const snapshot = async () => ({
    columns: await q("select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name <> all($1) order by 1, 2", [NEW]),
    policies: await q("select schemaname, tablename, policyname, roles::text, cmd, qual, with_check from pg_policies where tablename <> all($1) order by 1, 2, 3", [NEW]),
    functions: await q("select p.proname, pg_get_function_identity_arguments(p.oid) args, md5(p.prosrc) body, p.prosecdef, p.proacl::text acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname <> all($1) order by 1, 2", [[...F9, ...F10]]),
    grants: await q("select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name <> all($1) order by 1, 2, 3", [NEW]),
    counts: await one(`select (select count(*) from auth.users)::int users, (select count(*) from public.profiles)::int profiles, (select count(*) from public.resumes)::int resumes,
      (select count(*) from public.internships)::int internships, (select count(*) from public.saved_internships)::int bookmarks,
      (select count(*) from public.questionnaire_responses)::int questionnaires, (select count(*) from storage.objects)::int files,
      (select count(*) from public.employer_boards)::int boards, (select count(*) from applyra_test.environment)::int marker`),
  });
  const before = MODE === 'verify' ? null : await snapshot();
  if (MODE === 'preflight') { console.log('\nPreflight only: nothing was changed. Re-run with --apply to install 0009 and 0010.'); process.exitCode = results.every(r => r.ok) ? 0 : 1; }

  // ---------- 5. Apply ----------
  if (MODE === 'apply') {
    if (!results.every(r => r.ok)) stop('a preflight check failed.');
    console.log('\nApplying to TEST…');
    for (const name of ['0009_private_auto_apply_beta', '0010_auto_apply_access_and_consent']) {
      try { await client.query(await file(`supabase/migrations/${name}.sql`)); check(true, `applied ${name}.sql`); }
      catch (e) {
        await client.query('rollback').catch(() => {});
        check(false, `applied ${name}.sql`, `${e.code ?? ''} ${String(e.message).slice(0, 160)} (the migration is one transaction: nothing from this file was kept)`);
        throw new Error('migration failed');
      }
    }
    const after = await snapshot();
    for (const key of ['columns', 'policies', 'functions', 'grants', 'counts']) {
      check(JSON.stringify(after[key]) === JSON.stringify(before[key]), `existing ${key} unchanged by the migrations`);
    }
  }

  // ---------- 6. Verify (apply and verify modes) ----------
  if (MODE !== 'preflight') {
    console.log('\nVerification scripts');
    const v9 = await client.query(await file('supabase/review/auto_apply_beta_verify.sql'));
    const [tables9, fns9, policies9] = v9.map(r => r.rows);
    check(tables9.length === 4 && tables9.every(r => r.rls_enabled && !r.anon_can_read && !r.students_can_read && !r.students_can_insert && !r.students_can_update && !r.students_can_delete && r.backend_can_read),
      '0009 verify: four tables, RLS on, no visitor/student access, backend can read');
    check(fns9.length === 2 && fns9.every(r => !r.anon_can_call && !r.students_can_call && r.backend_can_call), '0009 verify: two functions, backend only');
    check(policies9.length === 0, '0009 verify: no public policies on the beta control tables');
    const v10 = await client.query(await file('supabase/review/auto_apply_0010_verify.sql'));
    const [tables10, fns10, policies10, allow, records] = v10.map(r => r.rows);
    const allowlist = tables10.find(r => r.table_name === 'auto_apply_beta_allowlist'), consent = tables10.find(r => r.table_name === 'auto_apply_consent_records');
    check(allowlist?.rls_enabled && !allowlist.anon_can_read && !allowlist.students_can_read && !allowlist.students_can_insert && allowlist.backend_can_read
      && !allowlist.backend_can_insert && !allowlist.backend_can_update && !allowlist.backend_can_delete, '0010 verify: allowlist is owner-managed (backend read-only, no student access)');
    check(consent?.rls_enabled && !consent.anon_can_read && consent.students_can_read && !consent.students_can_insert && !consent.students_can_update && !consent.students_can_delete
      && consent.backend_can_read && consent.backend_can_insert && !consent.backend_can_update && consent.backend_can_delete, '0010 verify: consent records are append-only; students may only read');
    check(fns10.length === 4 && fns10.every(r => !r.anon_can_call && !r.students_can_call && r.backend_can_call), '0010 verify: four functions, backend only');
    check(policies10.length === 1 && policies10[0].tablename === 'auto_apply_consent_records' && policies10[0].cmd === 'SELECT', '0010 verify: exactly one policy (students read own consent records)');
    check(Number(allow[0].approved_testers) === 0 || MODE === 'verify', '0010 verify: installing approved nobody', `${allow[0].approved_testers} approved, ${records[0].consent_records} consent records`);

    // ---------- 7. Behaviour, inside a transaction that is always rolled back ----------
    console.log('\nBehaviour checks (rolled back; no test rows are kept)');
    await client.query('begin');
    try {
      const accounts = await q("select id, email_confirmed_at is not null as verified from auth.users order by created_at limit 200");
      const verified = accounts.filter(a => a.verified), unverified = accounts.filter(a => !a.verified);
      const [A, B] = verified.map(a => a.id);
      const as = async (role, sub) => { await client.query('reset role'); await client.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: sub ?? '', role }), sub ?? '']); if (role !== 'postgres') await client.query(`set local role ${role}`); };
      const denied = async (label, sql, params) => {
        await client.query('savepoint s');
        try { await client.query(sql, params); await client.query('release savepoint s'); return check(false, label, 'was allowed'); }
        catch (e) { await client.query('rollback to savepoint s'); return check(e.code === '42501', label, e.code === '42501' ? '' : `unexpected error ${e.code}`); }
      };
      check(Boolean(A), 'a verified test account exists to exercise the controls', `${verified.length} verified, ${unverified.length} unverified accounts`);
      // Visitors and students: no access to control tables or functions.
      await as('anon');
      for (const t of NEW) await denied(`visitor cannot read ${t}`, `select * from public.${t} limit 1`);
      await as('authenticated', A);
      for (const t of [...T9, 'auto_apply_beta_allowlist']) await denied(`student cannot read ${t}`, `select * from public.${t} limit 1`);
      await denied('student cannot approve themselves', "insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'me', now() + interval '1 day')", [A]);
      await denied('student cannot call the access-decision function', 'select public.auto_apply_beta_access($1)', [A]);
      await denied('student cannot reserve quota', "select public.reserve_auto_apply_limits(array['x'], array[999], array[60])");
      await denied('student cannot claim a browser lease', 'select public.claim_auto_apply_browser($1, $1, $1, 60)', [A]);
      await denied('student cannot write a consent record', "insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version) values ($1, $1, 'sharing_authorization', 'forged')", [A]);
      // Allowlist + verified e-mail decision.
      const access = async id => { await as('service_role'); return (await one('select public.auto_apply_beta_access($1) r', [id])).r; };
      check(await access(A) === 'not_approved', 'a verified but unapproved account is refused');
      await as('service_role');
      await denied('backend cannot add to the allowlist', "insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'backend', now() + interval '1 day')", [A]);
      await as('postgres');
      await q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'activation check', now() + interval '1 day')", [A]);
      check(await access(A) === 'allowed', 'the owner can approve a verified account; it is then allowed');
      await as('postgres'); await q('update public.auto_apply_beta_allowlist set revoked_at = now() where user_id = $1', [A]);
      check(await access(A) === 'not_approved', 'revocation takes effect immediately');
      await as('postgres'); await q("update public.auto_apply_beta_allowlist set revoked_at = null, approved_at = now() - interval '3 days', expires_at = now() - interval '1 day' where user_id = $1", [A]);
      check(await access(A) === 'expired', 'an expired approval is refused');
      await as('postgres'); await q("update public.auto_apply_beta_allowlist set expires_at = now() + interval '1 day' where user_id = $1", [A]);
      if (unverified.length) {
        await as('postgres'); await q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'activation check', now() + interval '1 day')", [unverified[0].id]);
        check(await access(unverified[0].id) === 'email_unverified', 'an approved account with an unverified e-mail is still refused');
      } else console.log('SKIP  unverified-e-mail case: every TEST account is verified (covered by the local database test)');
      // Sessions, leases, quotas (backend role).
      await as('service_role');
      const session = async id => (await one("insert into public.auto_apply_beta_sessions(user_id, state) values ($1, '{\"status\":\"preparing\"}') returning id, revision", [id])).id;
      const s1 = await session(A), s2 = await session(A);
      const saved = await q("update public.auto_apply_beta_sessions set state = '{\"status\":\"questions_ready\"}', revision = revision + 1 where id = $1 and revision = 0 returning revision", [s1]);
      const stale = await q("update public.auto_apply_beta_sessions set state = '{}' where id = $1 and revision = 0 returning revision", [s1]);
      check(saved.length === 1 && stale.length === 0, 'session state transitions use an optimistic revision (a stale writer changes nothing)');
      const worker = '00000000-0000-4000-8000-00000000000a';
      const claim = async (u, s) => (await one('select public.claim_auto_apply_browser($1, $2, $3, 60) ok', [u, s, worker])).ok;
      check(await claim(A, s1) === true && await claim(A, s2) === false, 'one browser lease per student');
      if (B) check(await claim(B, s1) === false, "a lease cannot be claimed on another student's attempt");
      await q("update public.auto_apply_beta_leases set expires_at = now() - interval '1 minute', cloud_id = $2 where user_id = $1", [A, worker]);
      check(await claim(A, s2) === false, 'an expired lease with an unconfirmed cloud browser is not taken over');
      await q('update public.auto_apply_beta_leases set cloud_id = null where user_id = $1', [A]);
      check(await claim(A, s2) === true, 'after cleanup the lease can be taken over');
      const reserve = async (keys, limits) => (await one('select public.reserve_auto_apply_limits($1, $2, $3) ok', [keys, limits, keys.map(() => 3600)])).ok;
      const hits = async key => (await one('select hits from public.auto_apply_beta_limits where bucket_key = $1', [key]))?.hits ?? 0;
      const k = ['activation:app', 'activation:user', 'activation:global'];
      const first = await reserve(k, [1, 5, 5]), second = await reserve(k, [1, 5, 5]);
      check(first === true && second === false && await hits(k[0]) === 1 && await hits(k[1]) === 1 && await hits(k[2]) === 1, 'quotas are all-or-nothing: a refused reservation moves no counter');
      check((await one("select public.reserve_auto_apply_limit('activation:single', 1, 60) ok")).ok === true && (await one("select public.reserve_auto_apply_limit('activation:single', 1, 60) ok")).ok === false, 'single-counter limit is enforced');
      // Consent records.
      await q(`insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version, employer_name, application_url, authorized_origin, scope)
        values ($1, $2, 'sharing_authorization', 'autofill-transmit-v1', 'Fictional Company', 'https://jobs.lever.co/fictional/id', 'https://jobs.lever.co', '{"shareSavedInformation":true}')`, [A, s1]);
      await denied('backend cannot edit a consent record (append-only)', "update public.auto_apply_consent_records set scope = '{}'");
      await denied('backend cannot delete from the allowlist', 'delete from public.auto_apply_beta_allowlist');
      await as('authenticated', A);
      check((await q('select 1 from public.auto_apply_consent_records')).length === 1, 'a student can read their own consent record');
      await denied('student cannot edit a consent record', "update public.auto_apply_consent_records set scope = '{}'");
      await denied('student cannot delete a consent record', 'delete from public.auto_apply_consent_records');
      if (B) { await as('authenticated', B); check((await q('select 1 from public.auto_apply_consent_records')).length === 0, "another student cannot see that record"); }
      // Cleanup paths used by maintenance (backend role).
      await as('service_role');
      await q("update public.auto_apply_beta_sessions set expires_at = now() - interval '1 minute' where id = $1", [s2]);
      const purged = await q('delete from public.auto_apply_beta_sessions where expires_at < now() returning id');
      const leaseGone = await q('select 1 from public.auto_apply_beta_leases where session_id = $1', [s2]);
      check(purged.length === 1 && leaseGone.length === 0, 'expired attempts can be purged and their lease goes with them');
    } finally { await client.query('rollback'); await client.query('reset role').catch(() => {}); }
    const leftovers = await one(`select (select count(*) from public.auto_apply_beta_sessions)::int sessions, (select count(*) from public.auto_apply_beta_leases)::int leases,
      (select count(*) from public.auto_apply_beta_limits)::int limits, (select count(*) from public.auto_apply_consent_records)::int records,
      (select count(*) from public.auto_apply_beta_allowlist)::int allowlist, (select count(*) from public.auto_apply_beta_grants)::int grants`);
    check(MODE === 'verify' || Object.values(leftovers).every(n => n === 0), 'no test rows were left behind', JSON.stringify(leftovers));
    const failed = results.filter(r => !r.ok);
    console.log(`\n${results.length - failed.length} passed, ${failed.length} failed.`);
    process.exitCode = failed.length ? 1 : 0;
  }
} catch (e) {
  if (e.message !== 'migration failed') console.error(`\nSTOPPED: unexpected error (${e.code ?? 'error'}): ${String(e.message).slice(0, 200)}`);
  process.exitCode = 1;
} finally { await client.end().catch(() => {}); }
