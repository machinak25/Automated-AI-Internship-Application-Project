// TEST-only end-to-end check of one-click apply through the DEPLOYED backend and real Browser Use browsers, with the
// synthetic TEST student and Aplyvio's controlled form (nothing reaches an employer). Refuses any non-TEST project.
//
//   node scripts/supabase-test/one-click-e2e.mjs [auto] [question] [captcha] [duplicate]
//
// The CAPTCHA step plays the student's part: it completes Google's public TEST reCAPTCHA in the same cloud browser
// (as the student would through Live Browser), then expects Aplyvio to submit by itself. Prints statuses only.
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';
import { readEnvFile, connectTest, TEST_REF } from './test-db.mjs';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';
import { finishTestRuns } from './one-click-cleanup.mjs';
const startedAt=new Date().toISOString();

const want = process.argv.slice(2).length ? process.argv.slice(2) : ['auto', 'question', 'captcha', 'duplicate'];
const pub = await readEnvFile('.env.frontend-test.local');
const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not the TEST project.'); process.exit(1); }
const API = `${pub.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/apply`;
const supabase = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, pub.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const { data: auth, error } = await supabase.auth.signInWithPassword({ email: cred.TEST_SYNTHETIC_STUDENT_EMAIL, password: cred.TEST_SYNTHETIC_STUDENT_PASSWORD });
if (error) { console.error('TEST sign-in failed'); process.exit(1); }
const token = auth.session.access_token, userId = auth.user.id;
const results = []; const step = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
const call = async (path, body) => {
  const r = await fetch(API + path, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', Origin: 'http://localhost:3100' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const runRow = async id => (await supabase.from('application_runs').select('*').eq('id', id).single()).data;
async function browserClosed(id) {
  for(let i=0;i<60;i++){
    const [w]=await db.q('select cloud_id from public.application_run_workers where run_id=$1',[id]);
    if(w?.cloud_id===null)return true;
    await new Promise(r=>setTimeout(r,500));
  }
  return false;
}
async function waitFor(id, statuses, ms = 240_000) {
  const start = Date.now(); let r;
  while (Date.now() - start < ms) { r = await runRow(id); if (statuses.includes(r.status)) return r; await new Promise(x => setTimeout(x, 3000)); }
  return r;
}

// Standing authorization, granted by the student (RLS: own row only), as the profile settings page does.
const standing = await supabase.from('apply_authorizations').upsert({ user_id: userId, version: 'one-click-apply-v1', auto_submit: true, certify_accuracy: true,
  acknowledge_privacy: true, use_saved_legal_answers: true, demographic_mode: 'decline', ai_written_answers: false, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() });
step('student saves standing authorization through their own session', !standing.error, standing.error?.message);
const access = await call('/access');
step('backend reports access + readiness', access.body.allowed === true && access.body.ready === true, JSON.stringify({ allowed: access.body.allowed, ready: access.body.ready, missing: access.body.profile?.missing }));

const db = await connectTest();
const bu = await browserUse({ quiet: true });
const balanceBefore = (await bu.balance()).totalCreditsBalanceUsd;
try {
  for (const variant of want.filter(v => ['auto', 'question', 'captcha'].includes(v))) {
    const t0 = Date.now();
    const started = await call('/apply', { test: variant });
    if (started.status !== 200) { step(`${variant}: Apply accepted`, false, JSON.stringify(started.body)); continue; }
    const id = started.body.run.id;
    step(`${variant}: Apply accepted (one click)`, true, `run ${id.slice(0, 8)}`);
    if (variant === 'question') {
      const r = await waitFor(id, ['needs_attention', 'submitted', 'failed', 'submission_uncertain']);
      const q = r.missing_questions?.[0];
      step('question: paused as Needs Attention with the exact employer wording', r.status === 'needs_attention' && /What is one project you are proud of/.test(q?.wording ?? ''),
        `${r.status} ${r.stage} ${r.missing_questions?.length} question(s)`);
      const saved = await call(`/runs/${id}/answers`, { answers: [{ questionId: q.id, value: 'A budgeting tool for my club; it saved hours every week.', reuse: false }] });
      step('question: Save & Resume accepted', saved.status === 200 && saved.body.run?.status === 'ready_to_resume', JSON.stringify(saved.body.error ?? saved.body.run?.status));
    }
    if (variant === 'captcha') {
      const r = await waitFor(id, ['captcha_required', 'submitted', 'failed', 'needs_attention', 'submission_uncertain']);
      step('captcha: paused as CAPTCHA Required, nothing submitted', r.status === 'captcha_required' && r.submit_clicks === 0, `${r.status} ${r.stage}`);
      const live = await call(`/runs/${id}/live`, {});
      let host = null; try { host = new URL(live.body.url).hostname; } catch { /* none */ }
      step('captcha: Live Browser link released to the owner only while the check waits', live.status === 200 && host === 'live.browser-use.com', `HTTP ${live.status}`);
      // The student's part (normally inside Live Browser): tick the test reCAPTCHA in the same cloud browser.
      const [w] = await db.q('select cloud_id from public.application_run_workers where run_id=$1', [id]);
      const s = await bu.api('GET', `/browsers/${w.cloud_id}`);
      const v = await (await fetch(new URL('/json/version', s.cdpUrl))).json();
      const b = await chromium.connectOverCDP(v.webSocketDebuggerUrl);
      const page = b.contexts()[0].pages()[0];
      if(await page.locator('.g-recaptcha').getAttribute('data-sitekey')!=='6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI')throw Error('not_the_google_public_test_key');
      await page.frameLocator('iframe[title="reCAPTCHA"]').locator('#recaptcha-anchor').click({ timeout: 20000 });
      await page.waitForFunction(() => document.querySelector('[name="g-recaptcha-response"]')?.value?.length > 0, null, { timeout: 20000 });
      await b.close();
      step('captcha: student completed the check (no Aplyvio action needed)', true);
    }
    const done = await waitFor(id, ['submitted', 'failed', 'needs_attention', 'submission_uncertain', 'cancelled']);
    const [rec] = done.confirmation?.receipt ? await db.q('select resume_sha256, captcha_verified, fields_present from public.apply_test_receipts where id=$1', [done.confirmation.receipt]) : [];
    step(`${variant}: Submitted with verified server receipt`, done.status === 'submitted' && done.confirmation?.receiptVerified === true && rec?.resume_sha256 === done.resume_sha256,
      `${done.status} ${done.stage} clicks=${done.submit_clicks} ${Math.round((Date.now() - t0) / 1000)}s ${done.message ?? ''}`.slice(0, 220));
    if (rec) step(`${variant}: SMS/marketing opt-in left unticked; certification ticked`, !rec.fields_present.includes('sms_opt_in') && rec.fields_present.includes('certify'));
    if (variant === 'captcha' && rec) step('captcha: server-side reCAPTCHA verification passed', rec.captcha_verified === true);
    step(`${variant}: cloud browser closed afterwards`, await browserClosed(id));
  }
  if (want.includes('duplicate')) {
    const a = await call('/apply', { test: 'auto' });
    const b = await call('/apply', { test: 'auto' });
    step('duplicate: a second click while applying is refused', b.status === 409 && b.body.error === 'already_in_progress' && b.body.runId === a.body.run?.id, JSON.stringify(b.body));
    if (a.body.run) { const c = await call(`/runs/${a.body.run.id}/cancel`, {}); step('duplicate: cancel stops it', c.body.run?.status === 'cancelled' || c.body.run?.status === 'submitted', c.body.run?.status); }
    const other = await fetch(API + '/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"test":"auto"}' });
    step('no session: refused', other.status === 401);
  }
} finally {
  const cleanup=await finishTestRuns({db,userId,since:startedAt,call,cloud:bu});
  step('all browsers from this TEST run stopped; account has zero active browsers',cleanup.passed);
  await db.end();
  await new Promise(r => setTimeout(r, 4000));
  const after = (await bu.balance()).totalCreditsBalanceUsd;
  console.log(`Browser Use spend during this run: $${(balanceBefore - after).toFixed(4)} (balance $${Number(after).toFixed(2)})`);
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
