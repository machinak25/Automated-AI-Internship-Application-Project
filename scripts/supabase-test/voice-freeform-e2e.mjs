// TEST-ONLY end-to-end for Mode B "Tell Aplyvio About Yourself": real browser mic (fed recorded speech) ->
// deployed voice-onboarding function -> grouped review -> approve/edit/reject -> Supabase persistence.
// Verifies: multi-field + entry extraction, edit, REJECT not saved, no silent résumé-fact overwrite, refresh
// persistence, no legal/eligibility fields, manual mode intact. Restores the synthetic student. Refuses non-TEST.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { readEnvFile, connectTest, TEST_REF } from './test-db.mjs';

const BASE = 'http://localhost:3100';
const pub = await readEnvFile('.env.frontend-test.local');
const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not TEST.'); process.exit(1); }
const ok = []; const step = (n, pass, d = '') => { ok.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ` — ${d}` : ''}`); };

// A 48kHz mono WAV of the bio, fed to Chrome as the fake microphone.
const bio = "I'm studying business at UC Irvine, and I'm really interested in product management and consulting. I led a nonprofit team of ten people and organized several hackathons.";
const aiff = '/tmp/aplyvio-bio-e2e.aiff', wav = '/tmp/aplyvio-bio-e2e.wav';
execFileSync('say', ['-o', aiff, bio]); execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', '-c', '1', aiff, wav]); rmSync(aiff, { force: true });

const db = await connectTest();
const [u] = await db.q('select id from auth.users where lower(email)=lower($1)', [cred.TEST_SYNTHETIC_STUDENT_EMAIL]);
const [before] = await db.q('select school, major from public.profiles where user_id=$1', [u.id]);
const beforeEntryIds = (await db.q('select id from public.profile_entries where user_id=$1', [u.id])).map(r => r.id);
const EDITED_TITLE = 'Led a nonprofit team of 10 (voice test)';

let browser;
try {
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(cred.TEST_SYNTHETIC_STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 30000 });
  await page.goto(`${BASE}/dashboard/questionnaire`, { waitUntil: 'networkidle' });

  step('questionnaire shows "Complete with Voice" for the allowed account', await page.getByRole('button', { name: 'Complete with Voice' }).isVisible());
  // Manual mode still present (sections render alongside voice).
  step('manual questionnaire still works (sections render alongside voice)', await page.getByRole('heading', { name: 'Universal questionnaire' }).isVisible());

  await page.getByRole('button', { name: 'Complete with Voice' }).click();
  await page.getByRole('button', { name: 'Tell Aplyvio about yourself' }).click();
  const sec = page.locator('section[aria-labelledby="freeform-title"]');
  await sec.waitFor({ timeout: 10000 });
  await sec.getByRole('checkbox').first().check(); // consent
  await sec.getByRole('button', { name: 'Start recording' }).click();
  await sec.getByText(/Stop recording/).waitFor({ timeout: 10000 });
  await page.waitForTimeout(6000);
  await sec.getByRole('button', { name: /Stop recording/ }).click();
  await sec.getByText(/Here’s what Aplyvio learned about you/).waitFor({ timeout: 70000 });
  step('real mic recorded, transcribed and organized into a review', true);

  const rowLabels = await sec.locator('label').allInnerTexts();
  const reviewText = rowLabels.join(' | ');
  const fieldsFound = ['School', 'Major'].filter(l => reviewText.includes(l));
  step('multiple profile fields extracted from one free-form answer', fieldsFound.length === 2 && /leadership/i.test(reviewText), `fields: ${fieldsFound.join(',')}`);
  // Scope to the actual suggestion rows (not the on-screen disclaimer, which mentions these words on purpose).
  step('no legal/eligibility fields are ever suggested by voice', !rowLabels.some(t => /authoriz|sponsorship|\bvisa\b|citizen/i.test(t)));

  // Reject School (leave unchecked); accept + edit Major and the Leadership entry.
  const majorRow = sec.locator('label').filter({ hasText: 'Major' }).first();
  await majorRow.getByRole('checkbox').check();
  const leadRow = sec.locator('label').filter({ hasText: /leadership/i }).first();
  await leadRow.getByRole('checkbox').check();
  await leadRow.locator('input:not([type="checkbox"])').first().fill(EDITED_TITLE);
  // School stays unchecked.
  await sec.getByRole('button', { name: /Save selected information/ }).click();
  await sec.getByText(/saved to your profile/i).waitFor({ timeout: 20000 });
  step('saving confirmed selected details', true);

  await page.waitForTimeout(1500);
  const [after] = await db.q('select school, major from public.profiles where user_id=$1', [u.id]);
  const newEntries = await db.q('select title, entry_type from public.profile_entries where user_id=$1 and id <> all($2::uuid[])', [u.id, beforeEntryIds]);
  step('rejected suggestion not saved AND résumé fact not overwritten (school unchanged)', after.school === before.school, `school=${JSON.stringify(after.school)}`);
  step('accepted field saved to Supabase (major updated)', after.major === 'business', `major=${JSON.stringify(after.major)}`);
  step('accepted + edited experience entry saved to profile_entries', newEntries.some(e => e.title === EDITED_TITLE && e.entry_type === 'leadership'), JSON.stringify(newEntries));

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const [persisted] = await db.q('select major from public.profiles where user_id=$1', [u.id]);
  const stillThere = (await db.q('select count(*)::int n from public.profile_entries where user_id=$1 and title=$2', [u.id, EDITED_TITLE]))[0].n;
  step('saved information persists after refresh', persisted.major === 'business' && stillThere === 1);
} catch (e) {
  step('unexpected error', false, String(e.message).split('\n')[0].slice(0, 200));
} finally {
  if (browser) await browser.close();
  rmSync(wav, { force: true });
  // Restore the synthetic student exactly: original major, delete the test entry; school was never changed.
  await db.q('update public.profiles set major=$2, updated_at=now() where user_id=$1', [u.id, before.major]);
  await db.q('delete from public.profile_entries where user_id=$1 and id <> all($2::uuid[])', [u.id, beforeEntryIds]);
  const [r] = await db.q('select school, major from public.profiles where user_id=$1', [u.id]);
  const n = (await db.q('select count(*)::int n from public.profile_entries where user_id=$1', [u.id]))[0].n;
  console.log(`restored: ${JSON.stringify(r)} entries=${n}`);
  await db.end();
}
console.log(`\n${ok.filter(Boolean).length}/${ok.length} checks passed`);
process.exit(ok.every(Boolean) ? 0 : 1);
