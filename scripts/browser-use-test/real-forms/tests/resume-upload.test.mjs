// Résumé upload behaviour on local imitations of Greenhouse, Lever and Ashby upload controls, in LOCAL
// headless Chrome. Synthetic PDF/DOCX only; every page and "upload host" is served from this process.
//   node --test scripts/browser-use-test/real-forms/tests/
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';
import { installGuard } from '../guard.mjs';
import { attachResume } from '../resume-upload.mjs';
import { runForm } from '../run-form.mjs';
import { pdf, docx } from '../../../tests/resume-fixtures.mjs';
import { RESUME_MIME } from '../../../application/resume-store.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../../autofill/synthetic-applyra-student.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ORIGINS = { greenhouse: 'https://greenhouse-like.applyra-test.invalid', lever: 'https://lever-like.applyra-test.invalid',
  ashby: 'https://ashby-like.applyra-test.invalid', pdfonly: 'https://pdf-only.applyra-test.invalid' };
const S3 = { greenhouse: 'https://grnhse-prod-test.s3.amazonaws.com', ashby: 'https://ashby-uploads-test.s3.amazonaws.com' };
const sha = b => createHash('sha256').update(b).digest('hex');

const PAGES = {
  // Greenhouse: shows the filename at once, uploads to S3 immediately, clears the field if that fails.
  greenhouse: `<fieldset><legend>Resume/CV</legend><label for="resume">Attach</label>
    <input type="file" id="resume" name="resume" accept=".pdf,.doc,.docx,.txt,.rtf"><p id="status"></p></fieldset>
    <script>const i = document.getElementById('resume'), s = document.getElementById('status');
    i.addEventListener('change', () => { const f = i.files[0]; s.textContent = f.name; const fd = new FormData(); fd.append('file', f);
      fetch('${S3.greenhouse}/upload', { method: 'POST', body: fd }).then(r => { if (!r.ok) throw 0; s.textContent = 'Uploaded ' + f.name; })
        .catch(() => { s.textContent = 'Upload failed. Please try again.'; i.value = ''; }); });</script>`,
  // Lever: keeps the file for submission; sends it to its own résumé reader ("parseResume") on attach.
  lever: `<label>Resume/CV ✱ <input type="file" id="resume" name="resume"></label><p id="status"></p>
    <script>const i = document.getElementById('resume'), s = document.getElementById('status');
    i.addEventListener('change', () => { const fd = new FormData(); fd.append('resume', i.files[0]);
      fetch('/parseResume', { method: 'POST', body: fd }).then(r => { if (!r.ok) throw 0; }).catch(() => { s.textContent = "We couldn't auto-read your resume."; }); });</script>`,
  // Ashby: an "autofill from résumé" widget, then the real field: upload handle (mutation) + PUT to S3.
  ashby: `<div class="autofill"><div><p>Autofill from resume</p><p>Upload your resume here to autofill key application fields.</p><input type="file" id="autofill"></div></div>
    <div><label for="resume">Resume *</label><input type="file" id="resume" name="_systemfield_resume"><p id="status"></p></div>
    <script>const i = document.getElementById('resume'), s = document.getElementById('status');
    document.getElementById('autofill').addEventListener('change', () => { window.autofillUsed = true; });
    i.addEventListener('change', async () => { const f = i.files[0];
      try { const h = await (await fetch('/api/non-user-graphql', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ operationName: 'ApiCreateFileUploadHandle', variables: { filename: f.name, contentType: f.type }, query: 'mutation ApiCreateFileUploadHandle { x }' }) })).json();
        const put = await fetch(h.url, { method: 'PUT', headers: { 'content-type': f.type }, body: f }); if (!put.ok) throw 0; s.textContent = 'Uploaded';
      } catch { s.textContent = f.name + ' failed to upload'; } });</script>`,
  pdfonly: `<label for="resume">Resume (PDF only)</label><input type="file" id="resume" name="resume" accept=".pdf,application/pdf">`,
};

