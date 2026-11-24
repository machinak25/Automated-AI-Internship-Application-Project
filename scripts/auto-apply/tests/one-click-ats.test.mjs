// Regression tests for the real-employer failures found on 2026-11-18 (SharkNinja/Greenhouse, Campfire/Ashby, E3/Lever),
// on local copies of those form structures. The REAL worker, policy and engine run in local Chrome; synthetic student,
// fake cloud, fake AI. No network to employers, no paid calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { SYNTHETIC_APPLYRA_STUDENT, resumeStudentOf } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../../browser-use-test/autofill/synthetic-resume.mjs';
import { chooseOption, polarity } from '../../browser-use-test/real-forms/engine.mjs';
import { workStep, FINAL, wordBudget } from '../../../supabase/functions/apply/worker.ts';
import { testTarget } from '../../../supabase/functions/apply/targets.ts';
import { cleanStudentAnswer, conditionalTrigger, decide } from '../../../supabase/functions/apply/policy.ts';
import { resumeFacts } from '../../../supabase/functions/apply/ai.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sha = b => createHash('sha256').update(b).digest('hex');
const RESUME = Buffer.from(syntheticResumePdf(resumeStudentOf(SYNTHETIC_APPLYRA_STUDENT)));
const STANDING = { version: 'one-click-apply-v1', auto_submit: true, certify_accuracy: true, acknowledge_privacy: true, use_saved_legal_answers: true,
  demographic_mode: 'decline', ai_written_answers: true };
const FORMS = { gh: 'greenhouse-like.html', ashby: 'ashby-like.html', lever: 'lever-like.html' };
let server, origin, chrome, cdpUrl, dir; const submissions = new Map();

test.before(async () => {
  const thanks = await readFile(new URL('../../../public/apply-test/thanks.html', import.meta.url), 'utf8');
  server = createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === '/apply-test' && FORMS[url.searchParams.get('variant')]) {
      res.writeHead(200, { 'content-type': 'text/html' }); return res.end(await readFile(new URL(`./fixtures/${FORMS[url.searchParams.get('variant')]}`, import.meta.url)));
    }
    if (url.pathname === '/fixtures/combobox.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(await readFile(new URL('./fixtures/combobox.js', import.meta.url))); }
    if (url.pathname === '/apply-test/thanks') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(thanks); }
    if (req.method === 'POST' && url.pathname === '/fixture-receiver') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const form = await new Request(url, { method: 'POST', headers: req.headers, body: Buffer.concat(chunks) }).formData();
      const fields = {}; let resumeSha = null;
      for (const [k, v] of form.entries()) { if (typeof v === 'string') fields[k] = fields[k] !== undefined ? [].concat(fields[k], v) : v; else if (v.size) resumeSha = sha(Buffer.from(await v.arrayBuffer())); }
      const id = randomUUID(); submissions.set(id, { form: url.searchParams.get('form'), fields, resumeSha });
      res.writeHead(303, { location: `/apply-test/thanks?receipt=${id}` }); return res.end();
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  dir = await mkdtemp(join(tmpdir(), 'aplyvio-ats-'));
  const port = 9800 + Math.floor(Math.random() * 150);
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  cdpUrl = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(`${cdpUrl}/json/version`); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
});
test.after(async () => { chrome?.kill(); server?.close(); await rm(dir, { recursive: true, force: true }).catch(() => {}); });

async function freshTab() { const b = await chromium.connectOverCDP(cdpUrl); const ctx = b.contexts()[0]; const old = ctx.pages(); await ctx.newPage(); for (const p of old) await p.close(); await b.close(); }

