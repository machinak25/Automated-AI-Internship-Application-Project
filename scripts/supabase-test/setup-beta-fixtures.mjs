// Prepares the Applyra TEST project for the private Auto-Apply beta. TEST ONLY, idempotent.
//
//   node scripts/supabase-test/setup-beta-fixtures.mjs
//
// 1. One dedicated synthetic student (reserved .invalid e-mail; never a real person) that can sign in.
//    Its random password is written to the Git-ignored .env.supabase-test-synthetic.local, never printed.
// 2. Its profile, questionnaire, application preferences, experience and a synthetic résumé, written
//    AS THE STUDENT through the same Supabase calls the website uses (row-level security applies).
// 3. Beta approval for that one account only (owner statement A in auto_apply_allowlist_manage.sql).
// 4. One clearly labelled TEST-ONLY listing that links to a real public Lever posting (metadata only).
// Other accounts, the three foundation synthetic accounts and all existing listings are not modified.
// No employer form is opened, nothing is submitted, no paid service is called.
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { connectTest, readEnvFile, refOf, TEST_REF } from './test-db.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as fixture, resumeStudentOf } from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../browser-use-test/autofill/synthetic-resume.mjs';
import { targetFromListing } from '../auto-apply/security.mjs';
import { questionKey } from '../../src/lib/answer-matching.ts';

const root = new URL('../../', import.meta.url);
const STUDENT_ID = 'd0000000-0000-4000-8000-00000000000d';
const STUDENT_EMAIL = 'synthetic.autoapply@applyra-test.invalid';
const CREDENTIALS_FILE = '.env.supabase-test-synthetic.local';
const LEVER = { board: 'palantir', company: 'Palantir Technologies', preferred: '774cf5c9-bf6a-4d77-bf60-d50ef1beb1a0' };
const say = (ok, label, detail = '') => console.log(`${ok ? 'OK  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
const must = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.code ?? ''} ${String(result.error.message).slice(0, 160)}`); return result.data; };

const publicEnv = await readEnvFile('.env.supabase-test.local');
if (refOf(publicEnv?.TEST_SUPABASE_URL) !== TEST_REF) throw new Error('.env.supabase-test.local does not point to the Applyra TEST project');
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const anon = createClient(publicEnv.TEST_SUPABASE_URL, publicEnv.TEST_SUPABASE_ANON_KEY, opts);
const db = await connectTest();