function server({ fail = false } = {}) {
  const received = [];
  const parseMultipart = buf => {
    const text = buf.toString('latin1');
    const name = /filename="([^"]*)"/.exec(text)?.[1]; const type = /Content-Type: ([^\r\n]+)/i.exec(text)?.[1];
    const start = text.indexOf('\r\n\r\n') + 4; const end = text.lastIndexOf('\r\n--');
    return { name, type, bytes: buf.subarray(start, end) };
  };
  return {
    received,
    local: {
      origin: 'unused', extraOrigins: [...Object.values(ORIGINS), ...Object.values(S3)],
      async fetch(path, req, origin) {
        const provider = Object.keys(ORIGINS).find(k => ORIGINS[k] === origin);
        if (req.method() === 'GET' && provider) return { status: 200, contentType: 'text/html', body: `<!doctype html><title>${provider}</title><form>${PAGES[provider]}<button type="submit">Submit application</button></form>` };
        if (path === '/api/non-user-graphql') return { status: 200, contentType: 'application/json', body: JSON.stringify({ url: `${S3.ashby}/key/1` }) };
        const body = req.postDataBuffer() ?? Buffer.alloc(0);
        const entry = req.method() === 'PUT' ? { name: null, type: req.headers()['content-type'], bytes: body } : parseMultipart(body);
        received.push({ method: req.method(), url: `${origin}${path}`, ...entry });
        return fail ? { status: 500, contentType: 'text/plain', body: 'storage error' } : { status: 200, contentType: 'text/plain', body: 'ok' };
      },
    },
  };
}

async function fixtures() {
  const pdfBytes = Buffer.from(await pdf()); const docxBytes = Buffer.from(await docx());
  return {
    pdf: { buffer: pdfBytes, name: 'Jordan Rivera Resume.pdf', mimeType: RESUME_MIME.pdf, sha256: sha(pdfBytes) },
    docx: { buffer: docxBytes, name: 'Jordan_Rivera_CV.docx', mimeType: RESUME_MIME.docx, sha256: sha(docxBytes) },
  };
}
const shareFor = (provider, file, origin = ORIGINS[provider]) => ({ origin, resumeId: 'r1', fileName: file.name, mimeType: file.mimeType, sha256: file.sha256 });

async function open(context, provider, srv, file, share) {
  const page = await context.newPage(); const blocked = []; const allowed = [];
  await installGuard(page, blocked, srv.local, { allowed, share: share ? { origin: share.origin, provider: provider === 'pdfonly' ? 'greenhouse' : provider, bytes: file.buffer,
    extraUploadOrigins: Object.values(S3) } : null });
  await page.goto(`${ORIGINS[provider]}/apply`);
  return { page, blocked, allowed };
}

