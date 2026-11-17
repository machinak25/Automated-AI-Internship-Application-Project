// The exact MAIN launch sequence on an isolated PostgreSQL (PGlite): a database already at 0001–0006 with existing
// accounts, profiles, questionnaire answers, résumés, bookmarks and listings, then 0007 → 0008 → 0011.
// Proves: every step installs, existing rows are byte-for-byte unchanged, re-running is harmless, and the 0011
// rollback restores 0007's function. No network, no environment files, no Supabase project.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const U = '11111111-1111-4111-8111-111111111111', V = '22222222-2222-4222-8222-222222222222';
const sql = name => readFile(new URL(`../../supabase/${name}.sql`, import.meta.url), 'utf8');

test('MAIN launch order 0007 → 0008 → 0011 preserves existing data, is re-runnable and rolls back', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to anon,authenticated,service_role;
      create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user_id',true),'')::uuid$$;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text); alter table storage.objects enable row level security;
      create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
      grant usage on schema public,storage to anon,authenticated,service_role;
      alter default privileges in schema public grant all on tables to authenticated,service_role;
      grant select,insert,update,delete on storage.objects to authenticated;
      create table public.profiles(user_id uuid primary key references auth.users(id),full_name text,school text,major text,graduation_year integer,updated_at timestamptz default now());
      alter table public.profiles enable row level security;
      create policy own_profiles on public.profiles to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
      insert into auth.users values('${U}','student.one@example.edu'),('${V}','student.two@example.edu');
      insert into public.profiles(user_id,full_name,major,graduation_year) values('${U}','Existing Student','Economics',2027),('${V}','Other Student','History',2028);`);
    for (const m of ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0003_internship_discovery', '0004_importer_safety',
      '0005_automated_internship_pipeline', '0006_pipeline_operations']) await db.exec(await sql(`migrations/${m}`));
    await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,description,source_url,application_url,last_verified_at,is_approved)
        select 'greenhouse','exampleco','job_'||n,'Example Co','Synthetic Intern '||n,'engineering','internship','',
          'https://example.org/jobs/'||n,'https://example.org/apply/'||n,now(),true from generate_series(1,25)n;
      insert into public.saved_internships(user_id,internship_id) select '${U}',id from public.internships order by external_id limit 3;
      insert into public.questionnaire_responses(user_id,authorized_to_work_us,requires_sponsorship,programming_languages) values('${U}',true,false,'Python');
      insert into public.resumes(user_id,storage_path,file_name,file_size,mime_type,is_default) values('${U}','${U}/existing.pdf','existing.pdf',100,'application/pdf',true);
      insert into storage.objects(bucket_id,name) values('resumes','${U}/existing.pdf');`);
    // Every existing user-data and listing table, captured as full rows.
    const tables = ['auth.users', 'public.profiles', 'public.questionnaire_responses', 'public.resumes', 'public.saved_internships', 'public.internships', 'storage.objects'];
    const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async t => [t,
      (await db.query(`select to_jsonb(x) - 'contact_email' as r from ${t} x order by 1::text`)).rows.map(r => JSON.stringify(r.r)).sort()])));
    const before = await snapshot();
    const exists = async name => (await db.query('select to_regclass($1) is not null as ok', [name])).rows[0].ok;
    const fnIs0011 = async () => (await db.query(`select position('previouslyApplied' in pg_get_functiondef('public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure))>0 as ok`)).rows[0].ok;

    await db.exec(await sql('migrations/0007_resume_prefill'));
    assert.ok(await exists('public.resume_parse_jobs') && await exists('public.resume_answer_sources') && await exists('public.resume_entry_links'));
    await db.exec(await sql('migrations/0008_application_preferences'));
    for (const t of ['application_preferences', 'answer_library', 'work_authorizations', 'export_control_eligibility', 'application_autofill_sessions']) assert.ok(await exists(`public.${t}`), t);
    await db.exec(await sql('migrations/0011_resume_prefill_review_again'));
    assert.equal(await fnIs0011(), true);
    assert.deepEqual(await snapshot(), before, 'existing accounts, profiles, answers, résumés, bookmarks and listings unchanged');
    assert.equal((await db.query('select count(*)::int n from public.profiles where contact_email is not null')).rows[0].n, 0, 'new column starts empty');

    // New tables are private: nothing readable or writable anonymously.
    for (const t of ['resume_parse_jobs', 'resume_answer_sources', 'application_preferences', 'answer_library']) {
      assert.equal((await db.query(`select has_table_privilege('anon','public.${t}','SELECT') a`)).rows[0].a, false, t);
      assert.equal((await db.query(`select relrowsecurity r from pg_class where oid='public.${t}'::regclass`)).rows[0].r, true, `${t} RLS`);
    }

    // 0007 must be run once: a second run is refused ("already exists") and, being one transaction, changes nothing.
    await assert.rejects(db.exec(await sql('migrations/0007_resume_prefill')), /already exists/);
    await db.exec('rollback');
    assert.deepEqual(await snapshot(), before);
    // Re-running 0008 and 0011 (e.g. after a dropped connection) is harmless.
    await db.exec(await sql('migrations/0008_application_preferences'));
    await db.exec(await sql('migrations/0011_resume_prefill_review_again'));
    assert.deepEqual(await snapshot(), before);

    // Rollback of 0011 restores 0007's function; reinstalling 0011 works.
    await db.exec(await sql('review/rollback_0011_restore_0007_apply_function'));
    assert.equal(await fnIs0011(), false);
    await db.exec(await sql('migrations/0011_resume_prefill_review_again'));
    assert.equal(await fnIs0011(), true);
    assert.deepEqual(await snapshot(), before);
  } finally { await db.close(); }
});
