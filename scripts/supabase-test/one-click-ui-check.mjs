// TEST-only UI check of one-click apply on the local TEST website (http://localhost:3100) with the synthetic student:
// sidebar entry, In Progress tab, practice runs (question → Save & Resume → Submitted; CAPTCHA → Open Live Browser →
// student completes the check → Submitted), the Apply button on a real Lever posting (filled, then HELD before submit:
// real employers are never submitted in TEST), and persistence after refresh. Prints statuses only.
import { chromium } from 'playwright-core';
import { readEnvFile, connectTest, TEST_REF } from './test-db.mjs';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';
import { finishTestRuns } from './one-click-cleanup.mjs';
const startedAt=new Date().toISOString();let signedInUser=null,token=null;
process.umask(0o077);

const BASE = 'http://localhost:3100';
const OUT = process.argv.slice(2).find(a => !a.startsWith('--')) ?? '/private/tmp';
const pub = await readEnvFile('.env.frontend-test.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not TEST.'); process.exit(1); }
const cred = await readEnvFile('.env.supabase-test-synthetic.local');
const results = []; const step = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ` — ${d}` : ''}`); };
const db = await connectTest(); const bu = await browserUse({ quiet: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
const card = text => page.locator('article').filter({ hasText: text }).first();
async function studentCompletesCaptcha(runId) {
  const [w] = await db.q('select cloud_id from public.application_run_workers where run_id=$1', [runId]);
  const s = await bu.api('GET', `/browsers/${w.cloud_id}`);
  const v = await (await fetch(new URL('/json/version', s.cdpUrl))).json();
  const b = await chromium.connectOverCDP(v.webSocketDebuggerUrl); const p = b.contexts()[0].pages()[0];
  if(await p.locator('.g-recaptcha').getAttribute('data-sitekey')!=='6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI')throw Error('not_the_google_public_test_key');
  await p.frameLocator('iframe[title="reCAPTCHA"]').locator('#recaptcha-anchor').click({ timeout: 20000 });
  await p.waitForFunction(() => document.querySelector('[name="g-recaptcha-response"]')?.value?.length > 0, null, { timeout: 20000 });
  await b.close();
}
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 30000 });
  const session=await page.evaluate(ref=>JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`)??'null'),TEST_REF);
  signedInUser=session?.user?.id;token=session?.access_token;
  await page.goto(`${BASE}/in-progress`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'In Progress', level: 1 }).waitFor();
  if (!process.argv.includes('--employer-only')) {
  step('sidebar shows "In Progress" for the approved account', await page.getByRole('link', { name: 'In Progress' }).first().isVisible());
  step('authorization recorded as on', await page.getByText('One-click authorization: on').isVisible({ timeout: 15000 }).catch(() => false));
  await page.screenshot({ path: `${OUT}/in-progress-desktop.png`, fullPage: true });

  // Practice: unanswered question → answer in the tab → Save & Resume → Submitted.
  await page.getByRole('button', { name: 'With an unanswered question' }).click();
  const q = card('with an unanswered question');
  await q.getByText('Needs Attention').waitFor({ timeout: 180000 });
  const box = q.getByLabel(/What is one project you are proud of/);
  step('In Progress shows the unanswered question with the employer’s wording', await box.isVisible());
  await page.screenshot({ path: `${OUT}/in-progress-question.png`, fullPage: true });
  await box.fill('A budgeting tool for my club; it saved us hours every week.');
  await q.getByRole('button', { name: 'Save & Resume' }).click();
  await page.locator('article').filter({ hasText: 'with an unanswered question' }).filter({ hasText: 'Submitted' }).first().waitFor({ timeout: 240000 });
  step('Save & Resume finished the application: Submitted', true);

  // Practice: CAPTCHA → Open Live Browser (only action) → student completes it → Submitted, no further prompt.
  await page.getByRole('button', { name: 'With a CAPTCHA' }).click();
  const c = card('with a CAPTCHA');
  await c.getByText('CAPTCHA Required').waitFor({ timeout: 180000 });
  const runId = (await c.getAttribute('id')).replace('run-', '');
  const [{ filled }] = await db.q(`select (progress->>'filled')::int filled from public.application_runs where id=$1`, [runId]);
  step('form filled before asking for the CAPTCHA', filled >= 10, `${filled} fields`);
  await c.getByRole('link', { name: 'Open Live Browser' }).click();
  await page.waitForURL(/\/live-browser\?run=/);
  const frame = page.locator('iframe[title^="Your application browser"]');
  await frame.waitFor({ timeout: 30000 });
  step('Live Browser embeds the provider viewer for this run', new URL(await frame.getAttribute('src')).hostname === 'live.browser-use.com');
  await page.screenshot({ path: `${OUT}/live-browser-captcha.png` });
  await studentCompletesCaptcha(runId);
  await page.getByText('Submitted', { exact: true }).first().waitFor({ timeout: 180000 });
  step('after the CAPTCHA, Aplyvio submitted automatically (Live Browser shows Submitted)', true);
  }

  // Real employer (Lever): Apply button → filled → held before submit (TEST never submits to employers).
  const [job] = await db.q(`select id, company from public.internships where provider='lever' and is_active and is_approved and application_url like 'https://jobs.lever.co/%'
    and not exists (select 1 from public.application_runs r where r.internship_id = internships.id) order by last_verified_at desc nulls last limit 1`);
  await page.goto(`${BASE}/internships?job=${job.id}`, { waitUntil: 'networkidle' });
  // The button belonging to the opened listing (its caption is tied to it), not the first card in the list.
  const button = page.locator(`button[aria-describedby="apply-note-${job.id}"]`).last();
  await button.waitFor({ timeout: 20000 });
  step('Apply button states that one click submits to the employer', /One click submits this application to/.test(await page.locator(`#apply-note-${job.id}`).first().innerText()));
  await page.screenshot({ path: `${OUT}/apply-button.png` });
  await button.click();
  await page.getByText('Applying…').last().waitFor({ timeout: 20000 });
  step('click starts applying with no further prompt', true);
  let row;
  for (let i = 0; i < 80; i++) { [row] = await db.q('select status, error_code, submit_clicks, stage from public.application_runs where internship_id=$1 order by created_at desc limit 1', [job.id]);
    if (!['preparing', 'applying', 'ready_to_resume'].includes(row?.status)) break; await new Promise(r => setTimeout(r, 3000)); }
  step('real employer form processed and NOT submitted', row && row.submit_clicks === 0 && ['needs_attention', 'captcha_required'].includes(row.status), `${row?.status} ${row?.error_code ?? ''} ${row?.stage}`);
  await page.goto(`${BASE}/in-progress`, { waitUntil: 'networkidle' });
  step('after refresh, statuses persist (Submitted results and the employer run)', await page.getByText('Submitted').first().isVisible({ timeout: 15000 }).catch(() => false)
    && await card(job.company).isVisible().catch(() => false));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/in-progress-mobile.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  step('mobile: no horizontal overflow', !overflow);
} catch (e) { step('unexpected error', false, String(e.message).split('\n')[0].slice(0, 200)); await page.screenshot({ path: `${OUT}/one-click-ui-error.png`, fullPage: true }).catch(() => {}); }
finally {
  if(signedInUser&&token){const call=async(path,body)=>{const r=await fetch(`${pub.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/apply${path}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Origin:BASE},body:JSON.stringify(body)});return{status:r.status,body:await r.json().catch(()=>({}))};};
    const c=await finishTestRuns({db,userId:signedInUser,since:startedAt,call,cloud:bu});step('all TEST browsers closed',c.passed);}
  await browser.close();await db.end();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
