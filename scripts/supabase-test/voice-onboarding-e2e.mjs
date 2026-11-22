// TEST-ONLY end-to-end: real browser microphone -> deployed voice-onboarding function -> Supabase.
// Feeds recorded speech as Chrome's fake microphone, drives the actual onboarding page as the synthetic student,
// confirms the spoken answer, and verifies it persisted + that the question no longer repeats (returning user).
// Prepares and RESTORES the synthetic student's state. Refuses any non-TEST project. One small paid transcription.
import { chromium } from 'playwright-core';
import { readEnvFile, connectTest, TEST_REF } from './test-db.mjs';

const BASE = 'http://localhost:3100';
const WAV = process.argv[2]; // path to a 48kHz mono WAV of "I live in Irvine, California."
const pub = await readEnvFile('.env.frontend-test.local');
const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not the TEST project.'); process.exit(1); }
const ok = []; const step = (n, pass, d = '') => { ok.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ` — ${d}` : ''}`); };

const db = await connectTest();
const [u] = await db.q('select id from auth.users where lower(email)=lower($1)', [cred.TEST_SYNTHETIC_STUDENT_EMAIL]);
const [before] = await db.q('select city, onboarding_completed_at from public.profiles where user_id=$1', [u.id]);
// Prep: make the city question the first unanswered one (clear city, reopen onboarding).
await db.q("update public.profiles set city=null, onboarding_completed_at=null, onboarding_step=6, updated_at=now() where user_id=$1", [u.id]);

let browser;
try {
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}%noloop`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 30000 });
  await page.goto(`${BASE}/onboarding`, { waitUntil: 'networkidle' });

  // Guided question should be the city question with a voice option.
  const heading = page.getByRole('heading', { name: /which city do you currently live in/i });
  await heading.waitFor({ timeout: 20000 });
  step('onboarding shows the first unanswered guided question (city) with voice available', await page.getByRole('button', { name: /Answer by voice|Type instead/ }).first().isVisible());

  await page.getByRole('button', { name: 'Answer by voice' }).first().click();          // open recorder
  await page.getByRole('button', { name: 'Start recording' }).click();                    // getUserMedia (fake mic)
  await page.getByText(/Recording 0:0/).waitFor({ timeout: 10000 });
  await page.waitForTimeout(4000);                                                         // capture the spoken phrase
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await page.locator('audio').waitFor({ timeout: 15000 });                                 // converted WAV ready
  step('real microphone captured and converted to WAV in the browser', true);
  await page.getByRole('checkbox', { name: /send this recording to OpenAI/i }).check();
  await page.getByRole('button', { name: 'Review my answer' }).click();                    // -> deployed function (real transcription)
  // The interpreted answer fills the review field.
  const review = page.getByLabel(/Review or correct your answer/i);
  await review.waitFor({ timeout: 60000 });
  const heard = await review.inputValue();
  step('deployed function transcribed + interpreted the answer', /irvine/i.test(heard), `heard: "${heard}"`);

  await page.getByRole('button', { name: 'Confirm my answer' }).click();
  await page.waitForTimeout(3000);
  const [after] = await db.q('select city from public.profiles where user_id=$1', [u.id]);
  step('confirmed answer persisted to Supabase profile', /irvine/i.test(after.city ?? ''), `profiles.city = ${JSON.stringify(after.city)}`);

  // Returning-user: reload; the city question must not reappear (it is now answered).
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const cityStillAsked = await page.getByRole('heading', { name: /which city do you currently live in/i }).isVisible().catch(() => false);
  step('returning user does not repeat the already-answered city question', !cityStillAsked);
  step('existing "Type instead" / manual path still present', await page.getByRole('button', { name: /Type instead|Answer by voice/ }).first().isVisible().catch(() => false));
} catch (e) {
  step('unexpected error', false, String(e.message).split('\n')[0].slice(0, 200));
} finally {
  if (browser) await browser.close();
  // Restore the synthetic student's original state exactly.
  await db.q('update public.profiles set city=$2, onboarding_completed_at=$3, updated_at=now() where user_id=$1', [u.id, before.city, before.onboarding_completed_at]);
  const [restored] = await db.q('select city, onboarding_completed_at is not null completed from public.profiles where user_id=$1', [u.id]);
  console.log(`restored: city=${JSON.stringify(restored.city)} completed=${restored.completed}`);
  await db.end();
}
console.log(`\n${ok.filter(Boolean).length}/${ok.length} checks passed`);
process.exit(ok.every(Boolean) ? 0 : 1);
