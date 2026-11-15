// EXPECTED coverage of the 51 real Greenhouse / Lever / Ashby questions with the synthetic student.
// A = saved Applyra data only (the student allowed autofill and said they found the job on Applyra).
// B = after the student completes the per-application checklist (confirmations, consent decisions,
//     permission to share voluntary disclosures).
//   node --test scripts/browser-use-test/real-forms/tests/
import assert from 'node:assert/strict';
import test from 'node:test';
import { REAL_FORM_QUESTIONS } from './real-form-questions.mjs';
import { expectedOutcome, completedSession } from './coverage.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../../autofill/synthetic-applyra-student.mjs';

const ANSWERED = ['filled', 'filled_review'];
const outcomes = scenario => REAL_FORM_QUESTIONS.map(q => ({ q, ...expectedOutcome(q, student, scenario === 'A' ? syntheticSession() : completedSession(q.provider)) }));

// The 24 previously unanswered questions: [question start, scenario A status, scenario B status]
const EXPECTED = [
  ['Attach|resume', 'filled', 'filled'],
  ['Attach|cover_letter', 'needs_ai_draft', 'needs_ai_draft'],
  ['Astranis complies with U.S. Government', 'needs_confirmation', 'filled'],
  ['What is the most impressive thing', 'filled', 'filled'],
  ['Please confirm the season', 'filled', 'filled'],
  ['When do you plan on ending', 'filled', 'filled'],
  ['At Astranis, we value in-person', 'needs_confirmation', 'filled'],
  ['How did you hear about Astranis', 'filled', 'filled'],
  ['Select YES to receive quick text messages', 'needs_decision', 'filled'],
  ['Gender', 'not_auto_answered', 'filled'],
  ['Are you Hispanic/Latino?', 'not_auto_answered', 'not_auto_answered'],
  ['Veteran Status', 'not_auto_answered', 'filled'],
  ['Current company', 'filled', 'filled'],
  ['Name Pronunciation', 'filled', 'filled'],
  ['Are you legally authorized to work in the country', 'needs_confirmation', 'filled'],
  ['Will you now or in the future require sponsorship', 'needs_confirmation', 'filled'],
  ['Please tell us how you heard', 'needs_confirmation', 'filled'],
  ['As part of our interview process, we may use AI notetakers', 'needs_decision', 'filled'],
  ['ADDITIONAL INFORMATION', 'needs_ai_draft', 'needs_ai_draft'],
  ['Palantir Technologies has my consent', 'needs_decision', 'filled'],
  ['Autofill from resume', 'not_auto_answered', 'not_auto_answered'],
  ['End Date of Internship', 'filled', 'filled'],
  ['Please state part-time, full-time', 'filled', 'filled'],
  ['What are you expecting for your internship stipend', 'filled_review', 'filled_review'],
];
const find = (rows, key) => {
  const [text, name] = key.split('|');
  const hits = rows.filter(r => r.q.previouslyUnanswered && (r.q.label || r.q.context).startsWith(text) && (!name || r.q.name === name));
  assert.equal(hits.length, 1, `exactly one question for "${key}"`);
  return hits[0];
};

test('each of the 24 previously unanswered questions has the expected outcome (A: saved data, B: after the checklist)', () => {
  const a = outcomes('A'); const b = outcomes('B');
  for (const [key, sa, sb] of EXPECTED) {
    assert.equal(find(a, key).status, sa, `A: ${key} -> ${JSON.stringify(find(a, key))}`);
    assert.equal(find(b, key).status, sb, `B: ${key} -> ${JSON.stringify(find(b, key))}`);
  }
  assert.equal(EXPECTED.length, 24);
  assert.equal(REAL_FORM_QUESTIONS.filter(q => q.previouslyUnanswered).length, 24);
});

test('legal and consent answers come only from the student: proposals in A, the student\'s own choice in B', () => {
  const a = outcomes('A'); const b = outcomes('B');
  assert.equal(find(a, 'Astranis complies with U.S. Government').proposal, 'U.S. citizen');
  assert.equal(find(b, 'Astranis complies with U.S. Government').answer, 'I am a U.S. Citizen.');
  assert.equal(find(a, 'Are you legally authorized to work in the country').proposal, 'No', 'proposed from the saved France answer');
  assert.equal(find(a, 'Please tell us how you heard').proposal, 'Other', 'Applyra is not listed and "Job Board" is ambiguous');
  assert.equal(find(b, 'Select YES to receive quick text messages').answer, 'No');
  assert.equal(find(b, 'Palantir Technologies has my consent').answer, 'left unchecked');
  assert.equal(find(b, 'Gender').answer, 'Decline To Self Identify');
  // Saved ethnicity is blank: the Hispanic/Latino question is never inferred, even with permission to share.
  assert.equal(find(b, 'Are you Hispanic/Latino?').status, 'not_auto_answered');
});

test('coverage totals across all 51 questions', () => {
  const summary = scenario => {
    const rows = outcomes(scenario);
    const count = (filter, statuses) => rows.filter(r => filter(r.q) && statuses.includes(r.status)).length;
    const all = () => true; const prevOnly = q => q.previouslyUnanswered;
    return {
      answered51: count(all, ANSWERED), answered24: count(prevOnly, ANSWERED),
      confirm: count(all, ['needs_confirmation']), decision: count(all, ['needs_decision']),
      aiDraft: count(all, ['needs_ai_draft']), notAuto: count(all, ['not_auto_answered']), input: count(all, ['needs_input']),
      failed: count(all, ['failed', 'cleared']),
    };
  };
  const a = summary('A'); const b = summary('B');
  console.log('EXPECTED coverage A (saved data only):', JSON.stringify(a));
  console.log('EXPECTED coverage B (after per-application checklist):', JSON.stringify(b));
  assert.deepEqual(a, { answered51: 37, answered24: 10, confirm: 5, decision: 3, aiDraft: 2, notAuto: 4, input: 0, failed: 0 });
  assert.deepEqual(b, { answered51: 47, answered24: 20, confirm: 0, decision: 0, aiDraft: 2, notAuto: 2, input: 0, failed: 0 });
});
