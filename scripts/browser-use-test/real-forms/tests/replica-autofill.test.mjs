// TESTED coverage: the engine fills local replicas of the 24 previously unanswered questions in
// LOCAL headless Chrome (temporary profile, no network, no Browser Use cost), in scenario A (saved
// data only) and B (after the per-application checklist). Skipped when Chrome isn't installed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { runForm } from '../run-form.mjs';
import { replicaServer, replicaTarget } from '../replica.mjs';
import { completedSession, expectedOutcome } from './coverage.mjs';
import { REAL_FORM_QUESTIONS } from './real-form-questions.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../../autofill/synthetic-applyra-student.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ANSWERED = ['filled', 'filled_review'];

test('replicas of the 24 previously unanswered questions: tested outcomes match expected, nothing leaves the browser',
  { skip: existsSync(CHROME) ? false : 'Chrome not installed', timeout: 180_000 }, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const server = replicaServer();
    const tested = { A: [], B: [] };
    try {
      const context = await browser.newContext();
      for (const provider of ['greenhouse', 'lever', 'ashby']) {
        for (const scenario of ['A', 'B']) {
          const session = scenario === 'A' ? syntheticSession() : completedSession(provider);
          const r = await runForm(context, replicaTarget(provider), { student, session, local: server.local });
          assert.equal(r.stoppedBecause, undefined, r.stoppedBecause);
          assert.equal(r.stillOnForm, true); assert.equal(r.submitted, false);
          const questions = REAL_FORM_QUESTIONS.filter(q => q.provider === provider && q.previouslyUnanswered);
          assert.equal(r.rows.length, questions.length, `${provider}: every replica question was found`);
          r.rows.forEach((row, i) => {
            const expected = expectedOutcome(questions[i], student, session).status;
            // These sessions don't authorize résumé sharing, so the résumé is never attached (or uploaded).
            const want = questions[i].name === 'resume' && provider === 'greenhouse' ? 'needs_authorization' : expected;
            assert.equal(row.status, want, `${provider} ${scenario}: ${row.question} -> ${JSON.stringify(row)}`);
            tested[scenario].push(row.status);
          });
          if (r.rows.some(row => ANSWERED.includes(row.status))) assert.ok(r.blockedTraffic.some(t => t.endsWith('/autosave')), 'autosave blocked');
        }
      }
      // A form opened without the student's permission is never loaded.
      const before = server.received.length;
      const denied = await runForm(context, replicaTarget('ashby'), { student, session: syntheticSession({ autofillPermissionAt: null }), local: server.local });
      assert.match(denied.stoppedBecause, /permission/); assert.equal(denied.rows.length, 0);
      assert.equal(server.received.length, before);
    } finally { await browser.close(); }

    assert.deepEqual(server.received, [], 'no POST (autosave, upload, submit) ever reached the replica server');
    const summary = s => ({ answered: tested[s].filter(x => ANSWERED.includes(x)).length, of: tested[s].length,
      byStatus: tested[s].reduce((m, x) => ({ ...m, [x]: (m[x] || 0) + 1 }), {}) });
    console.log('TESTED coverage of the 24, scenario A:', JSON.stringify(summary('A')));
    console.log('TESTED coverage of the 24, scenario B:', JSON.stringify(summary('B')));
    assert.equal(summary('A').answered, 9); assert.equal(summary('B').answered, 19);
  });
