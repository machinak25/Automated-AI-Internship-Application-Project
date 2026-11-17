// End-to-end engine test on the synthetic question-bank form in LOCAL headless Chrome
// (temporary profile; no Browser Use cost, no network: the form is served through Playwright routing).
// Skipped when Chrome isn't installed. Set CHROME_PATH to use another Chromium binary.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { runForm } from '../run-form.mjs';
import { fixtureServer, FIXTURE_URL } from '../fixture-server.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../../autofill/synthetic-applyra-student.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const target = { provider: 'fixture', company: 'Example Company', title: 'Question bank', url: FIXTURE_URL, location: 'Boston, MA' };
const byIntent = r => Object.fromEntries(r.rows.map(row => [row.intent, row]));

test('fixture form: fills saved answers, proposes legal ones, flags the rest, blocks autosave/upload, never submits',
  { skip: existsSync(CHROME) ? false : 'Chrome not installed', timeout: 120_000 }, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const context = await browser.newContext();
      const fx = await fixtureServer();

      const r = await runForm(context, target, { student, session: syntheticSession(), local: fx.local });
      assert.equal(r.stoppedBecause, undefined, r.stoppedBecause);
      const rows = byIntent(r);
      for (const intent of ['firstName', 'lastName', 'preferredName', 'email', 'phone', 'location', 'school', 'degree', 'major',
        'graduationMonth', 'graduationYear', 'startDate', 'endDate', 'relocation', 'languages', 'skills', 'linkedin', 'github']) {
        assert.equal(rows[intent]?.status, 'filled', `${intent}: ${JSON.stringify(rows[intent])}`);
      }
      assert.equal(rows.school.value, 'Example State University - Main Campus', 'async school search');
      assert.equal(rows.location.value, 'Boston, MA, USA', 'picked a suggestion; free text would be cleared');
      assert.equal(rows.startDate.value, 'June 1, 2027'); assert.equal(rows.startDate.note, 'picked in calendar');
      assert.equal(rows.endDate.value, 'August 20, 2027'); assert.equal(rows.endDate.note, 'native date input');
      assert.equal(rows.portfolio.status, 'cleared', 'end-of-form check catches values wiped by employer JS');
      assert.deepEqual([rows.workAuthorization.status, rows.workAuthorization.proposedAnswer], ['needs_confirmation', 'Yes']);
      assert.deepEqual([rows.sponsorship.status, rows.sponsorship.proposedAnswer], ['needs_confirmation', 'No']);
      assert.deepEqual([rows.citizenship.status, rows.citizenship.proposedAnswer], ['needs_confirmation', 'U.S. citizen']);
      assert.equal(rows.howHeard.status, 'needs_confirmation', 'Applyra is not listed and "Job board" is ambiguous');
      assert.equal(rows.eeo.status, 'not_auto_answered'); assert.equal(rows.essay.status, 'needs_ai_draft');
      assert.equal(rows.consent.status, 'needs_decision');
      // No résumé-sharing authorization in this session: the résumé is never attached, so it is never uploaded.
      assert.equal(rows.resume.status, 'needs_authorization');
      assert.equal(r.requiredStillUnanswered.length, 7, r.requiredStillUnanswered.join(' | '));
      assert.ok(r.blockedTraffic.some(t => t.endsWith('/autosave')), 'autosave blocked');
      assert.ok(!r.blockedTraffic.some(t => t.endsWith('/upload')), 'no upload was even attempted');
      assert.equal(r.stillOnForm, true); assert.equal(r.submitted, false);

      // After the student confirms U.S. work authorization and sponsorship for this application only.
      const confirmed = syntheticSession({ confirmations: { 'workAuthorization:US': { answer: true }, 'sponsorship:US': { answer: false } } });
      const c = byIntent(await runForm(context, target, { student, session: confirmed, local: fx.local }));
      assert.deepEqual([c.workAuthorization.status, c.workAuthorization.value], ['filled', 'Yes']);
      assert.deepEqual([c.sponsorship.status, c.sponsorship.value], ['filled', 'No']);
      assert.equal(c.citizenship.status, 'needs_confirmation', 'work authorization never answers citizenship');
      const noExport = byIntent(await runForm(context, target, { student: { ...student, exportControl: null }, session: confirmed, local: fx.local }));
      assert.equal(noExport.citizenship.status, 'needs_input', 'without a saved export-control answer, nothing is inferred');

      assert.deepEqual(fx.received, [], 'no POST ever reached the form server');
    } finally { await browser.close(); }
  });
