// Attach the student's original résumé to an employer's résumé field and verify what really happened.
// - Only after the student authorized sharing THIS file with THIS employer origin (share).
// - Original bytes, filename and MIME type, via Playwright setInputFiles (in-memory buffer: no temp files).
// - Respects the field's accepted types: a DOCX is never converted or swapped; the student is told instead.
// - Sites that upload immediately (Greenhouse, Ashby): success requires the upload request(s) carrying the
//   file to complete with HTTP 2xx and no error shown. A filename on screen is never treated as proof.
// - Sites that upload on submit (Lever): the file is verified inside the input; nothing has been sent yet.

import { PARSE_OR_AUTOFILL } from './guard.mjs';

const EXT = name => String(name).split('.').pop()?.toLowerCase() ?? '';
const ERROR_TEXT = /fail|error|could ?n[o']t|unable|too large|not supported|unsupported|invalid|try again|rejected/i;
// The employer's own résumé reader is blocked on purpose (Lever "parseResume", "autofill from résumé"):
// its failure or "couldn't auto-read" message is not an upload failure.
const PARSE_MESSAGE = /auto-?read|pars(e|ing)|autofill|auto-?fill/i;

/** Does the input's `accept` (and any "PDF only" note next to it) allow this file? */
export function acceptAllows(accept, nearbyText, file) {
  const ext = `.${EXT(file.name)}`;
  const tokens = String(accept || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
  const byAccept = !tokens.length || tokens.some(t => t === ext || t === file.mimeType || (t.endsWith('/*') && file.mimeType.startsWith(t.slice(0, -1))));
  const pdfOnly = /\b(pdf only|only pdf|pdfs only|must be (a )?pdf|pdf format only|upload (a|your) pdf)\b/i.test(nearbyText || '');
  return byAccept && !(pdfOnly && ext !== '.pdf');
}

async function snapshot(locator) {
  return locator.evaluate(async el => {
    let c = el; for (let i = 0; i < 3 && c.parentElement; i++) c = c.parentElement;
    const f = el.files?.[0];
    let sha = null;
    if (f) sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
    return { text: (c.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600), accept: el.getAttribute('accept') || '',
      file: f ? { name: f.name, type: f.type, size: f.size, sha } : null, connected: el.isConnected };
  }).catch(() => ({ text: '', accept: '', file: null, connected: false }));
}

/**
 * Returns { status, detail, transmissions, inPage }. Status is one of:
 *   uploaded_confirmed      immediate upload(s) carrying the file returned 2xx, no error shown
 *   attached_pending_submit file verified in the input (name, type, size, SHA-256); nothing sent yet
 *   upload_failed           an upload was rejected, blocked or failed, or the page showed an upload error
 *   attach_failed           the file did not stay attached and no upload happened
 *   rejected_type           the employer does not accept this file type: the student must choose another résumé
 *   not_authorized          no authorization for this file / this employer: nothing attached
 */
export async function attachResume(page, locator, { file, share }) {
  if (!share || !file) return { status: 'not_authorized', detail: 'Résumé sharing was not authorized for this application; nothing attached.' };
  const origin = new URL(page.url()).origin;
  if (origin !== share.origin) return { status: 'not_authorized', detail: `This page (${origin}) is not the employer you authorized (${share.origin}); nothing attached.` };
  if (file.sha256 !== share.sha256 || file.name !== share.fileName) return { status: 'not_authorized', detail: 'This is not the résumé file you authorized; nothing attached.' };

  const before = await snapshot(locator);
  if (!acceptAllows(before.accept, before.text, file)) {
    return { status: 'rejected_type', detail: `This employer's résumé field accepts ${before.accept || 'PDF only'}, but your selected résumé is ${EXT(file.name).toUpperCase()}. `
      + 'Choose a different saved résumé (Applyra does not convert or replace your file).' };
  }

  // Watch every request that carries the file's bytes, and how it ends.
  const transmissions = [];
  const marker = file.buffer.subarray(0, Math.min(file.buffer.length, 4096));
  const onRequest = req => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return;
    const body = req.postDataBuffer();
    if (PARSE_OR_AUTOFILL.test(new URL(req.url()).pathname)) return;
    if (body && body.indexOf(marker) >= 0) transmissions.push({ req, url: `${req.method()} ${new URL(req.url()).host}${new URL(req.url()).pathname}`, state: 'pending' });
  };
  const settle = async (req, state) => {
    const t = transmissions.find(x => x.req === req); if (!t) return;
    if (state === 'finished') { const res = await req.response().catch(() => null); t.status = res?.status() ?? null; t.state = res && res.ok() ? 'ok' : 'error'; } else t.state = 'failed';
  };
  const onFinished = req => settle(req, 'finished'); const onFailed = req => settle(req, 'failed');
  page.on('request', onRequest); page.on('requestfinished', onFinished); page.on('requestfailed', onFailed);
  try {
    await locator.setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: file.buffer });
    // Let immediate uploads start and finish (or 2 s of quiet if the site uploads only on submit).
    const start = Date.now();
    while (Date.now() - start < 15_000) {
      await page.waitForTimeout(250);
      const pending = transmissions.some(t => t.state === 'pending');
      if (!pending && (transmissions.length || Date.now() - start > 2000)) break;
    }
    await page.waitForTimeout(500); // the page's own reaction (error message, clearing the input)
  } finally {
    page.off('request', onRequest); page.off('requestfinished', onFinished); page.off('requestfailed', onFailed);
  }

  const after = await snapshot(locator);
  const added = after.text.replace(before.text, '');
  const newError = after.text !== before.text && ERROR_TEXT.test(added) && !PARSE_MESSAGE.test(added);
  const sent = transmissions.map(({ url, state, status }) => ({ url, state, status }));
  const inPage = after.file;
  const intact = inPage && inPage.name === file.name && inPage.type === file.mimeType && inPage.size === file.buffer.length && inPage.sha === file.sha256;

  if (sent.some(t => t.state !== 'ok') || newError) {
    const why = sent.find(t => t.state !== 'ok');
    return { status: 'upload_failed', transmissions: sent, inPage,
      detail: why ? `The employer's upload ${why.state === 'failed' ? 'did not complete' : `returned HTTP ${why.status}`} (${why.url}).` : 'The page showed an upload error.' };
  }
  if (sent.length) return { status: 'uploaded_confirmed', transmissions: sent, inPage, detail: `Uploaded to the employer: ${sent.map(t => `${t.url} → ${t.status}`).join(', ')}.` };
  if (intact) return { status: 'attached_pending_submit', transmissions: sent, inPage, detail: 'Attached with original name, type and contents; it will be sent only when you submit.' };
  return { status: 'attach_failed', transmissions: sent, inPage, detail: 'The résumé did not stay attached.' };
}
