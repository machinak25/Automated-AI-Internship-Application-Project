// Runs the Supabase TEST-PROJECT procedure (supabase/test-project/) end to end in a LOCAL
// simulation: PGlite with Supabase-like roles, default privileges, auth.uid(), auth.users and
// storage stand-ins, executed as a non-superuser owner. This is NOT Supabase; it only keeps the
// step-by-step scripts working as the migrations evolve. No network or credentials.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const dir = new URL('../../../supabase/', import.meta.url);
const sql = async (name, { noSleep = false } = {}) => {
  const text = await readFile(new URL(name, dir), 'utf8');
  return noSleep ? text.replace(/pg_sleep\(20\)/g, 'pg_sleep(0)') : text;
};

async function supabaseLike() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role sim_postgres login createrole;
    grant anon, authenticated, service_role to sim_postgres;
    grant create on database postgres to sim_postgres;
    grant create, usage on schema public to sim_postgres;
    create schema auth;
    create table auth.users (id uuid primary key, instance_id uuid, aud varchar(255), role varchar(255), email varchar(255),
      encrypted_password varchar(255), email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
      created_at timestamptz, updated_at timestamptz, confirmation_token varchar(255), recovery_token varchar(255),
      email_change_token_new varchar(255), email_change varchar(255),
      is_sso_user boolean not null default false, is_anonymous boolean not null default false);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
        (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role, sim_postgres;
    grant all on auth.users to sim_postgres;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.buckets owner to sim_postgres; alter table storage.objects owner to sim_postgres;
    grant usage on schema storage to anon, authenticated, service_role, sim_postgres;
    alter default privileges for role sim_postgres in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges for role sim_postgres in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges for role sim_postgres in schema public grant all on sequences to anon, authenticated, service_role;
    set session authorization sim_postgres;`);
  const run = async text => (await db.exec(text)).at(-1)?.rows?.[0] ?? {};
  const refused = async text => {
    try { await db.exec(text); return false; } catch (error) { await db.exec('rollback').catch(() => {}); return /STOP/.test(error.message); }
  };
  return { db, run, refused };
}

test('test-project scripts: guarded, preserve data, verify 0006, register disabled boards, and reset cleanly', async () => {
  const { db, run, refused } = await supabaseLike();
  try {
    assert.match((await run(await sql('test-project/00_preflight.sql'))).verdict, /^EMPTY/);
    assert.match((await run(await sql('test-project/01_foundation.sql'))).result, /STEP 1 DONE/);
    assert.ok(await refused(await sql('test-project/01_foundation.sql')), 'foundation refuses a non-empty project');
    assert.ok(await refused(await sql('test-project/02_seed_before_0006.sql')), 'seed refuses before 0001–0005');
    for (const m of ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0003_internship_discovery',
      '0004_importer_safety', '0005_automated_internship_pipeline']) await db.exec(await sql(`migrations/${m}.sql`));
    await db.exec(await sql('tests/importer_safety.sql'));
    assert.equal((await run(await sql('test-project/02_seed_before_0006.sql'))).snapshot_items, 13);
    assert.ok(await refused(await sql('test-project/03_verify_0006.sql')), 'verify refuses before 0006');
    await db.exec(await sql('migrations/0006_pipeline_operations.sql'));
    await db.exec(await sql('migrations/0006_pipeline_operations.sql'));
    assert.ok(await refused(await sql('test-project/02_seed_before_0006.sql')), 'no post-0006 "before" snapshot');

    const verify = await run(await sql('test-project/03_verify_0006.sql'));
    assert.match(verify.summary, / 0 failed$/, verify.report?.split('\n').filter(l => l.startsWith('FAIL')).join('\n'));
    assert.ok(Number(verify.summary.split(' ')[0]) >= 90);

    const descriptions = await run(await sql('test-project/07_full_descriptions.sql'));
    assert.equal(descriptions.summary, '9 passed, 0 failed', descriptions.report);

    for (let i = 0; i < 2; i++) {
      const batch = await run(await sql('test-project/04_disabled_board_batch.sql'));
      assert.match(batch.verdict, /^STEP 7 PASSED/);
      assert.equal(batch.this_run.discovered, i === 0 ? 11 : 0, 'rerun deduplicates');
      assert.equal(batch.enabled_boards, 0); assert.equal(batch.publishable_boards, 0); assert.equal(batch.listings_stored, 0);
    }

    // Sequential here (one connection): the judge must call the race INCONCLUSIVE, never PASS.
    for (const f of ['05a_concurrency_prepare', '05b_scenario1_tab_A_worker', '05c_scenario1_tab_B_pause', '05a_concurrency_prepare',
      '05d_scenario2_tab_B_pause_hold', '05e_scenario2_tab_A_worker']) await db.exec(await sql(`test-project/${f}.sql`, { noSleep: true }));
    const judge = await run(await sql('test-project/05f_concurrency_results.sql'));
    assert.match(judge.report, /INCONCLUSIVE/);
    assert.doesNotMatch(judge.report, /PASS {2}C[12] the (pause waited|waiting worker)/);
    assert.match(judge.report, /PASS {2}C2 nothing from the refused worker was written/);

    const final = await run(await sql('test-project/06_final_state.sql'));
    assert.doesNotMatch(final.report, /FAIL {2}(?!C[12] scenario [12] INCONCLUSIVE)/, final.report);
    assert.match(final.report, /PASS {2}F2 automatic publishing is still paused/);
    assert.match((await run(await sql('test-project/03_verify_0006.sql'))).summary, / 0 failed$/, 'suite is repeatable');

    assert.match((await run(await sql('test-project/99_teardown_test_project.sql'))).result, /RESET DONE/);
    assert.match((await run(await sql('test-project/00_preflight.sql'))).verdict, /^EMPTY/);
  } finally { await db.close(); }
});

test('teardown refuses a project with real-looking accounts, and every step refuses without the test marker', async () => {
  const { db, run, refused } = await supabaseLike();
  try {
    await run(await sql('test-project/01_foundation.sql'));
    await db.exec("insert into auth.users (id, email) values ('99999999-0000-4000-8000-000000000099', 'student@university.edu')");
    assert.ok(await refused(await sql('test-project/99_teardown_test_project.sql')));
    assert.equal((await run('select count(*)::int n from public.profiles')).n, 3, 'nothing removed');
    await db.exec('drop schema applyra_test cascade');
    for (const f of ['02_seed_before_0006', '03_verify_0006', '04_disabled_board_batch', '05a_concurrency_prepare', '06_final_state', '07_full_descriptions', '99_teardown_test_project']) {
      assert.ok(await refused(await sql(`test-project/${f}.sql`)), `${f} refuses outside the test project`);
    }
  } finally { await db.close(); }
});
