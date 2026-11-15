// Applyra autofill PROTOTYPE (isolated test): one Browser Use cloud browser + Playwright over CDP
// fills a synthetic internship application with a synthetic student and a generated PDF resume,
// verifies every field, and never clicks Submit. The cloud browser is always stopped via the API.
//
//   node scripts/browser-use-test/autofill-prototype.mjs [--screenshot FILE.png] [--resume-out FILE.pdf]
//
// How the remote browser reaches the form without deploying anything: a local HTTP server on
// 127.0.0.1 serves test-form.html, and Playwright request interception (which runs over the same
// CDP connection) answers the browser's requests for https://autofill-test.applyra.invalid from
// that local server. ".invalid" can never resolve on the public internet, so if interception ever
// failed, the page would simply not load. Every other request from the page is blocked.
// No Supabase, importer, production site, or real student data is involved.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';
import { browserUse } from './browser-use-api.mjs';
import { SYNTHETIC_STUDENT } from './autofill/synthetic-student.mjs';
import { syntheticResumePdf } from './autofill/synthetic-resume.mjs';

const ORIGIN = 'https://autofill-test.applyra.invalid';
const FORM_URL = `${ORIGIN}/apply`;
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));

// ---------- Autofill: profile -> form, matched by visible labels (no form-specific ids) ----------
const LABEL_RULES = [
  ['firstName', /first name|given name/i],
  ['lastName', /last name|family name|surname/i],
  ['email', /e-?mail/i],
  ['phone', /phone|mobile/i],
  ['university', /university|school|college/i],
  ['graduationYear', /graduat/i],
];

async function uniqueByLabel(scope, label) {
  const field = scope.getByLabel(label);
  const count = await field.count();
  if (count !== 1) throw new Error(`${count} fields match label ${label}`);
  return field;
}

async function autofill(page, student, resume) {
  const log = [];
  const step = async (key, fn) => { try { log.push({ key, ok: true, detail: await fn() }); } catch (e) { log.push({ key, ok: false, detail: e.message.split('\n')[0] }); } };
  for (const [key, label] of LABEL_RULES) {
    await step(key, async () => {
      const field = await uniqueByLabel(page, label);
      const tag = await field.evaluate(el => el.tagName.toLowerCase());
      if (tag === 'select') await field.selectOption({ label: student[key] }); else await field.fill(student[key]);
      return `${tag} <- "${student[key]}"`;
    });
  }
  await step('skills', async () => {
    const group = page.getByRole('group', { name: /skills/i });
    const checked = []; const other = [];
    for (const skill of student.skills) {
      const box = group.getByLabel(skill, { exact: true });
      if (await box.count() === 1) { await box.check(); checked.push(skill); } else other.push(skill);
    }
    if (other.length) await (await uniqueByLabel(page, /other skills/i)).fill(other.join(', '));
    return `checked ${checked.join(', ')}; other: ${other.join(', ') || 'none'}`;
  });
  await step('resume', async () => {
    const name = `${student.firstName}-${student.lastName}-Resume.pdf`;
    // Buffer payload: Playwright builds the File inside the remote page (a local path would not exist there).
    await (await uniqueByLabel(page, /resume|\bcv\b/i)).setInputFiles({ name, mimeType: 'application/pdf', buffer: resume });
    return `${name} (${resume.length} bytes)`;
  });
  return log;
}