function harness(variant, { standing = STANDING, ai = null, approved = true, clickAuthorized = false, submitUsers = 'none' } = {}) {
  const target = testTarget(variant, `${origin}/apply-test`, 'test');
  const internship = randomUUID();
  const run = { id: randomUUID(), user_id: randomUUID(), internship_id: internship, target_key: `internship:${internship}`, kind: 'employer', provider: 'aplyvio_test',
    company: 'Acme Robotics', title: 'Strategy Intern', location: 'Remote, United States', application_url: target.url, status: 'preparing', stage: 'queued',
    progress: clickAuthorized ? { clickAuthorizedSubmission: true } : {}, missing_questions: [], answers: {}, resume_id: 'r1', resume_name: 'Synthetic-Resume.pdf', resume_sha256: sha(RESUME),
    submit_attempted_at: null, submit_clicks: 0, browser_sessions: 0, browser_cost_usd: 0, created_at: new Date().toISOString() };
  const worker = { run_id: run.id, user_id: run.user_id, cloud_id: null, cloud_expires_at: null, next_wake_at: null };
  let lease = null; const starts = []; const asked = []; let telemetry = {};
  const db = {
    async claim(_i, t) { if (lease && lease !== t) return false; lease = t; return true; },
    async release(_i, t, next) { if (lease === t) lease = null; worker.next_wake_at = next; },
    async getRun() { return structuredClone(run); },
    async updateRun(_i, patch) { if (FINAL.has(run.status) && run.status !== patch.status) return null; Object.assign(run, structuredClone(patch));
      if (patch.missing_questions?.length) asked.push(...patch.missing_questions.map(q => q.wording)); return structuredClone(run); },
    async checkEligibility() {
      return { allowed: true };
    },
    async markSubmitAttempt() { if (run.submit_attempted_at || run.submit_clicks >= 3) return false; run.submit_attempted_at = new Date().toISOString(); run.submit_clicks++; return true; },
    async worker() { return { ...worker }; }, async setWorker(_i, p) { Object.assign(worker, p); },
    async clearBrowser(_i, id) { if (worker.cloud_id !== id) return false; worker.cloud_id = null; worker.cloud_expires_at = null; return true; },
    async claimBrowser() { worker.cloud_id = 'pending'; return true; }, async reserveBudget() { return true; }, async refundBudget() {},
    async access() { return 'allowed'; }, async standing() {
      return typeof standing === 'function'
        ? standing(run)
        : standing;
    }, async target() { return target; },
    async applicant() { return structuredClone(SYNTHETIC_APPLYRA_STUDENT); },
    async answerLibrary() { return []; },
    async resume() { return { buffer: Buffer.from(RESUME), name: 'Synthetic-Resume.pdf', mimeType: 'application/pdf', sha256: sha(RESUME) }; },
    async testReceipt() { return null; }, async idleBrowsers() { return []; },
    async updateTelemetry(_i, fn) { telemetry = fn(telemetry); },
  };
  const cloud = {
    async start() { const id = randomUUID(); starts.push(id); return { id, status: 'active', cdpUrl, liveUrl: null, timeoutAt: new Date(Date.now() + 600000).toISOString(), cost: 0 }; },
    async get(id) { return starts.includes(id) ? { id, status: 'active', cdpUrl, liveUrl: null, timeoutAt: null, cost: 0 } : null; },
    async stop() { return 0.0012; },
  };
  const connect = async url => chromium.connectOverCDP((await (await fetch(`${url}/json/version`)).json()).webSocketDebuggerUrl);
  const config = {
    automaticApplyEnabled: true,
    budgetMs: 140_000, browserMinutes: 10, globalBrowsers: 2, maxBrowsersPerRun: 3, maxSteps: 25, minutesPerUserDay: 120, minutesGlobalDay: 240,
    idleBrowserMs: 480_000, employerSubmission: 'held', approvedSubmissions: new Set(approved ? [internship] : []),
    employerSubmitUsers: new Set(submitUsers === 'self' ? [run.user_id] : []), aiAnswers: Boolean(ai), hosts: { testOrigin: origin, receiverHosts: [] } };
  const timer = async (stage, fn) => { const t0 = Date.now(); try { return await fn(); } finally { db.updateTelemetry(run.id, t => ({ ...t, stagesMs: { ...(t.stagesMs ?? {}), [stage]: (t.stagesMs?.[stage] ?? 0) + Date.now() - t0 } })); } };
  const deps = { db, cloud, connect, config, ai: ai ?? undefined, timer };
  return { run, worker, starts, asked, config, get telemetry() { return telemetry; },
    async drive(max = 6) { for (let i = 0; i < max; i++) { const r = await workStep(run.id, deps); if (!r.chain) break; } return run; },
    answer(list) { const q = Object.fromEntries(run.missing_questions.map(m => [m.id, m]));
      for (const [id, value] of list) run.answers[id] = { value: cleanStudentAnswer(q[id], value), at: new Date().toISOString() };
      run.status = 'ready_to_resume'; run.missing_questions = []; } };
}

