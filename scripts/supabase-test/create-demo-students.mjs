// Creates (or resets the password of) synthetic DEMO students in the Aplyvio TEST project ONLY.
//
//   node scripts/supabase-test/create-demo-students.mjs
//
// Each account is a fictional person with a reserved .invalid e-mail and a pre-confirmed address, because TEST
// requires e-mail confirmation and we must not send confirmation mail to made-up addresses. Accounts start with
// NO profile, so signing in sends them through onboarding exactly like a brand-new student.
// Passwords are random and written only to the Git-ignored .env.supabase-test-demo.local (never printed).
// No other account is created, changed or removed. Connects only through connectTest() (TEST marker, MAIN refused).
import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { connectTest, readEnvFile, refOf, TEST_REF } from './test-db.mjs';

const FILE = '.env.supabase-test-demo.local';
export const DEMO_STUDENTS = [
  { key: 'A', id: 'd0000000-0000-4000-8000-0000000000a1', email: 'demo.student.a@aplyvio-test.invalid' },
  { key: 'B', id: 'd0000000-0000-4000-8000-0000000000b1', email: 'demo.student.b@aplyvio-test.invalid' },
];
const root = new URL('../../', import.meta.url);
try { execFileSync('git', ['check-ignore', '-q', FILE], { cwd: root }); } catch { console.error(`STOPPED: ${FILE} is not Git-ignored.`); process.exit(1); }
const pub = await readEnvFile('.env.frontend-test.local');
if (refOf(pub?.NEXT_PUBLIC_SUPABASE_URL) !== TEST_REF) { console.error('STOPPED: the TEST website settings do not point at TEST.'); process.exit(1); }

const db = await connectTest();
const lines = [`# Synthetic DEMO students for the Aplyvio TEST project ${TEST_REF} only. Fictional people; not real accounts.`];
try {
  const others = (await db.one('select count(*)::int n from auth.users where id <> all($1::uuid[])', [DEMO_STUDENTS.map(s => s.id)])).n;
  for (const s of DEMO_STUDENTS) {
    const password = randomBytes(24).toString('base64url');
    const existing = await db.one('select email from auth.users where id = $1', [s.id]);
    if (existing && existing.email !== s.email) throw new Error(`reserved id for ${s.key} belongs to another account; nothing changed`);
    await db.client.query('begin');
    try {
      if (!existing) {
        await db.q(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
          values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, extensions.crypt($3, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}', '{"synthetic":true,"purpose":"Aplyvio demo student (fictional)"}', now(), now(), '', '', '', '')`, [s.id, s.email, password]);
        await db.q(`insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
          values (gen_random_uuid(), $1, $2, jsonb_build_object('sub', $1::text, 'email', $3::text, 'email_verified', true, 'phone_verified', false), 'email', now(), now())`, [s.id, s.id, s.email]);
      } else {
        await db.q("update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1 and email = $3", [s.id, password, s.email]);
      }
      await db.client.query('commit');
    } catch (e) { await db.client.query('rollback'); throw e; }
    const anon = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, pub.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email: s.email, password });
    if (error || data.user?.id !== s.id) throw new Error(`demo student ${s.key} could not sign in`);
    await anon.auth.signOut({ scope: 'local' });
    console.log(`OK    demo student ${s.key} ${existing ? 'password reset' : 'created'} and signs in (${s.email})`);
    lines.push(`DEMO_STUDENT_${s.key}_EMAIL=${s.email}`, `DEMO_STUDENT_${s.key}_PASSWORD=${password}`);
  }
  const after = (await db.one('select count(*)::int n from auth.users where id <> all($1::uuid[])', [DEMO_STUDENTS.map(s => s.id)])).n;
  console.log(`${after === others ? 'OK  ' : 'FAIL'}  no other account was added, removed or changed (${after} other accounts)`);
  await writeFile(new URL(FILE, root), lines.join('\n') + '\n', { mode: 0o600 });
} finally { await db.end(); }
