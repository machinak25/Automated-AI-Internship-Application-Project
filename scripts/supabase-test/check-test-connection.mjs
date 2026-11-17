// READ-ONLY connection check for the Applyra TEST Supabase project (never production, never writes).
//
//   node scripts/supabase-test/check-test-connection.mjs
//
// Reads .env.supabase-test.local (git-ignored):
//   TEST_SUPABASE_URL=https://<test-ref>.supabase.co
//   TEST_SUPABASE_ANON_KEY=<the TEST project's anon / publishable key>      (never a service-role key)
//   TEST_STUDENT_EMAIL=<synthetic test student>     (optional: enables signed-in checks)
//   TEST_STUDENT_PASSWORD=<that student's password> (optional)
// Refuses the production project. Prints no keys, tokens or file contents.
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { downloadAuthorizedResume, chooseResume, listResumes } from '../application/resume-store.mjs';

const PRODUCTION_REF = 'hkwrkcaktrfwistwdclo'; // from the public website bundle; never used by this script
const results = [];
const report = (ok, label, detail = '') => results.push({ ok, label, detail });
const stop = message => { console.error(`STOPPED: ${message}`); process.exit(1); };

let text;
try { text = await readFile(new URL('../../.env.supabase-test.local', import.meta.url), 'utf8'); } catch {
  stop('.env.supabase-test.local not found. Add TEST_SUPABASE_URL and TEST_SUPABASE_ANON_KEY for the Applyra TEST project (see docs).');
}
const env = {};
for (const line of text.split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); }
if (Object.keys(env).some(k => /SERVICE|SECRET/.test(k))) stop('this file must not contain service-role or secret keys. Remove them.');
const url = env.TEST_SUPABASE_URL; const anonKey = env.TEST_SUPABASE_ANON_KEY;
if (!url || !anonKey) stop('TEST_SUPABASE_URL and TEST_SUPABASE_ANON_KEY are required.');
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url)?.[1];
if (!ref) stop('TEST_SUPABASE_URL must look like https://<project-ref>.supabase.co');
if (ref === PRODUCTION_REF) stop('that is the PRODUCTION project. This check only runs against Applyra TEST.');
if (/^sb_secret_/.test(anonKey)) stop('that is a secret key, not the anon/publishable key.');
try { const role = JSON.parse(Buffer.from(anonKey.split('.')[1] ?? '', 'base64url').toString()).role; if (role && role !== 'anon') stop(`the key's role is "${role}", not "anon".`); } catch { /* publishable keys are not JWTs */ }

const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
// 1. Signed-out: tables exist (missing tables answer "not found"; existing private tables answer with no rows or "permission denied").
for (const table of ['resumes', 'resume_parse_jobs', 'application_preferences', 'answer_library', 'application_autofill_sessions']) {
  const { error } = await anon.from(table).select('*', { head: true, count: 'exact' }).limit(0);
  const missing = error && (error.code === 'PGRST205' || /could not find the table/i.test(error.message));
  report(!missing, `table public.${table} exists`, missing ? 'missing (migration not applied?)' : error ? `exists; visitors refused (${error.code})` : 'exists; no rows visible to visitors');
}

// 2. Signed-in synthetic student (optional): résumé columns, own résumés, own-folder storage only.
if (env.TEST_STUDENT_EMAIL && env.TEST_STUDENT_PASSWORD) {
  const { data: auth, error: signInError } = await anon.auth.signInWithPassword({ email: env.TEST_STUDENT_EMAIL, password: env.TEST_STUDENT_PASSWORD });
  if (signInError || !auth.session) report(false, 'synthetic student can sign in', signInError?.message ?? 'no session');
  else {
    const userId = auth.user.id;
    const student = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } } });
    report(true, 'synthetic student can sign in');
    const cols = await student.from('application_autofill_sessions').select('selected_resume_id, selected_resume_path, authorized_origin, resume_share_authorized_at').limit(0);
    report(!cols.error, '0008 (current) résumé authorization columns readable by the student', cols.error ? `${cols.error.code}: ${cols.error.message}` : '');
    const resumes = await listResumes(student).catch(e => { report(false, 'list own résumés', e.message); return null; });
    if (resumes) {
      report(resumes.every(r => r.storage_path.startsWith(`${userId}/`)), `student sees only own résumés (${resumes.length})`);
      if (resumes.length) {
        const chosen = chooseResume(resumes);
        // A read-only stand-in for an authorized session, to exercise the real download path once.
        const file = await downloadAuthorizedResume(student, { userId, session: { autofillPermissionAt: 'check', resumeShareAuthorizedAt: 'check',
          selectedResumeId: chosen.id, selectedResumePath: chosen.storage_path, authorizedOrigin: 'https://check.invalid' } }).catch(e => ({ error: e }));
        report(!file.error, 'download own primary résumé through Storage policies', file.error ? `${file.error.code}: ${file.error.message}`
          : `${file.name} (${file.mimeType}, ${file.size} bytes, signature verified)`);
      } else report(false, 'student has a saved résumé to test downloading', 'upload a synthetic PDF in the TEST website or dashboard first');
      const other = await student.storage.from('resumes').download('00000000-0000-4000-8000-000000000000/not-yours.pdf');
      report(Boolean(other.error), "another student's folder is refused");
    }
    await anon.auth.signOut().catch(() => {});
  }
} else report(false, 'signed-in checks', 'skipped: add TEST_STUDENT_EMAIL / TEST_STUDENT_PASSWORD for a synthetic TEST student');

console.log(`Applyra TEST project ${ref} (production is refused)\n`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}${r.detail ? ` — ${r.detail}` : ''}`);
process.exitCode = results.every(r => r.ok) ? 0 : 1;