test('equivalence: "No." = "No", "No, I have not" = "No", "No" never = "Non-binary" or a decline option', () => {
  assert.equal(chooseOption(['Yes', 'No'], 'No.'), 1);
  assert.equal(chooseOption(['Yes', 'No'], 'No, I have not'), 1);
  assert.equal(chooseOption(['Man', 'Non-binary', 'Woman', "I don't wish to answer"], 'No'), -1);
  assert.equal(chooseOption(["Bachelor's", "Master's"], 'bachelors'), 0);
  assert.equal(chooseOption(['Yes, I am authorized', 'No, I am not'], 'yes'), 0);
  assert.equal(polarity("I don't wish to answer"), null);
  assert.equal(cleanStudentAnswer({ kind: 'combobox', options: ['Yes', 'No'], required: true }, 'No.'), 'No');
  assert.throws(() => cleanStudentAnswer({ kind: 'select', options: ['Yes', 'No'], required: true }, 'Maybe'), /invalid_choice/);
});

test('conditional, marketing and limits are understood without guessing', () => {
  assert.equal(conditionalTrigger('If you selected other, please specify which one*'), 'other');
  assert.equal(conditionalTrigger('If yes, please explain'), 'yes');
  assert.equal(conditionalTrigger('Which college did you attend?'), null);
  const mkt = decide({ af: ['1'], kind: 'combobox', label: 'You can choose to receive recruitment marketing communications from us', required: true, choices: ['Yes', 'No'] },
    SYNTHETIC_APPLYRA_STUDENT, testTarget('auto', 'https://aplyvio.com/apply-test', 'main'), STANDING, {});
  assert.equal(mkt.action, 'fill'); assert.equal(mkt.answer.value, 'No', 'marketing → the employer’s "No", never asked');
  const onsite = decide({ af: ['1'], kind: 'select', label: "Are you able to work onsite at the location specified? Please note that a separate relocation stipend will not be provided.", required: true, options: ['Yes', 'No'] },
    SYNTHETIC_APPLYRA_STUDENT, testTarget('auto', 'https://aplyvio.com/apply-test', 'main'), STANDING, {});
  assert.notEqual(onsite.answer?.source, 'questionnaire.willing_to_relocate', 'an on-site commitment is not answered from a relocation preference');
  assert.equal(wordBudget('Why are you interested? (150 word limit)'), 135);
  assert.equal(wordBudget('Tell us about yourself', 700), 100);
  assert.deepEqual(resumeFacts('Jane Doe\njane@example.com | (555) 123-4567\nLed a 12-person student consulting team for a nonprofit\nlinkedin.com/in/x'), ['Led a 12-person student consulting team for a nonprofit']);
});

test('Greenhouse-style (SharkNinja reproduction): real dropdown options shown, "No." works, marketing and "If other" handled, asked once, same browser', { timeout: 200_000 }, async () => {
  await freshTab();
  const h = harness('gh');
  let run = await h.drive();
  assert.equal(run.status, 'needs_attention', run.message);
  assert.deepEqual(run.missing_questions.map(q => q.wording), ['Have you previously worked as an intern or co-op at Acme Robotics?*'], `only the genuinely unknown fact is asked: ${JSON.stringify(run.missing_questions.map(m => [m.category, m.reason, m.options]))}`);
  const q = run.missing_questions[0];
  assert.deepEqual(q.options, ['Yes', 'No'], 'the employer’s real choices, read from the dropdown');
  h.answer([[q.id, 'No.']]);
  run = await h.drive();
  assert.equal(run.status, 'submitted', `${run.error_code} ${run.message} ${JSON.stringify(run.missing_questions.map(m => [m.wording, m.reason]))}`);
  assert.equal(h.starts.length, 1, 'the filled form in the same browser was reused');
  assert.equal(h.asked.length, 1, 'never asked twice');
  const sub = submissions.get(run.confirmation.receipt);
  assert.equal(sub.fields.question_prev, 'No'); assert.equal(sub.fields.question_mkt, 'No', 'marketing declined automatically');
  assert.equal(sub.fields.question_college, 'Example State University (CA)');
  assert.equal(sub.fields.question_other, 'N/A', 'required follow-up that does not apply: stated as not applicable');
  assert.equal(sub.fields.question_gender, "I don't wish to answer");
  assert.equal(sub.resumeSha, sha(RESUME), `résumé missing from submission; fields: ${Object.keys(sub.fields).join(',')}; progress ${JSON.stringify({ filled: run.progress.filled, total: run.progress.total })}`);
  assert.ok(h.telemetry.stagesMs.fill > 0 && h.telemetry.sessions.length === 1 && h.telemetry.sessions[0].usd === 0.0012 && h.telemetry.humanWaitMs >= 0, JSON.stringify(h.telemetry));
});

