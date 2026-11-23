// One-click apply worker, end to end on this machine: the REAL worker, policy, page checks, controlled test form and
// receiver logic, driven in local Chrome over CDP (the same way the Edge Function drives a Browser Use browser).
// Synthetic student and synthetic résumé only; an in-memory database and a fake cloud. No credentials, no paid calls.
// The CAPTCHA scenario loads Google's public test reCAPTCHA (needs internet); it is skipped when offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { SYNTHETIC_APPLYRA_STUDENT } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../../browser-use-test/autofill/synthetic-resume.mjs';
import { resumeStudentOf } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { workStep, FINAL } from '../../../supabase/functions/apply/worker.ts';
import { testTarget } from '../../../supabase/functions/apply/targets.ts';
import { questionKey } from '../../../src/lib/answer-matching.ts';
import { receive } from '../../../supabase/functions/apply-test-receiver/handler.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sha = b => createHash('sha256').update(b).digest('hex');
const RESUME = Buffer.from(syntheticResumePdf(resumeStudentOf(SYNTHETIC_APPLYRA_STUDENT)));
const STANDING = { version: 'one-click-apply-v1', auto_submit: true, certify_accuracy: true, acknowledge_privacy: true, use_saved_legal_answers: true, demographic_mode: 'decline' };

let server, origin, chrome, cdpUrl, profileDir; const receipts = new Map(); let online = true;
test.before(async () => {
  const html = (await readFile(new URL('../../../public/apply-test.html', import.meta.url), 'utf8'))
    .replace("'https://' + ref + '.supabase.co/functions/v1/apply-test-receiver?variant=' + variant", "location.origin + '/receiver?variant=' + variant");
  const thanks = await readFile(new URL('../../../public/apply-test/thanks.html', import.meta.url), 'utf8');
  server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/apply-test') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
    if (req.method === 'GET' && url.pathname === '/apply-test/thanks') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(thanks); }
    if (req.method === 'POST' && url.pathname === '/receiver') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const response = await receive(new Request(url, { method: 'POST', headers: req.headers, body: Buffer.concat(chunks) }), {
        allowedReturnOrigins: [origin], verifyCaptcha: async token => (await (await fetch('https://www.google.com/recaptcha/api/siteverify', { method: 'POST',
          body: new URLSearchParams({ secret: '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe', response: token }) })).json()).success === true,
        insert: async r => { const id = randomUUID(); receipts.set(id, { ...r, id, created_at: new Date().toISOString() }); return id; } });
      res.writeHead(response.status, Object.fromEntries(response.headers)); return res.end(Buffer.from(await response.arrayBuffer()));
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  profileDir = await mkdtemp(join(tmpdir(), 'aplyvio-worker-'));
  const port = 9400 + Math.floor(Math.random() * 400);
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  cdpUrl = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(`${cdpUrl}/json/version`); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  online = await fetch('https://www.google.com/recaptcha/api.js', { signal: AbortSignal.timeout(5000) }).then(r => r.ok, () => false);
});
test.after(async () => { chrome?.kill(); server?.close(); await rm(profileDir, { recursive: true, force: true }).catch(() => {}); });

/** A fresh tab per scenario: the worker always uses the browser's first tab, as with a new cloud browser. */
async function freshBrowser() {
  const b = await chromium.connectOverCDP(cdpUrl); const ctx = b.contexts()[0];
  const pages = ctx.pages(); const blank = await ctx.newPage(); for (const p of pages) await p.close();
  await blank.goto('about:blank'); await b.close();
}