// ---------- Local test server (127.0.0.1 only) ----------
const formHtml = await readFile(new URL('./autofill/test-form.html', import.meta.url));
const served = []; const submissions = []; const blocked = [];
const server = createServer((req, res) => {
  served.push(`${req.method} ${req.url}`);
  if (req.method === 'GET' && req.url === '/apply') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(formHtml); }
  if (req.method === 'POST') { submissions.push(req.url); req.resume(); res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('Submission recorded (test).'); }
  res.writeHead(404); res.end();
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}`;

async function routeToLocalServer(route) {
  const req = route.request(); const url = new URL(req.url());
  if (url.origin !== ORIGIN) { blocked.push(url.origin); return route.abort('blockedbyclient'); }
  const res = await fetch(local + url.pathname + url.search, { method: req.method(),
    headers: { 'content-type': req.headers()['content-type'] ?? 'text/plain' },
    body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postDataBuffer() });
  await route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? 'text/plain', body: Buffer.from(await res.arrayBuffer()) });
}

// ---------- Run ----------
const student = SYNTHETIC_STUDENT;
if (!student.synthetic) throw new Error('Refusing to run with a non-synthetic profile.');
const resume = syntheticResumePdf(student);
const resumeSha = createHash('sha256').update(resume).digest('hex');
if (args['resume-out']) await writeFile(args['resume-out'], resume);

const bu = await browserUse();
let session = null; let browser = null; let page = null;
async function closeAll() {
  try { await page?.close(); } catch {}
  try { await browser?.close(); } catch {}
  page = browser = null;
  await bu.stop(session);
  server.close();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await closeAll(); process.exit(130); });
const hide = message => (session?.cdpUrl ? String(message).split(session.cdpUrl).join('[cdp-url]') : String(message));

const checks = []; let fillLog = [];
const check = (field, ok, actual) => checks.push({ field, ok: Boolean(ok), actual });
const started = Date.now();
let balanceBefore = null;
try {
  balanceBefore = await bu.balance();
  session = await bu.start({ timeout: 3 });
  bu.log(`Browser started: session ${session.id}.`);
  if (!session.cdpUrl) throw new Error('The API returned no CDP URL.');
  browser = await chromium.connectOverCDP(session.cdpUrl, { timeout: 30_000 });
  const context = browser.contexts()[0] ?? await browser.newContext();
  page = await context.newPage();
  await page.route('**/*', routeToLocalServer);
  await page.goto(FORM_URL, { waitUntil: 'load', timeout: 30_000 });
  bu.log(`Form loaded in the cloud browser: "${await page.title()}"`);

  fillLog = await autofill(page, student, resume);

  // Independent verification, read straight from the DOM by element id.
  const a = await page.evaluate(async () => {
    const $ = id => document.getElementById(id);
    const file = $('resume').files[0];
    let resumeInfo = null;
    if (file) {
      const buf = await file.arrayBuffer();
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
      resumeInfo = { count: $('resume').files.length, name: file.name, type: file.type, size: file.size, sha, magic: new TextDecoder().decode(buf.slice(0, 5)) };
    }
    return { first_name: $('first_name').value, last_name: $('last_name').value, email: $('email').value, phone: $('phone').value,
      school: $('school').value, grad_year: $('grad_year').value,
      skills: [...document.querySelectorAll('input[name=skills]:checked')].map(b => b.value).sort(),
      other_skills: $('other_skills').value, resume: resumeInfo, formValid: $('application').checkValidity(), url: location.href };
  });
  check('First name', a.first_name === student.firstName, a.first_name);
  check('Last name', a.last_name === student.lastName, a.last_name);
  check('Email', a.email === student.email, a.email);
  check('Phone', a.phone === student.phone, a.phone);
  check('University', a.school === student.university, a.school);
  check('Graduation year', a.grad_year === student.graduationYear, a.grad_year);
  const expectedSkills = ['data-analysis', 'python', 'react', 'sql'];
  check('Skills (checkboxes)', JSON.stringify(a.skills) === JSON.stringify(expectedSkills), a.skills.join(', '));
  check('Other skills', a.other_skills === 'Tableau', a.other_skills);
  const r = a.resume;
  check('Resume attached', r?.count === 1 && r.name === `${student.firstName}-${student.lastName}-Resume.pdf` && r.type === 'application/pdf', r ? `${r.name} (${r.type})` : 'none');
  check('Resume content intact', r?.size === resume.length && r.sha === resumeSha && r.magic === '%PDF-', r ? `${r.size} bytes, SHA-256 ${r.sha === resumeSha ? 'matches' : 'DIFFERS'}, starts ${r.magic}` : 'none');
  check('All required fields valid', a.formValid, String(a.formValid));
  check('Not submitted', submissions.length === 0 && a.url === FORM_URL, `${submissions.length} submissions; still on ${new URL(a.url).pathname}`);

  if (args.screenshot) { await page.screenshot({ path: args.screenshot, fullPage: true }); bu.log(`Screenshot saved: ${args.screenshot}`); }
} catch (error) {
  console.error(bu.redact(hide(`Test error: ${error.message}`)));
} finally {
  await closeAll();
}

bu.log('\nAutofill actions:');
for (const s of fillLog) bu.log(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.key.padEnd(15)} ${s.detail}`);
bu.log('\nVerification:');
for (const c of checks) bu.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.field.padEnd(26)} ${c.actual}`);
bu.log(`\nServed to the cloud browser: ${served.join(', ') || 'nothing'}. Blocked outside requests: ${blocked.length}. Submissions: ${submissions.length}.`);

if (session) {
  try {
    const c = await bu.finalCost(session);
    bu.log(`Session ${c.status}. Session cost: browser $${c.browserCost}, proxy $${c.proxyCost} (${c.proxyUsedMb} MB), total $${c.total}.`);
    const after = await bu.balance();
    if (balanceBefore) bu.log(`Account credits: $${balanceBefore.totalCreditsBalanceUsd} before, $${after.totalCreditsBalanceUsd} after ` +
      `(change $${(balanceBefore.totalCreditsBalanceUsd - after.totalCreditsBalanceUsd).toFixed(4)}). Active sessions now: ${after.activeSessionCount}.`);
  } catch (error) { console.error(bu.redact(`Cost lookup failed: ${error.message}`)); }
}
const passed = checks.length === 12 && checks.every(c => c.ok);
bu.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)} s. Result: ${passed ? 'PASS' : 'FAIL'} (${checks.filter(c => c.ok).length}/${checks.length || 12} checks)`);
process.exitCode = passed ? 0 : 1;
