// Résumé retrieval for autofill: local PGlite with the REAL migrations (resumes RLS + the storage policy
// from 0001) and a supabase-js-shaped adapter acting as each student. Synthetic files only; no network.
//   node --test scripts/tests/autofill-resume-store.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { createLocalApplyraDb } from '../e2e/local-db.mjs';
import { loadAutofillSession } from '../e2e/applicant-data.mjs';
import { localSupabaseClient } from '../application/local-supabase.mjs';
import { chooseResume, downloadAuthorizedResume, listResumes, resumeShareFor, RESUME_MIME } from '../application/resume-store.mjs';
import { pdf, docx } from './resume-fixtures.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');

async function setup() {
  const L = await createLocalApplyraDb();
  const files = new Map();
  const A = randomUUID(); const B = randomUUID();
  await L.createUser(A, 'a@applyra-test.invalid'); await L.createUser(B, 'b@applyra-test.invalid');
  const add = async (user, { id = randomUUID(), name, mime, bytes, isDefault = false, at }) => {
    const path = `${user}/${randomUUID()}.${name.split('.').pop()}`;
    await L.asStudent(user, async () => {
      await L.db.query(`insert into public.resumes (id, user_id, storage_path, file_name, file_size, mime_type, is_default, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, user, path, name, bytes.length, mime, isDefault, at ?? new Date().toISOString()]);
      await L.db.query("insert into storage.objects (bucket_id, name) values ('resumes', $1)", [path]); // the student's own folder only
    });
    files.set(path, bytes);
    return { id, path };
  };
  const pdfBytes = Buffer.from(await pdf()); const docxBytes = Buffer.from(await docx());
  const aPdf = await add(A, { name: 'Jordan Rivera Resume.pdf', mime: RESUME_MIME.pdf, bytes: pdfBytes, isDefault: true, at: '2026-01-01T00:00:00Z' });
  const aDocx = await add(A, { name: 'Jordan_Rivera_CV.docx', mime: RESUME_MIME.docx, bytes: docxBytes, at: '2026-06-01T00:00:00Z' });
  const bPdf = await add(B, { name: 'Other.pdf', mime: RESUME_MIME.pdf, bytes: pdfBytes, isDefault: true });
  const session = async (user, patch) => {
    const id = (await L.asStudent(user, () => L.db.query(`insert into public.application_autofill_sessions (user_id, application_url, employer_name,
      autofill_permission_at, permission_text_version, status, selected_resume_id, selected_resume_path, authorized_origin, resume_share_authorized_at)
      values ($1, 'https://jobs.example-ats.invalid/acme/123', 'Acme', now(), 'autofill-transmit-v1', 'permitted', $2, $3, $4, $5) returning id`,
    [user, patch.resumeId, patch.path, patch.origin ?? 'https://jobs.example-ats.invalid', patch.authorizedAt === undefined ? new Date().toISOString() : patch.authorizedAt]))).rows[0].id;
    return loadAutofillSession(L, user, id);
  };
  return { L, files, A, B, aPdf, aDocx, bPdf, pdfBytes, docxBytes, session, clientFor: user => localSupabaseClient(L, user, files) };
}

test('students see only their own résumés; default is the primary one; any saved one can be chosen', async () => {
  const t = await setup();
  try {
    const mine = await listResumes(t.clientFor(t.A));
    assert.equal(mine.length, 2, 'RLS: B\'s résumé is invisible to A');
    assert.equal(chooseResume(mine).id, t.aPdf.id, 'primary résumé by default');
    assert.equal(chooseResume(mine, t.aDocx.id).id, t.aDocx.id, 'student-selected résumé');
    assert.throws(() => chooseResume(mine, t.bPdf.id), /no longer in your profile/);
    assert.throws(() => chooseResume([]), /Upload a résumé/);
  } finally { await t.L.db.close(); }
});

test('authorized download returns the original bytes, filename and MIME type (PDF and DOCX)', async () => {
  const t = await setup();
  try {
    for (const [r, bytes, mime] of [[t.aPdf, t.pdfBytes, RESUME_MIME.pdf], [t.aDocx, t.docxBytes, RESUME_MIME.docx]]) {
      const s = await t.session(t.A, { resumeId: r.id, path: r.path });
      const file = await downloadAuthorizedResume(t.clientFor(t.A), { userId: t.A, session: s });
      assert.ok(file.buffer.equals(bytes)); assert.equal(file.mimeType, mime); assert.equal(file.sha256, sha(bytes));
      assert.equal(file.name, r === t.aPdf ? 'Jordan Rivera Resume.pdf' : 'Jordan_Rivera_CV.docx');
      assert.deepEqual(resumeShareFor(s, file), { origin: 'https://jobs.example-ats.invalid', resumeId: r.id, fileName: file.name, mimeType: mime, sha256: file.sha256 });
    }
  } finally { await t.L.db.close(); }
});

test('no download without authorization, after the file was replaced, across accounts, or for corrupt files', async () => {
  const t = await setup();
  try {
    const client = t.clientFor(t.A);
    const unauthorized = await t.session(t.A, { resumeId: t.aPdf.id, path: t.aPdf.path, authorizedAt: null });
    await assert.rejects(downloadAuthorizedResume(client, { userId: t.A, session: unauthorized }), e => e.code === 'not_authorized');
    // A's session cannot point at B's résumé (RLS hides it), and A's storage policy blocks B's file.
    await assert.rejects(downloadAuthorizedResume(client, { userId: t.A, session: { ...(await t.session(t.A, { resumeId: t.aPdf.id, path: t.aPdf.path })), selectedResumeId: t.bPdf.id, selectedResumePath: t.bPdf.path } }),
      e => e.code === 'resume_missing');
    assert.equal((await client.storage.from('resumes').download(t.bPdf.path)).data, null, 'storage policy: not your folder');
    // Replaced after authorizing: a new storage path voids the authorization.
    const s = await t.session(t.A, { resumeId: t.aPdf.id, path: t.aPdf.path });
    await t.L.asStudent(t.A, () => t.L.db.query('update public.resumes set storage_path = $2 where id = $1', [t.aPdf.id, `${t.A}/replaced.pdf`]));
    await assert.rejects(downloadAuthorizedResume(client, { userId: t.A, session: s }), e => e.code === 'resume_changed');
    // Bytes that don't match the record are refused.
    const d = await t.session(t.A, { resumeId: t.aDocx.id, path: t.aDocx.path });
    t.files.set(t.aDocx.path, t.pdfBytes.subarray(0, t.docxBytes.length));
    await assert.rejects(downloadAuthorizedResume(client, { userId: t.A, session: d }), e => e.code === 'file_invalid');
  } finally { await t.L.db.close(); }
});

test('the database refuses a résumé authorization without the file, origin and autofill permission', async () => {
  const t = await setup();
  try {
    await assert.rejects(t.L.asStudent(t.A, () => t.L.db.query(`insert into public.application_autofill_sessions (user_id, application_url, employer_name, resume_share_authorized_at)
      values ($1, 'https://jobs.example-ats.invalid/1', 'Acme', now())`, [t.A])), /check/i);
    await assert.rejects(t.L.asStudent(t.A, () => t.L.db.query(`insert into public.application_autofill_sessions (user_id, application_url, employer_name,
      autofill_permission_at, permission_text_version, selected_resume_id, selected_resume_path, authorized_origin, resume_share_authorized_at)
      values ($1, 'https://jobs.example-ats.invalid/1', 'Acme', now(), 'autofill-transmit-v1', $2, $3, 'http://insecure.example', now())`, [t.A, t.aPdf.id, t.aPdf.path])), /check/i);
  } finally { await t.L.db.close(); }
});