function harness({ variant = 'auto', standing = STANDING, kind = 'controlled_test', employerSubmission = 'held', internshipId = null, approved = [], library = [] } = {}) {
  const target = testTarget(variant, `${origin}/apply-test`, 'test');
  const run = { id: randomUUID(), user_id: randomUUID(), internship_id: internshipId, target_key: target.targetKey, kind, provider: target.provider,
    company: target.company, title: target.title, location: target.location, application_url: target.url, status: 'preparing', stage: 'queued',
    progress: {}, missing_questions: [], answers: {}, resume_id: 'r1', resume_name: 'Synthetic-Resume.pdf', resume_sha256: sha(RESUME),
    submit_attempted_at: null, submit_clicks: 0, browser_sessions: 0, browser_cost_usd: 0, created_at: new Date().toISOString() };
  const worker = { run_id: run.id, user_id: run.user_id, cloud_id: null, cloud_expires_at: null, next_wake_at: null };
  let lease = null; const events = []; const cloudStarts = [];
  let eligibility = { allowed: true };
  const db = {
    async claim(_id, token) { if (lease && lease !== token) return false; lease = token; return true; },
    async release(_id, token, next) { if (lease === token) lease = null; worker.next_wake_at = next; },
    async getRun() { return structuredClone(run); },
    async updateRun(_id, patch) { if (FINAL.has(run.status) && run.status !== patch.status) return null; Object.assign(run, structuredClone(patch)); if (patch.status) events.push(patch.status); return structuredClone(run); },
    async checkEligibility() {
      return eligibility;
    },
    async markSubmitAttempt() { if (run.submit_attempted_at || run.submit_clicks >= 3) return false; run.submit_attempted_at = new Date().toISOString(); run.submit_clicks++; return true; },
    async worker() { return { ...worker }; },
    async setWorker(_id, patch) { Object.assign(worker, patch); },
    async clearBrowser(_id, expected) { if(worker.cloud_id!==expected)return false;worker.cloud_id=null;worker.cloud_expires_at=null;return true; },
    async claimBrowser() { worker.cloud_id = 'pending'; return true; },
    async reserveBudget() { return true; },
    async refundBudget() {},
    async access() { return 'allowed'; },
    async standing() { return standing; },
    async target() { return target; },
    async applicant() { return SYNTHETIC_APPLYRA_STUDENT; },
    async answerLibrary() { return structuredClone(library); },
    async resume() { return { buffer: Buffer.from(RESUME), name: 'Synthetic-Resume.pdf', mimeType: 'application/pdf', sha256: sha(RESUME) }; },
    async testReceipt(id) { return receipts.get(id) ?? null; },
    async idleBrowsers() { return []; },
  };
  const cloud = {
    async start() { const id = randomUUID(); cloudStarts.push(id); return { id, status: 'active', cdpUrl, liveUrl: 'https://live.browser-use.com/?x=1', timeoutAt: new Date(Date.now() + 600000).toISOString(), cost: 0 }; },
    async get(id) { return cloudStarts.includes(id) ? { id, status: 'active', cdpUrl, liveUrl: null, timeoutAt: null, cost: 0 } : null; },
    async stop() { return 0.001; },
  };
  const connect = async url => { const v = await (await fetch(`${url}/json/version`)).json(); return chromium.connectOverCDP(v.webSocketDebuggerUrl); };
  const config = { budgetMs: 140_000, browserMinutes: 10, globalBrowsers: 2, maxBrowsersPerRun: 3, maxSteps: 25, minutesPerUserDay: 120, minutesGlobalDay: 240,
    idleBrowserMs: 480_000, employerSubmission, hosts: { testOrigin: origin, receiverHosts: [] }, approvedSubmissions: new Set(approved) };
  const deps = { db, cloud, connect, config };
  async function drive(max = 6) { for (let i = 0; i < max; i++) { const r = await workStep(run.id, deps); if (!r.chain) break; } return run; }
  return {
    run, worker, drive, events, cloudStarts, target,
    setEligibility(value) { eligibility = value; }
  };
}

test('automatic: fills, attaches the original résumé, accepts only covered declarations, submits once, verifies the receipt', { timeout: 120_000 }, async () => {
  await freshBrowser();
  const h = harness();
  const run = await h.drive();
  assert.equal(run.status, 'submitted', run.message);
  assert.equal(run.confirmation.kind, 'server_receipt'); assert.equal(run.confirmation.receiptVerified, true);
  assert.equal(run.confirmation.verificationVersion, 2);
assert.ok(Number.isFinite(Date.parse(run.confirmation.verifiedAt)));
  const receipt = receipts.get(run.confirmation.receipt);
  assert.equal(receipt.resume_sha256, sha(RESUME), 'the employer received exactly the stored résumé');
  assert.ok(receipt.fields_present.includes('certify'), 'accuracy certification ticked (standing permission)');
  assert.ok(!receipt.fields_present.includes('sms_opt_in'), 'marketing/SMS opt-in never ticked');
  assert.equal(run.submit_clicks, 1); assert.equal(h.cloudStarts.length, 1);
  assert.deepEqual(h.events.filter(s => s !== 'applying'), ['submitted']);
  // A second Apply for the same run never submits again.
  const again = await h.drive(); assert.equal(again.submit_clicks, 1); assert.equal(receipts.size, 1);
});

