// Synthetic, in-memory PostgreSQL only. No credentials or network.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export const STUDENT = '11111111-1111-4111-8111-111111111111';
export async function batchDatabase() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;
    create table public.profiles(user_id uuid primary key references auth.users(id), full_name text);
    alter table public.profiles enable row level security;
    insert into auth.users values ('${STUDENT}','synthetic@example.edu');
    insert into public.profiles values ('${STUDENT}','Existing Synthetic Student');`);
  for (const migration of ['0003_internship_discovery', '0004_importer_safety', '0005_automated_internship_pipeline', '0006_pipeline_operations']) {
    await db.exec(await readFile(new URL(`../../../../supabase/migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,
    description,source_url,application_url,last_verified_at,is_approved)
    select 'greenhouse','stripe','stripe_fixture_'||n,'Stripe','Engineering Intern','engineering','internship',
      'Legacy description stays unchanged','https://stripe.com/jobs/'||n,'https://stripe.com/jobs/'||n,now(),true
      from generate_series(1,21) n;
    insert into public.saved_internships(user_id,internship_id)
      select '${STUDENT}',id from public.internships where external_id='stripe_fixture_1';`);
  const call = async (_client, action, payload = {}) => (await db.query(
    'select public.internship_pipeline_v2($1,$2::jsonb) result', [action, JSON.stringify(payload)])).rows[0].result;
  const publicRows = async role => {
    await db.exec(`set role ${role}`);
    try { return (await db.query('select id,company,title,description,application_url from public.internships order by id')).rows; }
    finally { await db.exec('reset role'); }
  };
  return { db, call, publicRows };
}
