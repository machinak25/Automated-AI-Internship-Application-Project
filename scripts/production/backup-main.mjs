// Recoverable LOGICAL backup of the MAIN database, verified. READ-ONLY against MAIN.
//
//   1. brew install libpq                                   (provides pg_dump / pg_restore; no Docker needed)
//   2. Put the MAIN connection string in the Git-ignored file .env.supabase-main-admin.local:
//        MAIN_DATABASE_URL=postgresql://postgres.hkwrkcaktrfwistwdclo:<password>@<region>.pooler.supabase.com:5432/postgres
//      (Dashboard → Connect → Session pooler; `chmod 600 .env.supabase-main-admin.local`). Never paste it into chat.
//   3. node scripts/production/backup-main.mjs
//
// Writes backups/main-<UTC time>.dump (pg_dump custom format, all schemas incl. auth and storage metadata) and
// verifies it WITHOUT restoring anywhere: the archive must list every critical table, and the number of rows stored
// for each must equal the live count, read in a READ ONLY transaction. Prints table names and counts only.
// Storage FILES (résumé PDFs) are not in any database backup; the launch migrations do not touch them.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, chmodSync, openSync, closeSync } from 'node:fs';
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';

// --rehearse-test runs the identical procedure against TEST (synthetic data) to prove the tooling before MAIN.
const REHEARSE = process.argv.includes('--rehearse-test');
const FILE = REHEARSE ? '.env.supabase-test-admin.local' : '.env.supabase-main-admin.local';
const VAR = REHEARSE ? 'TEST_DATABASE_URL' : 'MAIN_DATABASE_URL';
const REF = REHEARSE ? TEST_REF : PRODUCTION_REF, OTHER = REHEARSE ? PRODUCTION_REF : TEST_REF;
const stop = m => { console.error(`STOPPED: ${m}`); process.exit(1); };
try { execFileSync('git', ['check-ignore', '-q', FILE]); } catch { stop(`${FILE} must be Git-ignored.`); }
const raw = (await readEnvFile(FILE))?.[VAR];
if (!raw) stop(`${VAR} is missing in ${FILE}.`);
if ((statSync(FILE).mode & 0o077) !== 0) stop(`${FILE} is readable by other users; run chmod 600 ${FILE}.`);
let url; try { url = new URL(raw); } catch { stop('MAIN_DATABASE_URL is not a valid URL (URL-encode special characters in the password).'); }
const user = decodeURIComponent(url.username);
const isTarget = url.hostname === `db.${REF}.supabase.co` || (/\.pooler\.supabase\.com$/.test(url.hostname) && user === `postgres.${REF}`);
if (!isTarget || raw.includes(OTHER)) stop(`the connection string does not target the ${REHEARSE ? 'TEST' : 'MAIN'} project.`);

const bin = name => { for (const p of ['/opt/homebrew/opt/libpq/bin', '/usr/local/opt/libpq/bin']) if (existsSync(`${p}/${name}`)) return `${p}/${name}`; stop(`${name} not found; run: brew install libpq`); };
const pgDump = bin('pg_dump'), pgRestore = bin('pg_restore');

const CRITICAL = ['auth.users', 'auth.identities', 'public.profiles', 'public.questionnaire_responses', 'public.resumes', 'public.profile_entries',
  'public.saved_internships', 'public.voluntary_disclosures', 'public.employer_answers', 'public.internships', 'storage.objects'];
const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-backup-verify' });
await client.connect();
const countAll = async () => { const c = {}; for (const t of CRITICAL) {
  try { await client.query('savepoint s'); c[t] = Number((await client.query(`select count(*) n from ${t}`)).rows[0].n); await client.query('release savepoint s'); }
  catch { await client.query('rollback to savepoint s'); c[t] = null; } } return c; };