test('unanswered required question: pauses with exact wording, keeps the form, resumes after the answer and submits', { timeout: 150_000 }, async () => {
  await freshBrowser();
  const h = harness({ variant: 'question' });
  let run = await h.drive();
  assert.equal(run.status, 'needs_attention', run.message);
  assert.equal(run.missing_questions.length, 1);
  const q = run.missing_questions[0];
  assert.match(q.wording, /What is one project you are proud of, and why\?/);
  assert.equal(q.kind, 'textarea'); assert.equal(q.required, true); assert.equal(q.category, 'essay');
  const filledBefore = run.progress.filled;
  // Save & Resume (what the API does): store the answer, mark ready_to_resume.
  h.run.answers = { [q.id]: { value: 'A budgeting app for my student club, because it saved us hours each week.', at: new Date().toISOString() } };
  h.run.status = 'ready_to_resume'; h.run.missing_questions = [];
  run = await h.drive();
  assert.equal(run.status, 'submitted', run.message);
  assert.equal(h.cloudStarts.length, 1, 'the same browser (and its filled form) was reused');
  assert.ok(filledBefore >= 10, `fields were filled before pausing (${filledBefore})`);
  assert.ok(receipts.get(run.confirmation.receipt).fields_present.includes('project'));
});

test('approved answer library: reuses a project answer', { timeout: 150_000 }, async () => {
  await freshBrowser();

  const answer = 'I built a student budgeting application that helped our club save time.';
  const library = [{
    id: randomUUID(),
    question_text: 'What is one project you are proud of, and why?',
    question_key: questionKey('What is one project you are proud of, and why?'),
    answer_text: answer,
    answer_kind: 'text',
    scope: 'any_employer',
    scope_value: null,
    context: {},
    provenance: 'student_written',
    last_confirmed_at: new Date().toISOString(),
  }];

  const h = harness({ variant: 'question', library });
  const run = await h.drive();

  assert.equal(run.status, 'submitted', run.message);
  assert.equal(run.missing_questions.length, 0);
  assert.ok(receipts.get(run.confirmation.receipt).fields_present.includes('project'));
  assert.ok(
    Object.values(run.answers).some(a =>
      a.source === 'approved_library' && a.value === answer
    ),
    'Approved answer should persist in application state'
  );
});

test('approved answer library: blocks expired and employer-restricted answers', { timeout: 180_000 }, async () => {
  const question = 'What is one project you are proud of, and why?';
  const base = {
    id: randomUUID(),
    question_text: question,
    question_key: questionKey(question),
    answer_text: 'A student budgeting app that helped my club.',
    answer_kind: 'text',
    scope: 'any_employer',
    scope_value: null,
    context: {},
    provenance: 'student_written',
    last_confirmed_at: new Date().toISOString(),
  };

  for (const entry of [
    { ...base, last_confirmed_at: '2024-01-01T00:00:00Z' },
    { ...base, scope: 'employer', scope_value: 'Different Employer' },
  ]) {
    await freshBrowser();
    const h = harness({ variant: 'question', library: [entry] });
    const run = await h.drive();

    assert.equal(run.status, 'needs_attention', run.message);
    assert.equal(run.missing_questions.length, 1);
    assert.match(run.missing_questions[0].wording, /What is one project you are proud of/);
    assert.equal(run.submit_clicks, 0);
    assert.ok(!Object.values(run.answers).some(a => a.source === 'approved_library'));
  }
});

test('declaration not covered by standing permissions: asked with the employer’s exact wording, never ticked', { timeout: 120_000 }, async () => {
  await freshBrowser();
  const h = harness({ standing: { ...STANDING, certify_accuracy: false } });
  const run = await h.drive();
  assert.equal(run.status, 'needs_attention');
  const q = run.missing_questions.find(m => m.category === 'consent');
  assert.ok(q, JSON.stringify(run.missing_questions));
  assert.match(q.wording, /I certify that the information in this application is true, accurate and complete/);
  assert.equal(q.kind, 'consent'); assert.equal(q.reusable, false);
  assert.equal(run.submit_clicks, 0, 'nothing submitted');
});

test('legal answers are asked when the standing permission is off; real employers are held before submitting', { timeout: 120_000 }, async () => {
  await freshBrowser();
  const h = harness({ standing: { ...STANDING, use_saved_legal_answers: false } });
  const run = await h.drive();
  assert.equal(run.status, 'needs_attention');
  const legal = run.missing_questions.filter(m => m.category === 'legal').map(m => m.wording);
  assert.equal(legal.length, 2, JSON.stringify(run.missing_questions));
  assert.ok(run.missing_questions.find(m => /authorized to work/.test(m.wording)).proposed === 'Yes', 'saved answer offered as a one-tap default');

  await freshBrowser();
  const held = harness({ kind: 'employer', employerSubmission: 'held' });
  const r2 = await held.drive();
  assert.equal(r2.status, 'needs_attention'); assert.equal(r2.error_code, 'submission_held'); assert.equal(r2.submit_clicks, 0);
});

