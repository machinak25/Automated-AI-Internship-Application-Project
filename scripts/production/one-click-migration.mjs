// Migration 0012 (one-click apply) for TEST or MAIN. Guarded; prints only object names and counts.
//
//   node scripts/production/one-click-migration.mjs --target test                 preflight (read-only)
//   node scripts/production/one-click-migration.mjs --target test --apply         apply + verify (TEST)
//   node scripts/production/one-click-migration.mjs --target main                 preflight (read-only)
//   node scripts/production/one-click-migration.mjs --target main --apply --owner-approved
//   node scripts/production/one-click-migration.mjs --target main --verify
//   node scripts/production/one-click-migration.mjs --target main --rollback --owner-approved   remove 0012's new objects
//
// MAIN --apply refuses unless: a backup receipt from scripts/production/backup-main.mjs is < 6 h old and its dump still
// matches its checksum, and the migration file is the committed version. The migration is one transaction (a failure
// changes nothing). Existing rows in student tables are counted before and after; any loss stops with an error.
// Rollback drops ONLY the tables/functions that 0012 creates and that did not exist before it (never the allowlist,
// limits or consent tables, which TEST already had from 0009/0010), after confirming no submitted runs would be lost.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';
import { migrationBody } from './migration-transaction.mjs';

const arg = k => process.argv.includes(k);
const TARGET = process.argv[process.argv.indexOf('--target') + 1];
if (!['test', 'main'].includes(TARGET)) { console.error('Use --target test|main'); process.exit(1); }
const MODE = arg('--apply') ? 'apply' : arg('--verify') ? 'verify' : arg('--rollback') ? 'rollback' : 'preflight';
const MIGRATION = 'supabase/migrations/0012_one_click_apply.sql';
const NEW_TABLES = ['apply_authorizations', 'application_runs', 'application_run_workers', 'apply_budget', 'apply_test_receipts'];
const SHARED_TABLES = ['auto_apply_beta_allowlist', 'auto_apply_beta_limits', 'auto_apply_consent_records'];
const FUNCTIONS = ['claim_apply_run(uuid,uuid,integer)', 'release_apply_run(uuid,uuid,timestamp with time zone)', 'claim_apply_browser(uuid,uuid,integer,integer)',
  'reserve_apply_budget(text[],numeric,numeric[],integer)', 'refund_apply_budget(text[],numeric)', 'auto_apply_beta_access(uuid)', 'reserve_auto_apply_limits(text[],integer[],integer[])'];
const KEPT = ['auth.users', 'auth.identities', 'public.profiles', 'public.questionnaire_responses', 'public.resumes', 'public.profile_entries', 'public.saved_internships',
  'public.answer_library', 'public.application_preferences', 'public.internships', 'storage.objects'];