mkdirSync('backups', { recursive: true, mode: 0o700 });
chmodSync('backups',0o700);
const out = `backups/${REHEARSE ? 'test-rehearsal' : 'main'}-pre-0012-${new Date().toISOString().replace(/[:.]/g, '').slice(0, 15)}Z.dump`;
try{execFileSync('git',['check-ignore','-q','--',out]);}catch{stop('Backup output must be Git-ignored.');}
closeSync(openSync(out,'wx',0o600));
// Keep the database password out of process arguments and shell history.
const dumpEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PG'))),PGHOST:url.hostname,PGPORT:url.port||'5432',PGUSER:user,
  PGDATABASE:decodeURIComponent(url.pathname.slice(1)),PGPASSWORD:decodeURIComponent(url.password),PGSSLMODE:'require'};
const dumpArgs = extra => ['--format=custom', '--no-owner', `--file=${out}`, ...extra];
const clean = t => (t || '').split('\n').filter(l => !/password|postgresql:\/\//i.test(l)).slice(0, 4).join(' ');
let live, after = null;
try {
  // Count and dump from ONE frozen snapshot, so the comparison is exact even while imports or sign-ups happen.
  await client.query('begin isolation level repeatable read read only');
  console.log(`Connected to ${REHEARSE ? 'TEST (rehearsal)' : 'MAIN'} (Postgres ${(await client.query('show server_version')).rows[0].server_version}); read-only snapshot.`);
  const snapshot = (await client.query('select pg_export_snapshot() id')).rows[0].id;
  live = await countAll();
  console.log(`Dumping to ${out} …`);
  let dump = spawnSync(pgDump, dumpArgs([`--snapshot=${snapshot}`]), { encoding: 'utf8',env:dumpEnv });
  if (dump.status !== 0 && /snapshot/i.test(dump.stderr)) {
    console.log('The connection pooler does not share snapshots; dumping without one and comparing against counts before and after.');
    dump = spawnSync(pgDump, dumpArgs([]), { encoding: 'utf8',env:dumpEnv });
    await client.query('rollback'); await client.query('begin read only'); after = await countAll();
  }
  if (dump.status !== 0) stop(`pg_dump failed: ${clean(dump.stderr)}`);
} finally { await client.query('rollback').catch(() => {}); await client.end(); }
chmodSync(out, 0o600);

const list = spawnSync(pgRestore, ['--list', out], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (list.status !== 0) stop('pg_restore cannot read the archive.');
let ok = true;
for (const t of CRITICAL) {
  const [schema, table] = t.split('.');
  if (live[t] === null) { console.log(`skip  ${t} (not present in MAIN)`); continue; }
  if (!new RegExp(`TABLE DATA ${schema} ${table} `).test(list.stdout)) { console.log(`FAIL  ${t}: no data entry in the archive`); ok = false; continue; }
  const data = spawnSync(pgRestore, ['--data-only', `--schema=${schema}`, `--table=${table}`, '--file=-', out], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024 });
  const lines = data.stdout.split('\n'); const start = lines.findIndex(l => l.startsWith('COPY ')); const end = lines.indexOf('\\.', start);
  const stored = start === -1 ? 0 : end - start - 1;
  const same = stored === live[t] || (after && stored === after[t]); ok &&= Boolean(same);
  console.log(`${same ? 'OK  ' : 'FAIL'}  ${t}: ${stored} rows in backup, ${live[t]} live${after ? ` (${after[t]} after)` : ' (same snapshot)'}`);
}
// Record a verification receipt (counts and checksum only, no data) that the MAIN migration runner requires.
if (ok && !REHEARSE) {
  const { createHash } = await import('node:crypto'); const { readFileSync, writeFileSync } = await import('node:fs');
  writeFileSync('reports/main-backup-verified.json', JSON.stringify({ file: out, sha256: createHash('sha256').update(readFileSync(out)).digest('hex'),
    verifiedAt: new Date().toISOString(), counts: live }, null, 1), { mode: 0o600 });
}
console.log(`\n${ok ? 'VERIFIED' : 'NOT VERIFIED'}: ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB). Keep it offline; it contains student data.`);
process.exit(ok ? 0 : 1);
