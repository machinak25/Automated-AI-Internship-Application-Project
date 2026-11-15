// Runs the Applyra autofill engine with the SYNTHETIC student in ONE Browser Use cloud browser:
// first the local question-bank fixture, then each real Greenhouse / Lever / Ashby form.
// Never submits. Safety layers:
//   * No submit-like control is ever clicked; Enter is never pressed.
//   * Network guard (guard.mjs): reads only; form posts, résumé uploads/parsing, autosave and
//     beacons are blocked and reported, so nothing reaches an employer.
//   * Browser Use CAPTCHA solving is OFF; anti-bot/CAPTCHA/login pages are recorded, never bypassed.
//   * Legal/eligibility answers are proposed only; no confirmations are given in this run.
//   * The cloud browser is always stopped through the Browser Use API.
//
//   node scripts/browser-use-test/real-forms/run-real-forms.mjs --forms FORMS.json --out-dir DIR [--no-fixture]
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { browserUse } from '../browser-use-api.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../autofill/synthetic-applyra-student.mjs';
import { runForm } from './run-form.mjs';
import { fixtureServer, FIXTURE_URL } from './fixture-server.mjs';

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const outDir = arg('out-dir');
const forms = arg('forms') ? JSON.parse(await readFile(arg('forms'), 'utf8')) : {};
const targets = [
  ...(process.argv.includes('--no-fixture') ? [] : [{ provider: 'fixture', company: 'Example Company (synthetic test form)', title: 'Question bank', url: FIXTURE_URL, location: 'Boston, MA', fixture: true }]),
  ...Object.entries(forms).map(([provider, f]) => ({ provider, ...f })),
];
const fx = await fixtureServer();

const bu = await browserUse();
let session = null; let browser = null;
async function closeAll() { try { await browser?.close(); } catch {} browser = null; await bu.stop(session); }
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await closeAll(); process.exit(130); });

const results = [];
const started = Date.now();
let balanceBefore = null;
try {
  balanceBefore = await bu.balance();
  session = await bu.start({ timeout: 8, solveCaptchas: false });
  bu.log(`Browser started: session ${session.id}.`);
  browser = await chromium.connectOverCDP(session.cdpUrl, { timeout: 30_000 });
  const context = browser.contexts()[0] ?? await browser.newContext();
  for (const target of targets) {
    bu.log(`--- ${target.provider}: ${target.company} - ${target.title}`);
    // Synthetic session: permission granted for this test only; no confirmations or consent decisions.
    results.push(await runForm(context, target, { student, session: syntheticSession(), local: target.fixture ? fx.local : null,
      screenshot: outDir ? `${outDir}/autofill-${target.provider}.png` : null }));
  }
} catch (error) {
  const msg = session?.cdpUrl ? error.message.split(session.cdpUrl).join('[cdp-url]') : error.message;
  console.error(bu.redact(`Run error: ${msg}`));
} finally {
  await closeAll();
}

const ICON = { filled: 'OK  ', filled_review: 'OK? ', needs_confirmation: 'CONF', needs_decision: 'DECI', needs_input: 'ASK ',
  needs_ai_draft: 'AI? ', not_auto_answered: 'NEVR', failed: 'FAIL', cleared: 'CLRD', skipped: 'skip' };
for (const r of results) {
  bu.log(`\n===== ${r.form.provider.toUpperCase()}: ${r.form.company} - ${r.form.title} (job country: ${r.form.jobCountry ?? 'unknown'})`);
  if (r.stoppedBecause) bu.log(`  STOPPED: ${r.stoppedBecause}`);
  for (const row of r.rows || []) {
    bu.log(`  ${ICON[row.status]} ${row.required ? 'req' : '   '}${row.requiredUnanswered ? '!' : ' '} ${row.question.slice(0, 64).padEnd(64)} ${
      ['filled', 'filled_review'].includes(row.status) ? `= ${row.value}${row.note ? ` (${row.note})` : ''}` : row.proposedAnswer !== undefined ? `proposed "${row.proposedAnswer}" from ${row.source}` : `- ${row.reason}`}`);
  }
  bu.log(`  counts: ${JSON.stringify(r.counts)}`);
  bu.log(`  not submitted: ${r.stillOnForm}; blocked outgoing traffic (${r.blockedTraffic.length} kinds): ${r.blockedTraffic.join(' | ') || 'none'}`);
  for (const n of r.notes || []) bu.log(`  note: ${n}`);
}
bu.log(`\nFixture POSTs that reached the local server: ${fx.received.length} (must be 0)`);
if (outDir) await writeFile(`${outDir}/autofill-checklists.json`, JSON.stringify(results.map(c => ({ ...c, rows: undefined })), null, 2) + '\n');

if (session) {
  try {
    const c = await bu.finalCost(session);
    bu.log(`Session ${c.status}. Session cost: browser $${c.browserCost}, proxy $${c.proxyCost}, total $${c.total}.`);
    const after = await bu.balance();
    if (balanceBefore) bu.log(`Account credits: $${balanceBefore.totalCreditsBalanceUsd} before, $${after.totalCreditsBalanceUsd} now. Active sessions: ${after.activeSessionCount}.`);
  } catch (error) { console.error(bu.redact(`Cost lookup failed: ${error.message}`)); }
}
bu.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)} s.`);