test('approved answer library: cannot bypass legal or consent permissions', { timeout: 120_000 }, async () => {
  await freshBrowser();

  const questions = [
    'Are you legally authorized to work in the United States?',
    'Will you now or in the future require visa sponsorship to work in the United States?',
    'I certify that the information in this application is true, accurate and complete.',
  ];

  const library = questions.map(question => ({
    id: randomUUID(),
    question_text: question,
    question_key: questionKey(question),
    answer_text: 'Yes',
    answer_kind: 'text',
    scope: 'any_employer',
    scope_value: null,
    context: {},
    provenance: 'student_written',
    last_confirmed_at: new Date().toISOString(),
  }));

  const h = harness({
    library,
    standing: {
      ...STANDING,
      use_saved_legal_answers: false,
      certify_accuracy: false,
    },
  });

  const run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);
  assert.equal(run.submit_clicks, 0);

  const categories = run.missing_questions.map(q => q.category);
  assert.equal(categories.filter(c => c === 'legal').length, 2);
  assert.ok(categories.includes('consent'));

  assert.ok(
    !Object.values(run.answers).some(a => a.source === 'approved_library'),
    'Protected answers must never be reused from the library'
  );
});

test('CAPTCHA: pauses for the student, then submits automatically once the student completes it', { timeout: 180_000 }, async t => {
  if (!online) return t.skip('offline: Google test reCAPTCHA unavailable');
  await freshBrowser();
  const h = harness({ variant: 'captcha' });
  let run = await h.drive(1);
  for (let i = 0; i < 3 && run.status !== 'captcha_required'; i++) run = await h.drive(1);
  assert.equal(run.status, 'captcha_required', run.message);
  assert.equal(run.stage, 'captcha_before_submit', 'the form is filled first; the student only completes the check');
  assert.ok(run.progress.filled >= 10, `form filled before pausing (${run.progress.filled})`);
  assert.equal(run.submit_clicks, 0, 'not submitted while the challenge waits');
  // The student completes the check in Live Browser (here: a click in the same browser, as through the viewer).
  const b = await chromium.connectOverCDP(cdpUrl); const page = b.contexts()[0].pages()[0];
  await page.frameLocator('iframe[title="reCAPTCHA"]').locator('#recaptcha-anchor').click();
  await page.waitForFunction(() => document.querySelector('[name="g-recaptcha-response"]')?.value?.length > 0, null, { timeout: 15000 });
  await b.close();
  run = await h.drive(4);
  assert.equal(run.status, 'submitted', run.message);
  assert.equal(receipts.get(run.confirmation.receipt).captcha_verified, true, 'server-side verification passed');
  assert.equal(run.submit_clicks, 1);
});

test('unknown outcome after a submit click is never retried: browser gone means "submission uncertain"', { timeout: 60_000 }, async () => {
  const h = harness();
  h.run.status = 'applying'; h.run.submit_attempted_at = new Date().toISOString(); h.run.submit_clicks = 1;
  h.worker.cloud_id = 'gone-browser'; h.worker.cloud_expires_at = new Date(Date.now() + 600000).toISOString();
  const run = await h.drive();
  assert.equal(run.status, 'submission_uncertain'); assert.equal(run.submit_clicks, 1); assert.equal(h.cloudStarts.length, 0);
});

test('per-posting approval: only the approved real posting submits (once); another stays held; refused hosts are recorded', { timeout: 200_000 }, async () => {
  const approvedId = randomUUID(), otherId = randomUUID();
  await freshBrowser();
  const held = harness({ kind: 'employer', internshipId: otherId, approved: [approvedId] });
  const r1 = await held.drive();
  assert.equal(r1.status, 'needs_attention'); assert.equal(r1.error_code, 'submission_held'); assert.equal(r1.submit_clicks, 0);
  await freshBrowser();
  const ok = harness({ kind: 'employer', internshipId: approvedId, approved: [approvedId] });
  const r2 = await ok.drive();
  assert.equal(r2.status, 'submitted', r2.message); assert.equal(r2.submit_clicks, 1);
  assert.equal(r2.progress.submissionAuthority, 'owner_posting_approval');
  assert.equal(r2.confirmation.kind, 'confirmation_page');
  assert.equal(r2.confirmation.verificationVersion, 2);
assert.ok(Number.isFinite(Date.parse(r2.confirmation.verifiedAt)));
  assert.ok(Array.isArray(r1.progress.blockedHosts ?? []), 'blocked hosts recorded as a list when present');
});