test('Ashby-style: Yes/No buttons from saved legal answers; AI answer within the word limit; AI outage → asked, nothing submitted', { timeout: 200_000 }, async () => {
  await freshTab();
  const calls = [];
  const ai = { async draft({ question, maxWords }) { calls.push({ question, maxWords }); return { text: 'I study business and want to apply my analysis coursework to real marketing problems at Acme.', missing: [] }; } };
  const h = harness('ashby', { ai });
  const run = await h.drive();
  assert.equal(run.status, 'submitted', `${run.message} ${JSON.stringify(run.missing_questions)}`);
  assert.equal(calls.length, 1); assert.ok(calls[0].maxWords <= 90, `budget ${calls[0].maxWords}`);
  const sub = submissions.get(run.confirmation.receipt);
  assert.equal(sub.fields.sponsor, 'no'); assert.match(sub.fields.why, /Acme/); assert.equal(sub.resumeSha, sha(RESUME), 'original résumé received');
  assert.equal(run.answers[Object.keys(run.answers)[0]].source, 'ai', 'AI answers are recorded on the application for the student to see');

  await freshTab();
  const down = harness('ashby', { ai: { async draft() { throw new Error('ai_unavailable_503'); } } });
  const r2 = await down.drive();
  assert.equal(r2.status, 'needs_attention'); assert.equal(r2.submit_clicks, 0);
  assert.match(r2.missing_questions.find(m => /Why are you interested/.test(m.wording)).reason, /unavailable/);
});

test('Lever-style without AI opt-in: essay and an unlisted "how did you hear" are asked with real options; certification ticked, SMS never', { timeout: 200_000 }, async () => {
  await freshTab();
  const h = harness('lever', { standing: { ...STANDING, ai_written_answers: false } });
  let run = await h.drive();
  assert.equal(run.status, 'needs_attention', run.message);
  const byWord = Object.fromEntries(run.missing_questions.map(m => [m.wording.slice(0, 20), m]));
  const source = run.missing_questions.find(m => /hear about/.test(m.wording)), why = run.missing_questions.find(m => /Why are you interested/.test(m.wording));
  assert.ok(source && why, JSON.stringify(Object.keys(byWord)));
  assert.deepEqual(source.options, ['LinkedIn', 'Job Board', 'Current Acme Employee']);
  h.answer([[source.id, 'Job Board'], [why.id, 'I want to learn consulting from a strong team.']]);
  run = await h.drive();
  assert.equal(run.status, 'submitted', run.message);
  const sub = submissions.get(run.confirmation.receipt);
  assert.equal(sub.fields.certify, 'yes'); assert.equal(sub.fields.sms, undefined); assert.equal(sub.fields.source, 'Job Board'); assert.equal(sub.resumeSha, sha(RESUME));
});

test('a stored answer the page refuses twice stops with a diagnostic instead of looping', { timeout: 200_000 }, async () => {
  await freshTab();
  const h = harness('gh');
  let run = await h.drive();
  const q = run.missing_questions[0];
  h.run.answers = { [q.id]: { value: 'Maybe', at: new Date().toISOString() } }; h.run.status = 'ready_to_resume'; h.run.missing_questions = [];
  run = await h.drive();
  if (run.status === 'needs_attention' && run.error_code !== 'field_fill_failed') { h.run.status = 'ready_to_resume'; h.run.missing_questions = []; run = await h.drive(); }
  assert.equal(run.error_code, 'field_fill_failed', `${run.status} ${run.error_code} ${run.message}`);
  assert.match(run.message, /Maybe/); assert.equal(run.submit_clicks, 0);
});

test('per-account click authorization: submits once; an older held run and a revoked account stay held', { timeout: 300_000 }, async () => {
  await freshTab();
  const ok = harness('lever', { approved: false, clickAuthorized: true, submitUsers: 'self', standing: { ...STANDING, ai_written_answers: false } });
  let run = await ok.drive();
  const source = run.missing_questions.find(m => /hear about/.test(m.wording)), why = run.missing_questions.find(m => /Why are you interested/.test(m.wording));
  ok.answer([[source.id, 'LinkedIn'], [why.id, 'I want to learn consulting.']]);
  run = await ok.drive();
  assert.equal(run.status, 'submitted', run.message); assert.equal(run.submit_clicks, 1);
  assert.equal(run.progress.submissionAuthority, 'student_apply_click');

  await freshTab();
  const old = harness('gh', { approved: false, clickAuthorized: false, submitUsers: 'self' });
  let r2 = await old.drive(); old.answer([[r2.missing_questions[0].id, 'No']]); r2 = await old.drive();
  assert.equal(r2.error_code, 'submission_held', 'a run created before the account was enabled is never submitted later'); assert.equal(r2.submit_clicks, 0);

  await freshTab();
  const revoked = harness('gh', { approved: false, clickAuthorized: true, submitUsers: 'none' });
  let r3 = await revoked.drive(); revoked.answer([[r3.missing_questions[0].id, 'No']]); r3 = await revoked.drive();
  assert.equal(r3.error_code, 'submission_held', 'removing the account from the list holds even click-authorized runs'); assert.equal(r3.submit_clicks, 0);
});

