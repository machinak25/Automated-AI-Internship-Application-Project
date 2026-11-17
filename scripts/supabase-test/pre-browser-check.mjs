// Free pre-browser verification of the private Auto-Apply beta against the Applyra TEST project.
// No cloud browser, no AI call, no employer form, no submission. TEST only.
//
//   node scripts/supabase-test/pre-browser-check.mjs
//
// Part A (public key + the synthetic student's sign-in): authentication, profile loading, résumé
//   retrieval and ownership, cross-account isolation, the listing fixture, allowlist decisions.
// Part B (needs the TEST secret key in .env.auto-apply.local): starts the real backend locally and
//   checks health, access control, attempt creation, quotas, consent persistence and cleanup.
//   Without the key, Part B is reported as blocked and nothing is started.
import { createHash, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { connectTest, readEnvFile, refOf, TEST_REF, PRODUCTION_REF } from './test-db.mjs';
import { preparation } from '../auto-apply/applicant.mjs';
import { targetFromListing, BetaError } from '../auto-apply/security.mjs';
import { configuration, start } from '../auto-apply/server.mjs';
import { controlStore } from '../auto-apply/store.mjs';
import { downloadAuthorizedResume } from '../application/resume-store.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as fixture, resumeStudentOf } from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../browser-use-test/autofill/synthetic-resume.mjs';

const STUDENT_ID = 'd0000000-0000-4000-8000-00000000000d';
const results = [];
const check = (ok, label, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const blocked = [];
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

const pub = await readEnvFile('.env.supabase-test.local');
const synthetic = await readEnvFile('.env.supabase-test-synthetic.local');
if (refOf(pub?.TEST_SUPABASE_URL) !== TEST_REF) throw new Error('.env.supabase-test.local does not point at TEST');
if (!synthetic?.TEST_SYNTHETIC_STUDENT_PASSWORD) throw new Error('run setup-beta-fixtures.mjs first');
const anon = () => createClient(pub.TEST_SUPABASE_URL, pub.TEST_SUPABASE_ANON_KEY, opts);
const signIn = async (email, password) => {
  const { data } = await anon().auth.signInWithPassword({ email, password });
  if (!data?.session) return null;
  return { id: data.user.id, jwt: data.session.access_token, verified: Boolean(data.user.email_confirmed_at),
    client: createClient(pub.TEST_SUPABASE_URL, pub.TEST_SUPABASE_ANON_KEY, { ...opts, global: { headers: { Authorization: `Bearer ${data.session.access_token}` } } }) };
};
const db = await connectTest();
let server = null, service = null;

try {
  console.log('Part A — TEST authentication, profile, résumé, isolation, fixture, allowlist');
  const student = await signIn(synthetic.TEST_SYNTHETIC_STUDENT_EMAIL, synthetic.TEST_SYNTHETIC_STUDENT_PASSWORD);
  check(student?.id === STUDENT_ID && student.verified, 'synthetic student signs in to TEST with a verified e-mail');
  const other = pub.TEST_STUDENT_EMAIL ? await signIn(pub.TEST_STUDENT_EMAIL, pub.TEST_STUDENT_PASSWORD) : null;   // a second, unapproved TEST account (read-only use)
  check(Boolean(other) && other.id !== STUDENT_ID, 'a second TEST account is available for isolation checks (read-only)');

  // Profile loading through the backend's own loader, with the student's token (row-level security applies).
  const own = await preparation(student.client, student.id);
  check(own.data.profile.full_name === fixture.profile.full_name && own.data.profile.user_id === STUDENT_ID, 'backend profile loader returns the student\'s completed profile', own.data.profile.school);
  check(own.data.questionnaire.earliest_start_date === fixture.questionnaire.earliest_start_date && own.data.preferences.target_terms?.[0] === 'summer_2027'
    && own.data.entries.length >= 3 && own.data.answerLibrary.length >= 1, 'questionnaire, application preferences, experience and saved answer load');
  check(own.resumes.length === 1 && own.primaryResumeId === own.resumes[0].id && own.resumes[0].storage_path.startsWith(`${STUDENT_ID}/`), 'primary résumé is selected and belongs to the student');
  // Résumé retrieval exactly as the fill step does it (authorization bound to the file version).
  const resume = own.resumes[0];
  const sessionFor = r => ({ autofillPermissionAt: 'pre-browser-check', resumeShareAuthorizedAt: 'pre-browser-check', selectedResumeId: r.id, selectedResumePath: r.storage_path, authorizedOrigin: 'https://jobs.lever.co' });
  const file = await downloadAuthorizedResume(student.client, { userId: student.id, session: sessionFor(resume) });
  const expected = createHash('sha256').update(syntheticResumePdf(resumeStudentOf(fixture))).digest('hex');
  check(file.sha256 === expected && file.mimeType === 'application/pdf' && file.name === resume.file_name, 'résumé retrieved from private storage: original bytes, name and type', `${file.size} bytes`);
  await downloadAuthorizedResume(student.client, { userId: student.id, session: { ...sessionFor(resume), resumeShareAuthorizedAt: null } })
    .then(() => check(false, 'résumé is not released without authorization'), e => check(e.code === 'not_authorized', 'résumé is not released without authorization'));
  await downloadAuthorizedResume(student.client, { userId: student.id, session: { ...sessionFor(resume), selectedResumePath: `${STUDENT_ID}/replaced.pdf` } })
    .then(() => check(false, 'a replaced résumé voids the authorization'), e => check(e.code === 'resume_changed', 'a replaced résumé voids the authorization'));

  // Cross-account isolation, both directions, through the public API.
  const rows = async (client, table) => (await client.from(table).select('user_id').limit(50)).data ?? [];
  for (const table of ['profiles', 'questionnaire_responses', 'resumes', 'profile_entries', 'application_preferences', 'answer_library']) {
    const mine = await rows(student.client, table), theirs = other ? await rows(other.client, table) : [];
    check(mine.every(r => r.user_id === STUDENT_ID) && theirs.every(r => r.user_id !== STUDENT_ID), `${table}: each account sees only its own rows`);
  }
  if (other) {
    const stolen = await other.client.storage.from('resumes').download(resume.storage_path);
    check(Boolean(stolen.error) && !stolen.data, "another account cannot download the student's résumé file");
    const otherPath = (await db.one('select storage_path from public.resumes where user_id = $1 limit 1', [other.id]))?.storage_path;
    if (otherPath) { const r = await student.client.storage.from('resumes').download(otherPath); check(Boolean(r.error) && !r.data, "the student cannot download another account's résumé file"); }
    await downloadAuthorizedResume(other.client, { userId: other.id, session: sessionFor(resume) })
      .then(() => check(false, "another account cannot use the student's résumé record"), e => check(['resume_missing', 'not_owner'].includes(e.code), "another account cannot use the student's résumé record"));
  }
  const signedOut = await anon().from('profiles').select('user_id').limit(5);
  check((signedOut.data ?? []).length === 0, 'a signed-out visitor sees no profiles');
  for (const table of ['auto_apply_beta_sessions', 'auto_apply_beta_allowlist', 'auto_apply_beta_limits']) {
    const r = await student.client.from(table).select('*').limit(1);
    check(Boolean(r.error), `the approved student still cannot read ${table} directly`);
  }

  // Listing fixture, as the backend reads it (student token, visible listings only).
  const listings = (await student.client.from('internships').select('*').eq('is_active', true).eq('is_approved', true)).data ?? [];
  const fixtures = listings.filter(l => l.title.startsWith('TEST FIXTURE'));
  let target = null; try { target = targetFromListing(fixtures[0]); } catch { /* reported below */ }
  check(fixtures.length === 1 && target?.provider === 'lever' && new URL(target.url).hostname === 'jobs.lever.co' && fixtures[0].managed_by_pipeline === false,
    'one clearly labelled TEST fixture listing passes the beta\'s application-URL rules', fixtures[0]?.id ?? 'missing');
  const rejected = listings.filter(l => !l.title.startsWith('TEST FIXTURE')).every(l => { try { targetFromListing(l); return false; } catch (e) { return e instanceof BetaError; } });
  check(rejected, 'the example.com listings are rejected as unsupported');

  // Allowlist decisions (database function, as the backend role), in a transaction that is rolled back.
  await db.client.query('begin');
  try {
    const decide = async id => { await db.client.query('reset role'); await db.client.query('set local role service_role'); const r = (await db.one('select public.auto_apply_beta_access($1) r', [id])).r; await db.client.query('reset role'); return r; };
    const everyone = await db.q('select id from auth.users');
    const decisions = {}; for (const u of everyone) decisions[u.id] = await decide(u.id);
    check(decisions[STUDENT_ID] === 'allowed', 'the approved synthetic student is allowed');
    check(everyone.filter(u => u.id !== STUDENT_ID).every(u => decisions[u.id] === 'not_approved'), `every other TEST account is refused (${everyone.length - 1} accounts)`);
    await db.q('update public.auto_apply_beta_allowlist set revoked_at = now() where user_id = $1', [STUDENT_ID]);
    check(await decide(STUDENT_ID) === 'not_approved', 'revocation is enforced');
    await db.q("update public.auto_apply_beta_allowlist set revoked_at = null, approved_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where user_id = $1", [STUDENT_ID]);
    check(await decide(STUDENT_ID) === 'expired', 'expiration is enforced');
  } finally { await db.client.query('rollback'); }
  const still = await db.one('select count(*)::int n, bool_and(revoked_at is null and expires_at > now()) active from public.auto_apply_beta_allowlist');
  check(still.n === 1 && still.active, 'after the checks the allowlist is unchanged: one active entry');

  // ---------- Part B ----------
  console.log('\nPart B — the real backend, started locally against TEST');
  const env = { ...(await readEnvFile('.env.auto-apply-password.local') ?? {}), ...(await readEnvFile('.env.auto-apply.local') ?? {}) };
  check(env.AUTO_APPLY_SUPABASE_PROJECT_REF === TEST_REF && refOf(env.SUPABASE_URL) === TEST_REF && String(env.AUTO_APPLY_FORBIDDEN_PROJECT_REFS).includes(PRODUCTION_REF),
    'backend configuration is pinned to TEST and forbids MAIN');
  check(env.AUTO_APPLY_ALLOW_LIVE !== 'true', 'live employer access is off');
  try { configuration({ ...env, AUTO_APPLY_SUPABASE_PROJECT_REF: PRODUCTION_REF, SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` }); check(false, 'a MAIN configuration is refused at startup'); }
  catch (e) { check(e.code === 'forbidden_project', 'a MAIN configuration is refused at startup'); }
  let ready = false;
  try { configuration(env); ready = true; } catch (e) {
    if (e.code === 'backend_control_key_required') blocked.push('SUPABASE_SERVICE_ROLE_KEY in .env.auto-apply.local is still the placeholder (TEST secret key needed)');
    else if (e.code === 'backend_configuration_incomplete' || e.code === 'strong_ip_pepper_required') blocked.push(`backend configuration incomplete (${e.code})`);
    else blocked.push(`backend configuration refused: ${e.code ?? 'error'}`);
  }
  if (!ready || env.AUTO_APPLY_ALLOW_LIVE === 'true') {
    console.log(`BLOCKED  backend not started: ${blocked.join('; ') || 'live access must be off for this check'}`);
  } else {
    const lines = []; const log = (event, fields) => lines.push({ event, ...fields });
    ({ server, service } = await start({ ...env }, { log }));
    const base = `http://127.0.0.1:${server.address().port}`, origin = env.AUTO_APPLY_ALLOWED_ORIGINS.split(',')[0].trim();
    const call = async (path, { jwt = student.jwt, body, from = origin } = {}) => {
      const r = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(from ? { Origin: from } : {}), ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    check(lines.some(l => l.event === 'beta_backend_listening'), 'backend started');
    const health = await call('/healthz', { jwt: null, from: null });
    check(health.status === 200 && health.body.ok === true, '/healthz answers');
    check((await call('/preparation', { jwt: null })).status === 401, 'no token is refused');
    check((await call('/preparation', { jwt: 'not-a-token' })).status === 401, 'an invalid token is refused');
    check((await call('/preparation', { from: 'https://evil.invalid' })).status === 403, 'another website origin is refused');
    const access = await call('/beta/access');
    check(access.status === 200 && access.body.allowed === true, 'the approved student passes the allowlist (real database decision)');
    if (other) {
      const denied = await call('/beta/access', { jwt: other.jwt });
      check(denied.body.allowed === false && denied.body.reason === 'beta_not_approved', 'an unapproved account is told it is not approved');
      check((await call('/preparation', { jwt: other.jwt })).status === 403 && (await call('/sessions', { jwt: other.jwt, body: { internshipId: fixtures[0].id } })).status === 403,
        'an unapproved account cannot load data or create an attempt');
    }
    const prep = await call('/preparation');
    check(prep.status === 200 && prep.body.profile.fullName === fixture.profile.full_name && prep.body.resumes.length === 1 && !JSON.stringify(prep.body).includes('storage_path'), 'profile and résumé list load through the backend');
    const created = await call('/sessions', { body: { internshipId: fixtures[0].id } });
    check(created.status === 201 && created.body.status === 'preparing' && new URL(created.body.target.url).hostname === 'jobs.lever.co', 'an application attempt is created and stored in TEST');
    const id = created.body.id;
    check((await call(`/sessions/${id}`)).status === 200, 'the owner can read the attempt');
    if (other) check((await call(`/sessions/${id}`, { jwt: other.jwt })).status === 403, 'another account cannot read it');
    const store = controlStore(createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts));
    await store.get(id, other?.id ?? randomUUID()).then(() => check(false, 'the store refuses a different owner'), e => check(e.code === 'application_not_found', 'the store refuses a different owner'));
    const options = await call(`/sessions/${id}/options`, { body: { resumeId: resume.id, coverMode: 'skip' } });
    check(options.status === 200 && options.body.selectedResumeId === resume.id && options.body.revision === created.body.revision + 1, 'state change is saved with a new revision');
    const inspect = await call(`/sessions/${id}/inspect`, { body: {} });
    check(inspect.status === 503 && inspect.body.error === 'live_employer_access_disabled', 'reading the employer form is refused while live access is off (no browser started)');
    check((await call(`/sessions/${id}/live`, { body: {} })).status === 409, 'no browser link without takeover');
    check((await call(`/sessions/${id}/fill`, { body: {} })).status === 403, 'autofill is refused without authorization');
    const unsupported = listings.find(l => !l.title.startsWith('TEST FIXTURE'));
    if (unsupported) check((await call('/sessions', { body: { internshipId: unsupported.id } })).body.error === 'unsupported_application', 'an unsupported listing cannot start an attempt');
    // Consent record persistence through the real store; the student can read it back, others cannot.
    const marker = randomUUID();
    await store.record({ user_id: STUDENT_ID, attempt_id: marker, event: 'ai_processing', consent_version: 'pre-browser-check', employer_name: 'Pre-browser check',
      application_url: 'https://jobs.lever.co/fixture/check', authorized_origin: 'https://jobs.lever.co', scope: { check: true } });
    const mine = (await student.client.from('auto_apply_consent_records').select('attempt_id').eq('attempt_id', marker)).data ?? [];
    const theirs = other ? (await other.client.from('auto_apply_consent_records').select('attempt_id').eq('attempt_id', marker)).data ?? [] : [];
    check(mine.length === 1 && theirs.length === 0, 'a consent record persists; only its owner can read it');
    // Quotas: 3 new attempts per student per day, enforced by the database.
    let statuses = []; for (let i = 0; i < 4; i++) statuses.push((await call('/sessions', { body: { internshipId: fixtures[0].id } })).status);
    check(statuses.includes(429) && statuses.indexOf(429) <= 2, 'the daily attempt quota is enforced (429)', statuses.join(', '));
    // Cleanup: cancel, maintenance, graceful shutdown.
    const cancelled = await call(`/sessions/${id}/cancel`, { body: {} });
    check(cancelled.status === 200 && cancelled.body.status === 'cancelled', 'cancelling closes the attempt');
    await service.maintain().then(() => check(true, 'maintenance (lease sweep, recovery, purge) runs against TEST'), () => check(false, 'maintenance (lease sweep, recovery, purge) runs against TEST'));
    const text = JSON.stringify(lines);
    check(lines.some(l => l.event === 'request') && ![student.jwt.slice(0, 24), synthetic.TEST_SYNTHETIC_STUDENT_EMAIL, STUDENT_ID].some(s => text.includes(s)), 'request logs are structured and contain no token, e-mail or user id');
    // Remove everything this check created for the synthetic student (TEST housekeeping).
    const removed = await db.one(`with s as (delete from public.auto_apply_beta_sessions where user_id = $1 returning 1), c as (delete from public.auto_apply_consent_records where attempt_id = $2 returning 1),
      l as (delete from public.auto_apply_beta_limits where bucket_key like '%' || $1::text || '%' returning 1) select (select count(*) from s)::int sessions, (select count(*) from c)::int records, (select count(*) from l)::int limits`, [STUDENT_ID, marker]);
    check(removed.records === 1 && removed.sessions >= 1, 'test attempts, limits and the test consent record were removed', JSON.stringify(removed));
  }
} catch (e) {
  check(false, 'unexpected error', `${e.code ?? ''} ${String(e.message).slice(0, 200)}`);
} finally {
  if (server) { server.closeAllConnections(); await new Promise(r => server.close(r)); await service.shutdown().catch(() => {}); }
  await db.end().catch(() => {});
}
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed${blocked.length ? `; Part B blocked: ${blocked.join('; ')}` : ''}.`);
process.exit(failed ? 1 : 0);