test('eligibility failure prevents browser creation', async () => {
  const h = harness({ kind: 'employer' });

  h.setEligibility({
    allowed: false,
    code: 'eligibility_blocked',
    message: 'Mandatory requirement failed.'
  });

  const run = await h.drive();

  assert.equal(run.status, 'failed');
  assert.equal(run.submit_clicks, 0);
  assert.equal(h.cloudStarts.length, 0);
});

test('eligibility failure during resume closes browser', async () => {
  const h = harness({ kind: 'employer' });

  h.run.status = 'ready_to_resume';
  h.worker.cloud_id = 'existing-browser';
  h.worker.cloud_expires_at =
    new Date(Date.now() + 600000).toISOString();

  h.setEligibility({
    allowed: false,
    code: 'eligibility_blocked',
    message: 'Eligibility changed.'
  });

  const run = await h.drive();

  assert.equal(run.status, 'failed');
  assert.equal(run.submit_clicks, 0);
  assert.equal(h.worker.cloud_id, null);
  assert.equal(h.cloudStarts.length, 0);
});

test('eligibility failure after CAPTCHA submit preserves uncertainty', async () => {
  const h = harness({ kind: 'employer' });

  h.run.status = 'captcha_required';
  h.run.stage = 'captcha_after_submit';
  h.run.submit_clicks = 1;
  h.run.submit_attempted_at = null;

  h.worker.cloud_id = 'existing-browser';
  h.worker.cloud_expires_at =
    new Date(Date.now() + 600000).toISOString();

  h.setEligibility({
    allowed: false,
    code: 'eligibility_unavailable',
    message: 'Eligibility could not be confirmed.'
  });

  const run = await h.drive();

  assert.equal(run.status, 'submission_uncertain');
  assert.equal(run.submit_clicks, 1);
  assert.equal(h.worker.cloud_id, null);
  assert.equal(h.cloudStarts.length, 0);
});

test('recovery: rejected field requires correction while preserving other fields', { timeout: 150_000 }, async () => {
  await freshBrowser();

  const h = harness({ variant: 'question' });
  let run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);

  const q = run.missing_questions[0];
  const before = [...run.progress.doneIds];
  const receiptCount = receipts.size;

  const b = await chromium.connectOverCDP(cdpUrl);
  const page = b.contexts()[0].pages()[0];

  await page.evaluate(() => {
    const field = document.querySelector('textarea[name="project"]');
    if (!(field instanceof HTMLTextAreaElement)) {
      throw new Error('Project question not found');
    }

    const form = field.closest('form');
    if (!form) throw new Error('Application form not found');

    form.addEventListener('submit', event => {
      if (field.value === 'INVALID_TEST_ANSWER') {
        event.preventDefault();
        event.stopImmediatePropagation();
        field.setAttribute('aria-invalid', 'true');
      } else {
        field.removeAttribute('aria-invalid');
      }
    }, true);
  });

  await b.close();

  h.run.answers[q.id] = {
    value: 'INVALID_TEST_ANSWER',
    at: new Date().toISOString(),
  };
  h.run.status = 'ready_to_resume';
  h.run.missing_questions = [];

  run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);
  assert.equal(run.error_code, 'employer_rejected_form');
  assert.equal(run.submit_clicks, 1);
  assert.equal(run.submit_attempted_at, null);
  assert.equal(receipts.size, receiptCount);
  assert.equal(run.missing_questions.length, 1);
  assert.equal(run.missing_questions[0].id, q.id);
  assert.ok(!run.progress.doneIds.includes(q.id));

  for (const id of before) {
    assert.ok(run.progress.doneIds.includes(id));
  }

  h.run.answers[q.id] = {
    value: 'A budgeting app that helped my student club save time.',
    at: new Date().toISOString(),
  };

  h.run.progress.rejectedIds = [];
  h.run.status = 'ready_to_resume';
  h.run.missing_questions = [];

  run = await h.drive();

  assert.equal(run.status, 'submitted', run.message);
  assert.equal(run.submit_clicks, 2);
  assert.equal(h.cloudStarts.length, 1);
  assert.equal(receipts.size, receiptCount + 1);
  assert.equal(run.confirmation.receiptVerified, true);

  await h.drive();

  assert.equal(run.submit_clicks, 2);
  assert.equal(receipts.size, receiptCount + 1);
});

