// The read-only TEST readiness check (supabase/test-project/08_check_resume_autofill_readiness.sql) gives the right
// verdict on a local Supabase-like database: wrong project, migrations missing, older 0008, and ready. No network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createLocalApplyraDb } from '../e2e/local-db.mjs';

const check = await readFile(new URL('../../supabase/test-project/08_check_resume_autofill_readiness.sql', import.meta.url), 'utf8');
const run = async L => (await L.db.query(check)).rows[0];
const marker = L => L.db.exec('create schema applyra_test; create table applyra_test.environment (purpose text)');

test('readiness check: STOP outside TEST, NOT APPLIED, OUTDATED 0008, READY — and it changes nothing', async () => {
  const bare = await createLocalApplyraDb({ migrations: ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire'] });
  try {
    assert.match((await run(bare)).verdict, /^STOP: this is NOT the Applyra test project/);
    await marker(bare);
    const r = await run(bare);
    assert.match(r.verdict, /^NOT APPLIED/); assert.match(r.report, /PASS {2}S2 {2}bucket "resumes" is PRIVATE/);
    assert.match(r.report, /PASS {2}S7 /); assert.match(r.report, /FAIL {2}M7a /);
  } finally { await bare.db.close(); }

  const full = await createLocalApplyraDb();
  try {
    await marker(full);
    const before = (await full.db.query("select count(*)::int n from pg_class where relnamespace = 'public'::regnamespace")).rows[0].n;
    const r = await run(full);
    assert.match(r.verdict, /^READY/, r.report); assert.match(r.summary, / 0 failed$/);
    assert.equal((await full.db.query("select count(*)::int n from pg_class where relnamespace = 'public'::regnamespace")).rows[0].n, before, 'read-only');
    await full.db.exec('alter table public.application_autofill_sessions drop constraint application_autofill_sessions_resume_share_check');
    assert.match((await run(full)).verdict, /^OUTDATED 0008/);
  } finally { await full.db.close(); }
});
