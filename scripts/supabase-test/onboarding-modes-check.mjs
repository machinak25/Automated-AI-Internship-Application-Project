// TEST-ONLY, no paid calls: verify the redesigned onboarding offers both voice modes and that free-form renders,
// and that returning students skip answered questions. Prepares and restores the synthetic student. Refuses non-TEST.
import { chromium } from 'playwright-core';
import { readEnvFile, connectTest, TEST_REF } from './test-db.mjs';
const BASE = 'http://localhost:3100';
const pub = await readEnvFile('.env.frontend-test.local'); const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not TEST.'); process.exit(1); }
const ok = []; const step = (n, p, d = '') => { ok.push(p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? ` — ${d}` : ''}`); };
const db = await connectTest();
const [u] = await db.q('select id from auth.users where lower(email)=lower($1)', [cred.TEST_SYNTHETIC_STUDENT_EMAIL]);
const [before] = await db.q('select city, onboarding_completed_at, onboarding_step from public.profiles where user_id=$1', [u.id]);
await db.q("update public.profiles set city=null, onboarding_completed_at=null, onboarding_step=6, updated_at=now() where user_id=$1", [u.id]);
let browser;
try {
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 850 } })).newPage(); // mobile width
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 30000 });
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });

  step('onboarding offers both voice modes', await page.getByRole('button', { name: /Guide me through questions/ }).isVisible()
    && await page.getByRole('button', { name: /Let me tell you about myself/ }).isVisible());
  // Guided mode is default and shows the next unanswered question (city) with progress + Type instead + Skip.
  step('guided mode shows the unanswered question with progress and Type instead', await page.getByRole('heading', { name: /which city do you currently live in/i }).isVisible()
    && await page.getByText(/Question \d+ of \d+/).isVisible() && await page.getByRole('button', { name: /Type instead|Answer by voice/ }).first().isVisible());
  // Switch to free-form.
  await page.getByRole('button', { name: /Let me tell you about myself/ }).click();
  step('free-form "Tell Aplyvio about yourself" available in onboarding', await page.getByRole('heading', { name: /Tell Aplyvio about yourself/i }).isVisible());
  step('mic does not auto-start (consent + explicit start required)', !(await page.getByRole('button', { name: /Stop recording/ }).isVisible().catch(() => false)));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  step('mobile width: no horizontal overflow', !overflow);
} catch (e) { step('unexpected error', false, String(e.message).split('\n')[0].slice(0, 160)); }
finally {
  if (browser) await browser.close();
  await db.q('update public.profiles set city=$2, onboarding_completed_at=$3, onboarding_step=$4, updated_at=now() where user_id=$1', [u.id, before.city, before.onboarding_completed_at, before.onboarding_step]);
  console.log('restored synthetic student');
  await db.end();
}
console.log(`\n${ok.filter(Boolean).length}/${ok.length} checks passed`);
process.exit(ok.every(Boolean) ? 0 : 1);