test('résumé upload: original bytes, immediate-upload success/failure, PDF-only, parsing and autofill widgets, authorization',
  { skip: existsSync(CHROME) ? false : 'Chrome not installed', timeout: 180_000 }, async t => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const files = await fixtures();
    const context = await browser.newContext();
    t.after(() => browser.close());

    await t.test('Greenhouse-style immediate upload: exact bytes, filename and MIME type reach the upload host (PDF and DOCX)', async () => {
      for (const file of [files.pdf, files.docx]) {
        const srv = server(); const { page, blocked } = await open(context, 'greenhouse', srv, file, shareFor('greenhouse', file));
        const r = await attachResume(page, page.locator('#resume'), { file, share: shareFor('greenhouse', file) });
        assert.equal(r.status, 'uploaded_confirmed', JSON.stringify(r));
        assert.equal(srv.received.length, 1);
        const got = srv.received[0];
        assert.ok(got.bytes.equals(file.buffer), 'byte-for-byte'); assert.equal(got.name, file.name); assert.equal(got.type, file.mimeType);
        assert.equal(got.url, `${S3.greenhouse}/upload`); assert.deepEqual(blocked, []);
        await page.close();
      }
    });

    await t.test('Greenhouse-style upload failure is detected even though the filename was shown on screen', async () => {
      const srv = server({ fail: true }); const file = files.pdf;
      const { page } = await open(context, 'greenhouse', srv, file, shareFor('greenhouse', file));
      const r = await attachResume(page, page.locator('#resume'), { file, share: shareFor('greenhouse', file) });
      assert.equal(r.status, 'upload_failed'); assert.match(r.detail, /HTTP 500/);
      assert.equal(await page.inputValue('#resume'), '', 'the page removed the file');
      await page.close();
    });

    await t.test('Lever-style: attached for submission, verified in the input; the résumé reader is never used', async () => {
      const srv = server(); const file = files.docx;
      const { page, blocked } = await open(context, 'lever', srv, file, shareFor('lever', file));
      const r = await attachResume(page, page.locator('#resume'), { file, share: shareFor('lever', file) });
      assert.equal(r.status, 'attached_pending_submit', JSON.stringify(r));
      assert.deepEqual(r.inPage, { name: file.name, type: file.mimeType, size: file.buffer.length, sha: file.sha256 });
      assert.deepEqual(srv.received, [], 'nothing sent before submission');
      assert.ok(blocked.some(b => b.endsWith('/parseResume')), 'employer résumé parsing blocked even when authorized');
      await page.close();
    });

    await t.test('Ashby-style: upload handle + PUT succeed; the employer autofill widget is never touched (full engine)', async () => {
      const srv = server(); const file = files.pdf;
      const target = { provider: 'ashby', company: 'Example Ashby Co', title: 'Intern', location: 'Boston, MA', url: `${ORIGINS.ashby}/apply` };
      let page;
      const r = await runForm(context, target, { student, session: syntheticSession(), local: srv.local, resumeFile: file, resumeShare: shareFor('ashby', file), extraUploadOrigins: Object.values(S3),
        beforeClose: async p => { page = p; return [`autofill widget files: ${await p.evaluate(() => document.getElementById('autofill').files.length)}`,
          `autofill used: ${await p.evaluate(() => Boolean(window.autofillUsed))}`]; } });
      const row = r.rows.find(x => x.intent === 'resume');
      assert.equal(row.status, 'filled', JSON.stringify(row)); assert.equal(row.upload.status, 'uploaded_confirmed');
      assert.deepEqual(r.rows.find(x => x.intent === 'resumeAutofill').status, 'not_auto_answered');
      assert.ok(r.notes.includes('autofill widget files: 0') && r.notes.includes('autofill used: false'));
      const put = srv.received.find(x => x.method === 'PUT');
      assert.ok(put.bytes.equals(file.buffer)); assert.equal(put.type, file.mimeType); assert.equal(put.url, `${S3.ashby}/key/1`);
      assert.ok(r.allowedTransmissions.some(a => a.includes('ApiCreateFileUploadHandle')) && r.allowedTransmissions.some(a => a.startsWith('PUT ashby-uploads-test')));
      assert.ok(page);
    });

    await t.test('PDF-only field and a DOCX résumé: the student is told; nothing is converted, attached or sent', async () => {
      const srv = server(); const file = files.docx;
      const { page } = await open(context, 'pdfonly', srv, file, shareFor('pdfonly', file));
      const r = await attachResume(page, page.locator('#resume'), { file, share: shareFor('pdfonly', file) });
      assert.equal(r.status, 'rejected_type'); assert.match(r.detail, /DOCX/); assert.match(r.detail, /does not convert/);
      assert.equal(await page.evaluate(() => document.getElementById('resume').files.length), 0);
      assert.deepEqual(srv.received, []);
      await page.close();
    });

    await t.test('unauthorized uploads are blocked: no authorization, another employer, another file, or a page script', async () => {
      const file = files.pdf;
      for (const [share, label] of [[null, 'no authorization'], [shareFor('greenhouse', file, 'https://other-employer.applyra-test.invalid'), 'other employer'],
        [{ ...shareFor('greenhouse', file), sha256: 'f'.repeat(64) }, 'other file']]) {
        const srv = server(); const { page } = await open(context, 'greenhouse', srv, file, share);
        const r = await attachResume(page, page.locator('#resume'), { file, share });
        assert.equal(r.status, 'not_authorized', label);
        assert.equal(await page.evaluate(() => document.getElementById('resume').files.length), 0, `${label}: not attached`);
        assert.deepEqual(srv.received, [], `${label}: nothing sent`);
        await page.close();
      }
      // Defence in depth: even a page script sending the bytes is stopped by the guard without authorization.
      const srv = server(); const { page, blocked } = await open(context, 'greenhouse', srv, file, null);
      const status = await page.evaluate(async ({ url, bytes }) => {
        const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), 'x.pdf');
        try { await fetch(url, { method: 'POST', body: fd }); return 'sent'; } catch { return 'blocked'; }
      }, { url: `${S3.greenhouse}/upload`, bytes: [...file.buffer] });
      assert.equal(status, 'blocked'); assert.deepEqual(srv.received, []); assert.ok(blocked.some(b => b.includes('grnhse-prod-test')));
      await page.close();
    });
  });

test('upload destinations are explicit: a look-alike storage bucket is refused even with an authorized file',
  { skip: existsSync(CHROME) ? false : 'Chrome not installed', timeout: 60_000 }, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const files = await fixtures(); const file = files.pdf; const srv = server();
      const page = await (await browser.newContext()).newPage(); const blocked = [];
      // Same authorized share, but the storage host is NOT listed explicitly.
      await installGuard(page, blocked, srv.local, { share: { origin: ORIGINS.greenhouse, provider: 'greenhouse', bytes: file.buffer } });
      await page.goto(`${ORIGINS.greenhouse}/apply`);
      const r = await attachResume(page, page.locator('#resume'), { file, share: shareFor('greenhouse', file) });
      assert.equal(r.status, 'upload_failed'); assert.deepEqual(srv.received, [], 'nothing reached the unlisted bucket');
      assert.ok(blocked.some(b => b.includes('grnhse-prod-test.s3.amazonaws.com')));
    } finally { await browser.close(); }
  });
