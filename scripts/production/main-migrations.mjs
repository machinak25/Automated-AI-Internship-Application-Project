// MAIN database migrations for Fill from Resume: 0007 → 0008 → 0011. Guarded; nothing runs without owner approval.
//
//   node scripts/production/main-migrations.mjs                        PREFLIGHT (read-only transaction)
//   node scripts/production/main-migrations.mjs --apply --owner-approved   apply 0007, 0008, 0011, then verify
//   node scripts/production/main-migrations.mjs --verify               read-only verification after applying
//
// Needs MAIN_DATABASE_URL in the Git-ignored .env.supabase-main-admin.local (see docs/launch-account-setup.md §3).
// --apply refuses unless: a backup receipt from scripts/production/backup-main.mjs is < 6 h old and its dump file still
// matches its checksum; the three migration files are unmodified since the last commit; every prerequisite table and
// column exists; none of the new objects exist yet (no half-installed state). Each migration is one transaction, so a
// failure changes nothing. Existing rows are counted before and after; any loss stops with an error.
// Prints only object names and counts; never data or credentials.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';

const MODE = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--verify') ? 'verify' : 'preflight';
const MIGRATIONS = ['0007_resume_prefill', '0008_application_preferences', '0011_resume_prefill_review_again'];
const NEW_TABLES = ['resume_parse_jobs', 'resume_answer_sources', 'resume_entry_links',
  'application_preferences', 'answer_library', 'work_authorizations', 'export_control_eligibility', 'application_autofill_sessions'];
const PREREQ = {
  profiles: ['user_id', 'full_name', 'first_name', 'last_name', 'phone', 'city', 'state', 'school', 'degree_level', 'major', 'minor',
    'graduation_month', 'graduation_year', 'gpa', 'linkedin_url', 'github_url', 'portfolio_url', 'onboarding_step'],
  questionnaire_responses: ['user_id', 'programming_languages', 'software_tools', 'technical_skills', 'certifications', 'languages_spoken', 'declined_questions'],
  profile_entries: ['id', 'user_id', 'entry_type', 'title', 'organization', 'location', 'start_month', 'start_year', 'end_month', 'end_year', 'is_current', 'description'],
  resumes: ['id', 'user_id', 'storage_path', 'file_name', 'file_size', 'mime_type', 'is_default'],
};
const KEPT = ['auth.users', 'public.profiles', 'public.questionnaire_responses', 'public.resumes', 'public.profile_entries',
  'public.saved_internships', 'public.voluntary_disclosures', 'public.employer_answers', 'storage.objects'];

