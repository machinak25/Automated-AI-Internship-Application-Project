// Isolated LOCAL Applyra database for integration tests: PGlite (in-memory PostgreSQL) with
// Supabase-like roles, auth.uid(), storage stand-ins and the REAL migrations 0001, 0002, 0007, 0008.
// This is NOT Supabase TEST or production; nothing leaves this process.
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = name => readFile(new URL(`../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
export const MIGRATIONS = ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0007_resume_prefill', '0008_application_preferences'];

export async function createLocalApplyraDb({ migrations = MIGRATIONS } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role sim_postgres login createrole; grant anon, authenticated, service_role to sim_postgres;
    grant create on database postgres to sim_postgres; grant create, usage on schema public to sim_postgres;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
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
    -- As in Supabase: signed-in users may touch storage.objects, limited by the bucket policies (0001).
    grant select, insert, update, delete on storage.objects to authenticated;
    alter default privileges for role sim_postgres in schema public grant all on tables to anon, authenticated, service_role;
    set session authorization sim_postgres;
    -- The original profiles table (before 0001), as in supabase/test-project/01_foundation.sql.
    create table public.profiles (user_id uuid primary key references auth.users (id) on delete cascade,
      full_name text, school text, major text, graduation_year integer, updated_at timestamptz default now());
    alter table public.profiles enable row level security;
    create policy "Users can view own profile" on public.profiles for select to authenticated using (auth.uid() = user_id);
    create policy "Users can insert own profile" on public.profiles for insert to authenticated with check (auth.uid() = user_id);
    create policy "Users can update own profile" on public.profiles for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);`);
  for (const m of migrations) await db.exec(await migration(m));

  /** Run fn as a signed-in student (RLS applies), or as the backend service role. */
  async function as(role, userId, fn) {
    await db.exec(`set role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? '']);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
  }
  return {
    db,
    asStudent: (userId, fn) => as('authenticated', userId, fn),
    asService: fn => as('service_role', null, fn),
    async createUser(id, email) { await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]); },
  };
}
