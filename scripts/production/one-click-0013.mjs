// Migration 0013 (AI-answer opt-in + private telemetry) for TEST or MAIN. Additive columns only.
//   node scripts/production/one-click-0013.mjs --target test|main            preflight (read-only)
//   node scripts/production/one-click-0013.mjs --target test --apply
//   node scripts/production/one-click-0013.mjs --target main --apply --owner-approved   (needs a verified backup < 6 h old)
//   node scripts/production/one-click-0013.mjs --target main --rollback --owner-approved  (drops only the two new columns)
// Verifies before COMMIT: both columns exist with safe defaults, students still cannot read worker rows, RLS
// unchanged, and no existing row disappeared. Prints only names and counts.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';
import { migrationBody } from './migration-transaction.mjs';

const arg = k => process.argv.includes(k);
const TARGET = process.argv[process.argv.indexOf('--target') + 1];
if (!['test', 'main'].includes(TARGET)) { console.error('Use --target test|main'); process.exit(1); }
const FILE = 'supabase/migrations/0013_apply_ai_answers_and_telemetry.sql';
const results = []; const check = (ok, label, d = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${d ? ` — ${d}` : ''}`); return Boolean(ok); };
const stop = m => { console.error(`\nSTOPPED (nothing changed): ${m}`); process.exit(1); };
const envFile = TARGET === 'main' ? '.env.supabase-main-admin.local' : '.env.supabase-test-admin.local';
const REF = TARGET === 'main' ? PRODUCTION_REF : TEST_REF, OTHER = TARGET === 'main' ? TEST_REF : PRODUCTION_REF;
if ((statSync(envFile).mode & 0o077) !== 0) stop(`run chmod 600 ${envFile}`);
const raw = (await readEnvFile(envFile))?.[TARGET === 'main' ? 'MAIN_DATABASE_URL' : 'TEST_DATABASE_URL'];
let ok = false; try { const u = new URL(raw), n = decodeURIComponent(u.username); ok = (u.hostname === `db.${REF}.supabase.co` || (/\.pooler\.supabase\.com$/.test(u.hostname) && n === `postgres.${REF}`)) && !raw.includes(OTHER); } catch { /* fail below */ }
if (!ok) stop(`not the ${TARGET.toUpperCase()} project.`);
const c = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-0013', statement_timeout: 60000 });
await c.connect();
const q = async (s, p) => (await c.query(s, p)).rows;
const COUNTED = ['public.application_runs', 'public.application_run_workers', 'public.apply_authorizations', 'public.auto_apply_consent_records', 'public.profiles', 'public.resumes', 'auth.users'];
const counts = async () => Object.fromEntries(await Promise.all(COUNTED.map(async t => [t, Number((await q(`select count(*) n from ${t}`))[0].n)])));
const policies = async () => (await q(`select tablename, policyname, cmd, qual from pg_policies where tablename in ('apply_authorizations','application_runs','application_run_workers') order by 1, 2`));
const columns = async () => Object.fromEntries((await q(`select table_name||'.'||column_name k, column_default d from information_schema.columns where table_schema='public' and
  ((table_name='apply_authorizations' and column_name='ai_written_answers') or (table_name='application_run_workers' and column_name='telemetry'))`)).map(r => [r.k, r.d]));
try {
  if (arg('--rollback')) {
    if (!arg('--owner-approved')) stop('--rollback needs --owner-approved.');
    await q('begin');
    await q('alter table public.application_run_workers drop constraint if exists application_run_workers_telemetry_check');
    await q('alter table public.application_run_workers drop column if exists telemetry');
    await q('alter table public.apply_authorizations drop column if exists ai_written_answers');
    await q('commit'); check(true, 'removed the two 0013 columns (everything else untouched)');
  } else {
    await q('begin read only');
    const before = await counts(), pol = JSON.stringify(await policies()), had = await columns();
    await q('rollback');
    console.log('Existing rows:', JSON.stringify(before), '| 0013 columns already present:', Object.keys(had).join(', ') || 'none');
    let committed = true; try { execFileSync('git', ['diff', '--quiet', 'HEAD', '--', FILE]); execFileSync('git', ['ls-files', '--error-unmatch', FILE], { stdio: 'ignore' }); } catch { committed = false; }
    if (TARGET === 'main') {
      check(committed, 'migration file is the committed, tested version');
      let r = null; try { r = JSON.parse(readFileSync('reports/main-backup-verified.json', 'utf8')); } catch { /* none */ }
      const fresh = r && Date.now() - Date.parse(r.verifiedAt) < 6 * 3600e3, intact = r && existsSync(r.file) && createHash('sha256').update(readFileSync(r.file)).digest('hex') === r.sha256;
      check(fresh && intact, 'verified MAIN backup from the last 6 hours', r ? `${r.file}` : 'run scripts/production/backup-main.mjs first');
    }
    if (!results.every(Boolean)) stop('a preflight check failed.');
    if (!arg('--apply')) { console.log('\nPreflight passed.'); process.exit(0); }
    if (TARGET === 'main' && !arg('--owner-approved')) stop('MAIN --apply needs --owner-approved.');
    await q('begin');
    try {
      await q(migrationBody(readFileSync(FILE, 'utf8')));
      const cols = await columns(), after = await counts();
      check(cols['apply_authorizations.ai_written_answers'] === 'false', 'apply_authorizations.ai_written_answers exists, default OFF');
      check(/'{}'::jsonb/.test(cols['application_run_workers.telemetry'] ?? ''), 'application_run_workers.telemetry exists, default {}');
      const [p] = await q(`select has_table_privilege('authenticated','public.application_run_workers','SELECT') stu, has_table_privilege('anon','public.application_run_workers','SELECT') anon`);
      check(!p.stu && !p.anon, 'telemetry stays backend-only (students and visitors cannot read worker rows)');
      check(JSON.stringify(await policies()) === pol, 'row-level security policies unchanged');
      for (const t of COUNTED) check(after[t] === before[t], `${t} rows preserved`, `${before[t]} → ${after[t]}`);
      if (!results.every(Boolean)) throw new Error('verification failed');
      await q('commit'); check(true, 'committed 0013');
    } catch (e) { await q('rollback').catch(() => {}); stop(`0013 rolled back (${String(e.message).slice(0, 120)}).`); }
  }
} finally { await c.end(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed (${TARGET}).`);