const results = []; const check = (ok, label, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const stop = m => { console.error(`\nSTOPPED (nothing changed): ${m}`); process.exit(1); };
// --rehearse-test: run only the read-only --verify checks against TEST (where these migrations are installed).
const REHEARSE = process.argv.includes('--rehearse-test');
if (REHEARSE && MODE !== 'verify') stop('--rehearse-test only supports --verify.');
const FILE = REHEARSE ? '.env.supabase-test-admin.local' : '.env.supabase-main-admin.local';
const VAR = REHEARSE ? 'TEST_DATABASE_URL' : 'MAIN_DATABASE_URL', REF = REHEARSE ? TEST_REF : PRODUCTION_REF, OTHER = REHEARSE ? PRODUCTION_REF : TEST_REF;
try { execFileSync('git', ['check-ignore', '-q', FILE]); } catch { stop(`${FILE} must be Git-ignored.`); }
const raw = (await readEnvFile(FILE))?.[VAR];
if (!raw) stop(`${VAR} is missing in ${FILE}.`);
if ((statSync(FILE).mode & 0o077) !== 0) stop(`run chmod 600 ${FILE}`);
const url = new URL(raw), user = decodeURIComponent(url.username);
if (!(url.hostname === `db.${REF}.supabase.co` || (/\.pooler\.supabase\.com$/.test(url.hostname) && user === `postgres.${REF}`)) || raw.includes(OTHER)) stop(`not the ${REHEARSE ? 'TEST' : 'MAIN'} project.`);

const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-main-migrations', statement_timeout: 120000 });
await client.connect();
const q = async (sql, params) => (await client.query(sql, params)).rows;
const counts = async () => { const c = {}; for (const t of KEPT) { try { await q('savepoint s'); c[t] = Number((await q(`select count(*) n from ${t}`))[0].n); await q('release savepoint s'); } catch { await q('rollback to savepoint s'); c[t] = null; } } return c; };
const tableExists = async t => (await q('select to_regclass($1) is not null ok', [`public.${t}`]))[0].ok;

async function verifyInstalled() {
  for (const t of NEW_TABLES) {
    const [row] = await q(`select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'SELECT') anon_select, has_table_privilege('anon', c.oid, 'INSERT') anon_insert
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = $1`, [t]);
    check(row && row.rls && !row.anon_select && !row.anon_insert, `public.${t}: exists, row-level security on, no anonymous access`);
  }
  for (const t of ['resume_parse_jobs', 'resume_answer_sources', 'resume_entry_links']) {
    const [p] = await q(`select has_table_privilege('authenticated', $1, 'INSERT') ins, has_table_privilege('authenticated', $1, 'UPDATE') upd`, [`public.${t}`]);
    check(!p.ins && !p.upd, `public.${t}: students cannot insert or update directly (only through the reviewed save)`);
  }
  const [f] = await q(`select position('previouslyApplied' in pg_get_functiondef('public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure)) > 0 is_0011,
      has_function_privilege('anon', 'public.apply_resume_prefill(uuid,jsonb,jsonb)', 'execute') anon_exec,
      has_function_privilege('authenticated', 'public.apply_resume_prefill(uuid,jsonb,jsonb)', 'execute') auth_exec,
      has_function_privilege('authenticated', 'public.claim_resume_parse(uuid,uuid,uuid,text,text,text)', 'execute') student_claim`);
  check(f.is_0011, 'apply_resume_prefill is the 0011 version');
  check(!f.anon_exec && f.auth_exec, 'apply_resume_prefill: signed-in students only');
  check(!f.student_claim, 'claim_resume_parse: backend only (students cannot start paid extractions directly)');
  const [col] = await q(`select count(*)::int n from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='contact_email'`);
  check(col.n === 1, 'profiles.contact_email exists');
}

try {
  console.log(`${REHEARSE ? 'TEST rehearsal' : 'MAIN'} ${MODE}: Postgres ${(await q('show server_version'))[0].server_version}\n`);
  if (MODE === 'verify') { await q('begin read only'); await verifyInstalled(); await q('rollback'); }
  else {
    await q('begin read only');
    for (const [t, cols] of Object.entries(PREREQ)) {
      const have = new Set((await q(`select column_name from information_schema.columns where table_schema='public' and table_name=$1`, [t])).map(r => r.column_name));
      const missing = cols.filter(c => !have.has(c));
      check(have.size && !missing.length, `prerequisite public.${t}`, missing.length ? `missing ${missing.join(', ')}` : `${cols.length} columns present`);
    }
    check((await q(`select count(*)::int n from storage.buckets where id='resumes'`))[0].n === 1, 'private "resumes" storage bucket exists');
    const present = []; for (const t of NEW_TABLES) if (await tableExists(t)) present.push(t);
    check(present.length === 0, 'none of the new tables exist yet (clean install)', present.length ? `already present: ${present.join(', ')}` : '');
    const before = await counts();
    console.log('Existing rows (kept):', JSON.stringify(before));
    await q('rollback');
    for (const m of MIGRATIONS) {
      let clean = true; try { execFileSync('git', ['diff', '--quiet', 'HEAD', '--', `supabase/migrations/${m}.sql`]); } catch { clean = false; }
      check(clean && existsSync(`supabase/migrations/${m}.sql`), `migration file ${m}.sql is the committed, tested version`);
    }
    let receipt = null; try { receipt = JSON.parse(readFileSync('reports/main-backup-verified.json', 'utf8')); } catch { /* none */ }
    const fresh = receipt && Date.now() - Date.parse(receipt.verifiedAt) < 6 * 3600e3;
    const intact = receipt && existsSync(receipt.file) && createHash('sha256').update(readFileSync(receipt.file)).digest('hex') === receipt.sha256;
    check(fresh && intact, 'verified MAIN backup from the last 6 hours', receipt ? `${receipt.file}, verified ${receipt.verifiedAt}` : 'run node scripts/production/backup-main.mjs first');
    if (!results.every(Boolean)) stop('a preflight check failed.');
    if (MODE === 'preflight') { console.log('\nPreflight passed. Apply only after owner approval: --apply --owner-approved'); process.exit(0); }
    if (!process.argv.includes('--owner-approved')) stop('--apply needs --owner-approved (explicit owner approval of these exact migrations).');

    for (const m of MIGRATIONS) {
      try { await q(readFileSync(`supabase/migrations/${m}.sql`, 'utf8')); check(true, `applied ${m}`); }
      catch (e) { await q('rollback').catch(() => {}); stop(`${m} failed and was rolled back (${e.code ?? ''} ${String(e.message).slice(0, 160)}). Earlier migrations in this run stay installed; rerun preflight.`); }
      // After EACH migration: no existing row may disappear; stop at once otherwise.
      await q('begin read only'); const now = await counts(); await q('rollback');
      const lost = KEPT.filter(t => before[t] !== null && !(now[t] >= before[t]));
      check(!lost.length, `existing rows intact after ${m}`, lost.length ? `fewer rows in ${lost.join(', ')}` : KEPT.map(t => `${t.split('.')[1]} ${now[t]}`).join(', '));
      if (lost.length) stop(`row counts dropped after ${m}; restore from ${receipt.file} if needed.`);
    }
    await q('begin read only'); await verifyInstalled();
    const after = await counts(); await q('rollback');
    for (const t of KEPT) if (before[t] !== null) check(after[t] >= before[t], `${t} rows preserved`, `${before[t]} → ${after[t]}`);
    writeFileSync('reports/main-migrations-applied.json', JSON.stringify({ appliedAt: new Date().toISOString(), migrations: MIGRATIONS, before, after }, null, 1), { mode: 0o600 });
  }
} finally { await client.end(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed (${MODE}).`);
process.exit(results.every(Boolean) ? 0 : 1);