test('recovery: expired browser rebuilds form using saved answers without duplicate submission', { timeout: 180_000 }, async () => {
  await freshBrowser();

  const receiptCount = receipts.size;
  const h = harness({ variant: 'question' });

  let run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);
  assert.equal(run.missing_questions.length, 1);
  assert.equal(run.submit_clicks, 0);

  const q = run.missing_questions[0];
  const filledBefore = run.progress.filled;

  assert.ok(filledBefore >= 10);
  assert.equal(h.cloudStarts.length, 1);

  // Simulate the original browser expiring.
  h.worker.cloud_expires_at = new Date(Date.now() - 60000).toISOString();

  await freshBrowser();

  // Simulate the student saving an answer.
  h.run.answers = {
    ...h.run.answers,
    [q.id]: {
      value: 'A budgeting app that helped my student club manage expenses.',
      at: new Date().toISOString()
    }
  };

  h.run.status = 'ready_to_resume';
  h.run.missing_questions = [];

  run = await h.drive();

  assert.equal(run.status, 'submitted', run.message);
  assert.equal(h.cloudStarts.length, 2);
  assert.equal(run.submit_clicks, 1);
  assert.equal(run.confirmation.receiptVerified, true);
  assert.equal(receipts.size, receiptCount + 1);

  const receipt = receipts.get(run.confirmation.receipt);

  assert.ok(receipt.fields_present.includes('project'));
  assert.equal(receipt.resume_sha256, sha(RESUME));

  // A completed application must never submit again.
  await h.drive();

  assert.equal(run.submit_clicks, 1);
  assert.equal(receipts.size, receiptCount + 1);
});


test('recovery: rejected submission survives browser expiration', { timeout: 180_000 }, async () => {
  await freshBrowser();

  const h = harness({ variant: 'question' });
  let run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);

  const q = run.missing_questions[0];
  const before = [...run.progress.doneIds];
  const receiptCount = receipts.size;

  const b = await chromium.connectOverCDP(cdpUrl);
  const page = b.contexts()[0].pages()[0];

  await page.evaluate(() => {
    const field = document.querySelector('textarea[name="project"]');
    if (!(field instanceof HTMLTextAreaElement)) {
      throw new Error('Project question not found');
    }

    const form = field.closest('form');
    if (!form) throw new Error('Application form not found');

    form.addEventListener('submit', event => {
      if (field.value === 'INVALID_TEST_ANSWER') {
        event.preventDefault();
        event.stopImmediatePropagation();
        field.setAttribute('aria-invalid', 'true');
      } else {
        field.removeAttribute('aria-invalid');
      }
    }, true);
  });

  await b.close();

  h.run.answers[q.id] = {
    value: 'INVALID_TEST_ANSWER',
    at: new Date().toISOString(),
  };
  h.run.status = 'ready_to_resume';
  h.run.missing_questions = [];

  run = await h.drive();

  assert.equal(run.status, 'needs_attention', run.message);
  assert.equal(run.error_code, 'employer_rejected_form');
  assert.equal(run.submit_clicks, 1);
  assert.equal(run.submit_attempted_at, null);
  assert.equal(receipts.size, receiptCount);
  assert.equal(run.missing_questions.length, 1);
  assert.equal(run.missing_questions[0].id, q.id);
  assert.ok(!run.progress.doneIds.includes(q.id));

  for (const id of before) {
    assert.ok(run.progress.doneIds.includes(id));
  }

  // Expire the browser after the rejected submission.
  h.worker.cloud_expires_at =
    new Date(Date.now() - 60000).toISOString();

  await freshBrowser();

  h.run.answers[q.id] = {
    value: 'A budgeting app that helped my student club save time.',
    at: new Date().toISOString(),
  };

  h.run.progress.rejectedIds = [];
  h.run.status = 'ready_to_resume';
  h.run.missing_questions = [];

  run = await h.drive();

  assert.equal(run.status, 'submitted', run.message);
  assert.equal(run.submit_clicks, 2);
  assert.equal(h.cloudStarts.length, 2);
  assert.equal(receipts.size, receiptCount + 1);
  assert.equal(run.confirmation.receiptVerified, true);

  await h.drive();

  assert.equal(run.submit_clicks, 2);
  assert.equal(receipts.size, receiptCount + 1);
});