try {
  // ---------- 1. The synthetic account ----------
  const others = await db.one('select count(*)::int n from auth.users where id <> $1', [STUDENT_ID]);
  let saved = await readEnvFile(CREDENTIALS_FILE);
  const existing = await db.one('select email, email_confirmed_at is not null verified from auth.users where id = $1', [STUDENT_ID]);
  if (existing && existing.email !== STUDENT_EMAIL) throw new Error('the reserved synthetic id belongs to a different account; nothing was changed');
  const trySignIn = async password => (await anon.auth.signInWithPassword({ email: STUDENT_EMAIL, password })).data?.session ?? null;
  let session = existing && saved?.TEST_SYNTHETIC_STUDENT_PASSWORD ? await trySignIn(saved.TEST_SYNTHETIC_STUDENT_PASSWORD) : null;
  if (!session) {
    const password = randomBytes(24).toString('base64url');
    await db.client.query('begin');
    try {
      if (!existing) {
        // Same shape as the repo's foundation synthetic accounts, plus a password and an e-mail identity so it can sign in.
        await db.q(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
          values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, extensions.crypt($3, extensions.gen_salt('bf', 10)), now(),
            '{"provider":"email","providers":["email"]}', '{"synthetic":true,"purpose":"private auto-apply beta test student"}', now(), now(), '', '', '', '')`, [STUDENT_ID, STUDENT_EMAIL, password]);
        await db.q(`insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at)
          values (gen_random_uuid(), $1, $2, jsonb_build_object('sub', $1::text, 'email', $3::text, 'email_verified', true, 'phone_verified', false), 'email', now(), now())`, [STUDENT_ID, STUDENT_ID, STUDENT_EMAIL]);
      } else {
        await db.q("update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1 and email = $3", [STUDENT_ID, password, STUDENT_EMAIL]);
      }
      await db.client.query('commit');
    } catch (e) { await db.client.query('rollback'); throw e; }
    await writeFile(new URL(CREDENTIALS_FILE, root), `# Synthetic TEST student for the private Auto-Apply beta. TEST project ${TEST_REF} only. Not a real person.\n`
      + `TEST_SYNTHETIC_STUDENT_EMAIL=${STUDENT_EMAIL}\nTEST_SYNTHETIC_STUDENT_PASSWORD=${password}\n`, { mode: 0o600 });
    session = await trySignIn(password);
    say(Boolean(session), existing ? 'synthetic account password reset (it could not sign in)' : 'synthetic account created', STUDENT_EMAIL);
  } else say(true, 'synthetic account already exists and signs in', STUDENT_EMAIL);
  if (!session) throw new Error('the synthetic student could not sign in through the public API');
  const after = await db.one('select count(*)::int n from auth.users where id <> $1', [STUDENT_ID]);
  say(after.n === others.n, 'no other account was added, removed or changed', `${after.n} other accounts`);
  const me = must(await anon.auth.getUser(session.access_token), 'verify session').user;
  say(me.id === STUDENT_ID && Boolean(me.email_confirmed_at) && me.user_metadata?.synthetic === true, 'signed in through the public API: verified e-mail, marked synthetic');

  // ---------- 2. Profile, questionnaire, preferences, experience, résumé (as the student) ----------
  const student = createClient(publicEnv.TEST_SUPABASE_URL, publicEnv.TEST_SUPABASE_ANON_KEY, { ...opts, global: { headers: { Authorization: `Bearer ${session.access_token}` } } });
  const now = new Date().toISOString();
  must(await student.from('profiles').upsert({ user_id: STUDENT_ID, ...fixture.profile, opportunity_types: ['internship'], onboarding_step: 0,
    onboarding_completed_at: now, updated_at: now }, { onConflict: 'user_id' }), 'save profile');
  must(await student.from('questionnaire_responses').upsert({ user_id: STUDENT_ID, ...fixture.questionnaire, completed_at: now, updated_at: now }, { onConflict: 'user_id' }), 'save questionnaire');
  must(await student.from('application_preferences').upsert({ user_id: STUDENT_ID, ...fixture.preferences, updated_at: now }, { onConflict: 'user_id' }), 'save application preferences');
  must(await student.from('voluntary_disclosures').upsert({ user_id: STUDENT_ID, gender: fixture.disclosures.gender, ethnicity: fixture.disclosures.ethnicity,
    veteran_status: fixture.disclosures.veteran_status, updated_at: now }, { onConflict: 'user_id' }), 'save voluntary disclosures');
  const entries = must(await student.from('profile_entries').select('id').eq('user_id', STUDENT_ID), 'read entries');
  if (!entries.length) must(await student.from('profile_entries').insert(fixture.entries.map(e => ({ user_id: STUDENT_ID, entry_type: e.entry_type, title: e.title,
    organization: e.organization, start_month: e.start_month ?? null, start_year: e.start_year ?? null, end_month: e.end_month ?? null, end_year: e.end_year ?? null,
    is_current: e.is_current, description: e.description ?? null }))), 'save experience');
  const library = must(await student.from('answer_library').select('id').eq('user_id', STUDENT_ID), 'read saved answers');
  if (!library.length) {
    const a = fixture.answerLibrary[0];
    must(await student.from('answer_library').insert({ user_id: STUDENT_ID, question_text: a.question_text, question_key: questionKey(a.question_text),
      answer_text: a.answer_text, answer_kind: 'text', scope: 'any_employer', provenance: 'student_written' }), 'save answer');
  }
  const pdf = syntheticResumePdf(resumeStudentOf(fixture));
  let resumes = must(await student.from('resumes').select('id, storage_path, file_name, mime_type, file_size, is_default').eq('user_id', STUDENT_ID), 'read résumés');
  if (!resumes.length) {
    const path = `${STUDENT_ID}/${randomUUID()}.pdf`;
    must(await student.storage.from('resumes').upload(path, pdf, { contentType: 'application/pdf', upsert: false, cacheControl: '3600' }), 'upload résumé to private storage');
    must(await student.from('resumes').insert({ user_id: STUDENT_ID, file_name: 'Jordan-Rivera-Synthetic-Resume.pdf', storage_path: path, file_size: pdf.length,
      mime_type: 'application/pdf', is_default: true }), 'save résumé record');
    resumes = must(await student.from('resumes').select('id, storage_path, file_name, mime_type, file_size, is_default').eq('user_id', STUDENT_ID), 'read résumés');
  }
  const stored = must(await student.storage.from('resumes').download(resumes[0].storage_path), 'download own résumé');
  const storedSha = createHash('sha256').update(Buffer.from(await stored.arrayBuffer())).digest('hex');
  const profile = must(await student.from('profiles').select('full_name, school, contact_email, onboarding_completed_at').eq('user_id', STUDENT_ID).single(), 'read profile');
  say(profile.full_name === fixture.profile.full_name && Boolean(profile.onboarding_completed_at), 'profile completed with fictional data', `${profile.full_name}, ${profile.school}`);
  say(resumes.length === 1 && resumes[0].is_default && resumes[0].storage_path.startsWith(`${STUDENT_ID}/`), 'synthetic résumé saved in the student\'s own private folder', `${resumes[0].file_name}, ${resumes[0].file_size} bytes`);
  say(resumes[0].file_size !== pdf.length || storedSha === createHash('sha256').update(pdf).digest('hex'), 'stored résumé bytes match what was uploaded');
  const counts = await db.one(`select (select count(*) from public.profile_entries where user_id = $1)::int entries, (select count(*) from public.application_preferences where user_id = $1)::int preferences,
    (select count(*) from public.questionnaire_responses where user_id = $1)::int questionnaire, (select count(*) from public.answer_library where user_id = $1)::int answers`, [STUDENT_ID]);
  say(counts.entries >= 3 && counts.preferences === 1 && counts.questionnaire === 1, 'questionnaire, application preferences and experience saved', JSON.stringify(counts));

  // ---------- 3. Approve this one account (owner statement A) ----------
  const manage = await readFile(new URL('supabase/review/auto_apply_allowlist_manage.sql', root), 'utf8');
  const statementA = manage.slice(manage.indexOf('-- A.'), manage.indexOf('-- B.')).replace(/^--.*$/gm, '');
  if ((statementA.match(/REPLACE_WITH_TESTER_EMAIL/g) || []).length !== 1) throw new Error('allowlist template changed; not approving anyone');
  const approved = await db.q(statementA.replace("'REPLACE_WITH_TESTER_EMAIL'", '$1'), [STUDENT_EMAIL]);
  say(approved.length === 1 && approved[0].user_id === STUDENT_ID, 'synthetic student approved for the beta (30 days)', `expires ${new Date(approved[0].expires_at).toISOString().slice(0, 10)}`);
  const list = await db.q('select user_id from public.auto_apply_beta_allowlist');
  say(list.length === 1 && list[0].user_id === STUDENT_ID, 'the allowlist contains only that account', `${list.length} entry`);

  // ---------- 4. One TEST-only listing that links to a real public Lever posting ----------
  // Public postings API (the same read the importer makes); the application form itself is not opened.
  const lever = async path => { const r = await fetch(`https://api.lever.co/v0/postings/${LEVER.board}${path}`, { signal: AbortSignal.timeout(20000) }); return r.ok ? r.json() : null; };
  let posting = await lever(`/${LEVER.preferred}?mode=json`);
  if (!posting?.id) posting = ((await lever('?mode=json')) ?? []).find(p => /intern/i.test(`${p.text} ${p.categories?.commitment ?? ''}`)) ?? null;
  if (!posting?.id) throw new Error('no open Lever internship posting was found for the fixture; nothing was inserted');
  const row = { provider: 'lever', board_id: LEVER.board, external_id: posting.id, company: LEVER.company,
    title: `TEST FIXTURE (not an Applyra listing): ${String(posting.text).slice(0, 120)}`, location: posting.categories?.location ?? null,
    work_mode: null, category: 'other', opportunity_type: 'internship',
    description: 'TEST-ONLY fixture for the private Auto-Apply beta in the Applyra TEST project. Not imported by the pipeline, not a real Applyra listing, '
      + 'and no employer permission or endorsement is implied. It only links to the employer\'s public posting.',
    source_url: posting.hostedUrl, application_url: posting.applyUrl, last_verified_at: now, is_active: true, is_approved: true, managed_by_pipeline: false };
  targetFromListing({ ...row, id: 'check' }); // throws unless the URL passes the beta's own validation
  const fixtureRow = await db.one(`insert into public.internships (provider, board_id, external_id, company, title, location, work_mode, category, opportunity_type, description,
      source_url, application_url, last_verified_at, is_active, is_approved, managed_by_pipeline)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    on conflict (provider, external_id) do update set title = excluded.title, description = excluded.description, application_url = excluded.application_url,
      source_url = excluded.source_url, last_verified_at = excluded.last_verified_at, is_active = true, is_approved = true
    where internships.managed_by_pipeline = false and internships.title like 'TEST FIXTURE%'
    returning id`, Object.values(row));
  if (!fixtureRow) throw new Error('a non-fixture listing already uses that posting id; nothing was changed');
  const visible = must(await student.from('internships').select('*').eq('id', fixtureRow.id).eq('is_active', true).eq('is_approved', true).maybeSingle(), 'read fixture as the student');
  const target = targetFromListing(visible);
  say(Boolean(visible) && target.provider === 'lever', 'TEST-only listing ready and accepted by the beta\'s URL validation', `id ${fixtureRow.id}; ${new URL(target.url).host}`);
  const existingListings = await db.one("select count(*) filter (where title not like 'TEST FIXTURE%')::int untouched, count(*) filter (where title like 'TEST FIXTURE%')::int fixtures from public.internships");
  say(existingListings.fixtures === 1, 'exactly one fixture listing; existing listings untouched', JSON.stringify(existingListings));
  await anon.auth.signOut().catch(() => {});
  console.log(`\nSynthetic student id: ${STUDENT_ID}\nFixture listing id:   ${fixtureRow.id}`);
} finally { await db.end(); }