test('batch and automatic modes require explicit authorization', { timeout: 200_000 }, async () => {
  for (const mode of ['batch', 'automatic']) {
    const h = harness('gh', { standing: { ...STANDING } });
    h.run.application_mode = mode;

    const run = await h.drive();

    assert.equal(run.error_code, `${mode}_authorization_missing`);
    assert.equal(run.submit_clicks, 0);
    assert.equal(h.starts.length, 0);
  }
});

for (const mode of ['batch', 'automatic']) {
  test(`${mode}: authorized application can submit`, { timeout: 200_000 }, async () => {
    await freshTab();

    const standing = {
      ...STANDING,
      [`${mode}_apply_enabled`]: true,
    };

    const h = harness('gh', { standing });
    h.run.application_mode = mode;

    let run = await h.drive();
    assert.equal(run.status, 'needs_attention', run.message);
    assert.ok(run.missing_questions.length > 0);

    h.answer([[run.missing_questions[0].id, 'No']]);

    run = await h.drive();
    assert.equal(run.status, 'submitted', run.message);
    assert.equal(run.submit_clicks, 1);
  });

  test(`${mode}: revoked authorization prevents submission`, { timeout: 200_000 }, async () => {
    await freshTab();

    const standing = {
      ...STANDING,
      [`${mode}_apply_enabled`]: true,
    };

    const h = harness('gh', { standing });
    h.run.application_mode = mode;

    let run = await h.drive();
    assert.equal(run.status, 'needs_attention', run.message);
    assert.ok(run.missing_questions.length > 0);

    h.answer([[run.missing_questions[0].id, 'No']]);

    standing[`${mode}_apply_enabled`] = false;

    run = await h.drive();
    assert.equal(run.error_code, `${mode}_authorization_missing`);
    assert.equal(run.submit_clicks, 0);
  });
}

for (const mode of ['batch', 'automatic']) {
  test(`${mode}: mid-execution revocation blocks final submission`, { timeout: 200_000 }, async () => {
    await freshTab();

    let revokedAtSubmit = false;
    const before = submissions.size;

    const h = harness('gh', {
      standing: run => {
        if (run.stage === 'submitting')
          revokedAtSubmit = true;

        return {
          ...STANDING,
          [`${mode}_apply_enabled`]: !revokedAtSubmit,
        };
      },
    });

    h.run.application_mode = mode;

    let run = await h.drive();
    assert.equal(run.status, 'needs_attention', run.message);
    assert.ok(run.missing_questions.length > 0);

    h.answer([[run.missing_questions[0].id, 'No']]);

    run = await h.drive();

    assert.equal(revokedAtSubmit, true);
    assert.equal(run.error_code, `${mode}_authorization_missing`);
    assert.equal(run.submit_clicks, 0);
    assert.equal(run.submit_attempted_at, null);
    assert.equal(submissions.size, before);
  });
}


test('emergency shutoff: blocks automatic browser creation', async () => {
  const h = harness('gh', {
    standing: {
      ...STANDING,
      automatic_apply_enabled: true,
    },
  });

  h.run.application_mode = 'automatic';
  h.config.automaticApplyEnabled = false;

  const before = submissions.size;
  const run = await h.drive();

  assert.equal(run.error_code, 'automatic_mode_disabled');
  assert.equal(run.submit_clicks, 0);
  assert.equal(h.starts.length, 0);
  assert.equal(submissions.size, before);
});

test('emergency shutoff: blocks automatic resume', { timeout: 90000 }, async () => {
  await freshTab();

  const h = harness('gh', {
    standing: {
      ...STANDING,
      automatic_apply_enabled: true,
    },
  });

  h.run.application_mode = 'automatic';

  let run = await h.drive();
  assert.equal(run.status, 'needs_attention');
  assert.ok(run.missing_questions.length > 0);

  h.answer([[run.missing_questions[0].id, 'No']]);

  h.config.automaticApplyEnabled = false;

  const before = submissions.size;
  run = await h.drive();

  assert.equal(run.error_code, 'automatic_mode_disabled');
  assert.equal(run.submit_clicks, 0);
  assert.equal(submissions.size, before);
});