const results = []; const check = (ok, label, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const stop = m => { console.error(`\nSTOPPED: ${m}`); process.exit(1); };
const FILE = TARGET === 'main' ? '.env.supabase-main-admin.local' : '.env.supabase-test-admin.local';
const VAR = TARGET === 'main' ? 'MAIN_DATABASE_URL' : 'TEST_DATABASE_URL';
const REF = TARGET === 'main' ? PRODUCTION_REF : TEST_REF, OTHER = TARGET === 'main' ? TEST_REF : PRODUCTION_REF;
try { execFileSync('git', ['check-ignore', '-q', FILE]); } catch { stop(`${FILE} must be Git-ignored.`); }
const raw = (await readEnvFile(FILE))?.[VAR];
if (!raw) stop(`${VAR} is missing in ${FILE}.`);
if ((statSync(FILE).mode & 0o077) !== 0) stop(`run chmod 600 ${FILE}`);
const url = new URL(raw), user = decodeURIComponent(url.username);
if (!(url.hostname === `db.${REF}.supabase.co` || (/\.pooler\.supabase\.com$/.test(url.hostname) && user === `postgres.${REF}`)) || raw.includes(OTHER)) stop(`not the ${TARGET.toUpperCase()} project.`);

const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-one-click-migration', statement_timeout: 120000 });
await client.connect();
const q = async (sql, params) => (await client.query(sql, params)).rows;
const counts = async () => { const c = {}; for (const t of KEPT) { try { await q('savepoint s'); c[t] = Number((await q(`select count(*) n from ${t}`))[0].n); await q('release savepoint s'); } catch { await q('rollback to savepoint s'); c[t] = null; } } return c; };
const exists = async t => (await q('select to_regclass($1) is not null ok', [`public.${t}`]))[0].ok;
async function fingerprints(){
  const data={};
  for(const table of [...KEPT,...SHARED_TABLES.map(t=>`public.${t}`)]){
    if(!(await q('select to_regclass($1) is not null ok',[table]))[0].ok)continue;
    data[table]=(await q(`select md5(coalesce(jsonb_agg(v order by v::text),'[]'::jsonb)::text) digest from (select to_jsonb(t) v from ${table} t) s`))[0].digest;
  }
  const policies=(await q(`select md5(coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname),'[]'::jsonb)::text) digest from pg_policies p where schemaname||'.'||tablename=any($1::text[])`,[KEPT]))[0].digest;
  return{data,policies};
}

async function verify() {
  for (const t of [...NEW_TABLES, ...SHARED_TABLES]) {
    const [r] = await q(`select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'SELECT') anon_sel, has_table_privilege('anon', c.oid, 'INSERT') anon_ins
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relname=$1`, [t]);
    check(r && r.rls && !r.anon_sel && !r.anon_ins, `public.${t}: exists, row-level security on, no anonymous access`);
  }
  const [s] = await q(`select has_table_privilege('authenticated','public.application_runs','SELECT') sel, has_table_privilege('authenticated','public.application_runs','INSERT') ins,
    has_table_privilege('authenticated','public.application_runs','UPDATE') upd, has_table_privilege('authenticated','public.application_run_workers','SELECT') wsel,
    has_table_privilege('authenticated','public.apply_budget','SELECT') bsel, has_table_privilege('authenticated','public.auto_apply_beta_allowlist','SELECT') asel`);
  check(s.sel && !s.ins && !s.upd, 'students can read (own) runs but never write them');
  check(!s.wsel && !s.bsel && !s.asel, 'worker state, budgets and the allowlist are backend-only');
  for (const f of FUNCTIONS) {
    const [r] = await q(`select has_function_privilege('authenticated', $1::regprocedure, 'execute') stu, has_function_privilege('service_role', $1::regprocedure, 'execute') svc`, [`public.${f}`]);
    check(!r.stu && r.svc, `${f.split('(')[0]}: backend only`);
  }
  const [c] = await q(`select pg_get_constraintdef(oid) d from pg_constraint where conname='auto_apply_consent_records_event_check'`);
  check(/apply_authorization/.test(c?.d ?? ''), 'consent records accept the one-click events');
  const [ix] = await q(`select count(*)::int n from pg_indexes where schemaname='public' and indexname in ('application_runs_one_active','application_runs_one_submitted')`);
  check(ix.n === 2, 'duplicate-prevention indexes exist');
}

try {
  console.log(`${TARGET.toUpperCase()} ${MODE}: Postgres ${(await q('show server_version'))[0].server_version}\n`);
  if (MODE === 'verify') { await q('begin read only'); await verify(); await q('rollback'); }
  else if (MODE === 'rollback') {
    if (!arg('--owner-approved')) stop('--rollback needs --owner-approved.');
    await q('begin');
    const submitted = (await exists('application_runs')) ? Number((await q(`select count(*) n from public.application_runs where status in ('submitted','submission_uncertain')`))[0].n) : 0;
    if (submitted && !arg('--discard-history')) { await q('rollback'); stop(`${submitted} submitted run(s) exist; add --discard-history only if you accept losing that history.`); }
    for (const f of FUNCTIONS.slice(0, 5)) await q(`drop function if exists public.${f}`);
    for (const t of ['application_run_workers', 'application_runs', 'apply_budget', 'apply_test_receipts', 'apply_authorizations']) await q(`drop table if exists public.${t}`);
    await q('commit'); check(true, 'removed 0012 tables and functions (allowlist, limits and consent records kept)');
  } else {
    await q('begin read only');
    for (const [t, cols] of Object.entries({ profiles: ['user_id', 'first_name', 'last_name', 'contact_email', 'phone', 'school', 'degree_level', 'major', 'graduation_year', 'onboarding_completed_at'],
      resumes: ['id', 'user_id', 'storage_path', 'file_name', 'file_size', 'mime_type', 'is_default'], answer_library: ['user_id', 'question_key', 'scope', 'scope_value'],
      internships: ['id', 'provider', 'board_id', 'external_id', 'application_url', 'is_active', 'is_approved'],
      questionnaire_responses: ['user_id','declined_questions','authorized_to_work_us','requires_sponsorship'],
      application_preferences: ['user_id','declined_fields'],profile_entries:['id','user_id','entry_type','title'],
      employer_answers:['id','user_id'],work_authorizations:['id','user_id','country_code','authorized','confirmed_at'],
      export_control_eligibility:['user_id','us_person_status','confirmed_at'],voluntary_disclosures:['user_id','gender','ethnicity','veteran_status'] })) {
      const have = new Set((await q(`select column_name from information_schema.columns where table_schema='public' and table_name=$1`, [t])).map(r => r.column_name));
      const missing = cols.filter(c => !have.has(c));
      check(have.size && !missing.length, `prerequisite public.${t}`, missing.length ? `missing ${missing.join(', ')}` : `${cols.length} columns present`);
    }
    const present = []; for (const t of NEW_TABLES) if (await exists(t)) present.push(t);
    check(true, 'new one-click tables already present', present.length ? present.join(', ') : 'none (clean install)');
    const shared = []; for (const t of SHARED_TABLES) if (await exists(t)) shared.push(t);
    console.log(`INFO  access-control tables already present: ${shared.join(', ') || 'none'} (0012 keeps them and adds what is missing)`);
    const before = await counts(); await q('rollback');
    console.log('Existing rows (kept):', JSON.stringify(before));
    let clean = true; try { execFileSync('git', ['diff', '--quiet', 'HEAD', '--', MIGRATION]); execFileSync('git', ['ls-files', '--error-unmatch', MIGRATION], { stdio: 'ignore' }); } catch { clean = false; }
    if (TARGET === 'main') {
      check(clean, 'migration file is the committed, tested version');
      let receipt = null; try { receipt = JSON.parse(readFileSync('reports/main-backup-verified.json', 'utf8')); } catch { /* none */ }
      const fresh = receipt && Date.now() - Date.parse(receipt.verifiedAt) < 6 * 3600e3;
      const intact = receipt && existsSync(receipt.file) && createHash('sha256').update(readFileSync(receipt.file)).digest('hex') === receipt.sha256;
      check(fresh && intact, 'verified MAIN backup from the last 6 hours', receipt ? `${receipt.file}, verified ${receipt.verifiedAt}` : 'run node scripts/production/backup-main.mjs first');
    } else console.log(`INFO  migration file committed: ${clean}`);
    if (!results.every(Boolean)) stop('a preflight check failed.');
    if (MODE === 'preflight') { console.log(`\nPreflight passed.${TARGET === 'main' ? ' Apply only with --apply --owner-approved.' : ''}`); process.exit(0); }
    if (TARGET === 'main' && !arg('--owner-approved')) stop('MAIN --apply needs --owner-approved.');
    let after,commitAttempted=false;
    try {
      await q('begin isolation level repeatable read');
      const protectedBefore=await fingerprints();
      await q(migrationBody(readFileSync(MIGRATION,'utf8')));
      await verify();after=await counts();
      for (const t of KEPT) if (before[t] !== null) check(after[t] >= before[t], `${t} rows preserved`, `${before[t]} → ${after[t]}`);
      const protectedAfter=await fingerprints();
      for(const [table,digest] of Object.entries(protectedBefore.data))check(protectedAfter.data[table]===digest,`${table} data fingerprint unchanged`);
      check(protectedAfter.policies===protectedBefore.policies,'existing student, storage and internship RLS policies unchanged');
      if(!results.every(Boolean))throw Error('post_install_verification_failed');
      commitAttempted=true;await q('commit');check(true,'applied and verified 0012_one_click_apply before commit');
    }catch(e){await q('rollback').catch(()=>{});stop(commitAttempted?'Commit outcome is uncertain; run read-only verification before any retry.':`0012 failed verification and was rolled back (${e.code??'verification_error'}).`);}
    if (TARGET === 'main') writeFileSync('reports/main-0012-applied.json', JSON.stringify({ appliedAt: new Date().toISOString(), before, after }, null, 1), { mode: 0o600 });
  }
} finally { await client.end(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed (${TARGET} ${MODE}).`);
process.exit(results.every(Boolean) ? 0 : 1);
