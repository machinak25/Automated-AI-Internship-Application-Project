// Migration 0008 (application preferences + answer library) in a LOCAL Supabase-like PGlite database:
// row-level security isolates students, anon has no access, constraints hold, it can be re-run,
// and existing tables are untouched. Not Supabase itself; no network or credentials.
//   node --test scripts/tests/application-preferences-database.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sql = name => readFile(new URL(`../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const TABLES = ['application_preferences', 'work_authorizations', 'export_control_eligibility', 'answer_library', 'application_autofill_sessions'];

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role sim_postgres login createrole; grant anon, authenticated, service_role to sim_postgres;
    grant create on database postgres to sim_postgres; grant create, usage on schema public to sim_postgres;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role, sim_postgres; grant all on auth.users to sim_postgres;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.buckets owner to sim_postgres; alter table storage.objects owner to sim_postgres;
    grant usage on schema storage to anon, authenticated, service_role, sim_postgres;
    alter default privileges for role sim_postgres in schema public grant all on tables to anon, authenticated, service_role;
    insert into auth.users (id, email) values ('${A}', 'a@applyra-test.invalid'), ('${B}', 'b@applyra-test.invalid');
    set session authorization sim_postgres;
    -- The original profiles table, as it existed before migration 0001 (see supabase/test-project/01_foundation.sql).
    create table public.profiles (user_id uuid primary key references auth.users (id) on delete cascade,
      full_name text, school text, major text, graduation_year integer, updated_at timestamptz default now());
    alter table public.profiles enable row level security;`);
  return db;
}

/** Runs statements as a signed-in student (or anon when user is null), inside a rolled-back transaction. */
async function as(db, user, statements) {
  await db.exec(`begin; set local role ${user ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${user ?? ''}', true);`);
  try { return await statements(); } finally { await db.exec('rollback'); }
}
const fails = async (db, text, pattern) => {
  await db.exec('savepoint s');
  try { await db.exec(text); assert.fail(`expected failure: ${text}`); } catch (error) {
    if (error.code === 'ERR_ASSERTION') throw error;
    assert.match(error.message, pattern);
  } finally { await db.exec('rollback to savepoint s'); }
};
const columns = async (db, table) => (await db.query(`select column_name, data_type, column_default, is_nullable from information_schema.columns
  where table_schema='public' and table_name=$1 order by column_name`, [table])).rows;

test('0008: own-rows-only access, no anon access, constraints, re-runnable, existing tables untouched', async () => {
  const db = await database();
  try {
    for (const m of ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0007_resume_prefill']) await db.exec(await sql(m));
    const before = { q: await columns(db, 'questionnaire_responses'), p: await columns(db, 'profiles'), e: await columns(db, 'profile_entries'),
      policies: (await db.query("select tablename, policyname from pg_policies where schemaname='public' order by 1, 2")).rows };
    await db.exec(await sql('0008_application_preferences'));
    await db.exec(await sql('0008_application_preferences'));
    assert.deepEqual(await columns(db, 'questionnaire_responses'), before.q, 'questionnaire unchanged');
    assert.deepEqual(await columns(db, 'profiles'), before.p, 'profiles unchanged');
    assert.deepEqual(await columns(db, 'profile_entries'), before.e, 'profile entries unchanged');
    const after = (await db.query("select tablename, policyname from pg_policies where schemaname='public' order by 1, 2")).rows;
    assert.deepEqual(after.filter(p => !TABLES.includes(p.tablename)), before.policies, 'no existing policy changed');
    for (const t of TABLES) {
      assert.equal(after.filter(p => p.tablename === t).length, 4, `${t}: 4 own-row policies`);
      assert.equal((await db.query(`select relrowsecurity from pg_class where relname=$1`, [t])).rows[0].relrowsecurity, true, `${t}: RLS on`);
    }

    // Student A writes one row everywhere.
    const writeA = async () => db.exec(`
      insert into public.application_preferences (user_id, target_terms, latest_end_date, employment_types, onsite_five_days, onsite_confirmed_locations,
        expected_pay_amount, expected_pay_currency, expected_pay_period, pay_negotiable, name_pronunciation)
        values ('${A}', '{summer_2027}', '2027-08-20', '{full_time}', true, '{"Boston, MA"}', 25, 'USD', 'hour', true, 'JOR-dun');
      insert into public.work_authorizations (user_id, country_code, authorized, requires_sponsorship, confirmed_at) values ('${A}', 'FR', false, true, now());
      insert into public.export_control_eligibility (user_id, us_person_status) values ('${A}', 'us_citizen');
      insert into public.answer_library (user_id, question_text, question_key, answer_text, provenance) values ('${A}', 'Why us?', 'why company', 'Because.', 'student_written');
      insert into public.application_autofill_sessions (user_id, application_url, employer_name, discovery_source) values ('${A}', 'https://jobs.example.com/1', 'Example', 'applyra');`);
    await db.exec('begin'); await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${A}', true);`);
    await writeA();
    for (const t of TABLES) assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n, 1, `A sees own ${t}`);

    // Constraints (as A).
    await fails(db, `update public.application_preferences set expected_pay_currency = null`, /check/i);
    await fails(db, `update public.application_preferences set target_terms = '{summer_27}'`, /check/i);
    await fails(db, `update public.application_preferences set employment_types = '{contract}'`, /check/i);
    await fails(db, `insert into public.work_authorizations (user_id, country_code) values ('${A}', 'France')`, /check/i);
    await fails(db, `insert into public.work_authorizations (user_id, country_code) values ('${A}', 'FR')`, /unique|duplicate/i);
    await fails(db, `update public.export_control_eligibility set us_person_status = 'probably_citizen'`, /check/i);
    await fails(db, `update public.answer_library set scope_value = 'Acme'`, /check/i);
    await fails(db, `update public.application_autofill_sessions set status = 'permitted'`, /check/i);
    await fails(db, `update public.application_autofill_sessions set autofill_permission_at = now()`, /check/i);
    await db.exec(`update public.application_autofill_sessions set autofill_permission_at = now(), permission_text_version = 'autofill-transmit-v1', status = 'permitted'`);
    await fails(db, `insert into public.application_autofill_sessions (user_id, application_url, employer_name) values ('${A}', 'http://insecure.example.com', 'X')`, /check/i);
    await db.exec('commit');

    // Student B sees nothing of A's, and can't change or impersonate A.
    await as(db, B, async () => {
      for (const t of TABLES) {
        assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n, 0, `B can't see A's ${t}`);
        assert.equal((await db.query(`update public.${t} set updated_at = now() where user_id = '${A}' returning 1`)).rows.length, 0, `B can't update A's ${t}`);
        assert.equal((await db.query(`delete from public.${t} where user_id = '${A}' returning 1`)).rows.length, 0, `B can't delete A's ${t}`);
      }
      await fails(db, `insert into public.answer_library (user_id, question_text, question_key, answer_text, provenance) values ('${A}', 'q', 'q', 'a', 'student_written')`, /row-level security/i);
    });
    // Signed-out visitors have no access at all.
    await as(db, null, async () => {
      for (const t of TABLES) await fails(db, `select * from public.${t}`, /permission denied/i);
    });
    // Deleting the account removes the student's rows.
    await db.exec(`reset role; delete from auth.users where id = '${A}'`);
    for (const t of TABLES) assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n, 0, `${t} cascades`);
  } finally { await db.close(); }
});

test('0008 over an earlier draft (sessions table without résumé columns) ends with the same columns and checks', async () => {
  const db = await database();
  try {
    for (const m of ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0007_resume_prefill']) await db.exec(await sql(m));
    // The earlier draft's table, before the résumé-authorization fields existed.
    await db.exec(`create table public.application_autofill_sessions (id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users (id) on delete cascade, application_url text not null, employer_name text not null,
      job_title text, job_location text, internship_id uuid, discovery_source text, discovery_detail text, autofill_permission_at timestamptz,
      permission_text_version text, legal_confirmations jsonb not null default '{}', consent_decisions jsonb not null default '{}',
      share_disclosures boolean not null default false, status text not null default 'draft', created_at timestamptz not null default now(),
      updated_at timestamptz not null default now())`);
    await db.exec(await sql('0008_application_preferences'));
    const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'application_autofill_sessions'
      and column_name in ('selected_resume_id','selected_resume_path','authorized_origin','resume_share_authorized_at') order by 1`)).rows.map(r => r.column_name);
    assert.deepEqual(cols, ['authorized_origin', 'resume_share_authorized_at', 'selected_resume_id', 'selected_resume_path']);
    const checks = (await db.query(`select conname from pg_constraint where conname like 'application_autofill_sessions_resume_%' order by 1`)).rows.map(r => r.conname);
    assert.deepEqual(checks, ['application_autofill_sessions_resume_fields_check', 'application_autofill_sessions_resume_share_check']);
    await assert.rejects(db.query(`insert into public.application_autofill_sessions (user_id, application_url, employer_name, resume_share_authorized_at)
      values ('${A}', 'https://x.example/1', 'X', now())`), /check/i);
  } finally { await db.close(); }
});
