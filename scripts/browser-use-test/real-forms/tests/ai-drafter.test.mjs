// Offline tests for AI drafting (a fake Luna client; no API calls, no cost).
//   node --test scripts/browser-use-test/real-forms/tests/
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { aiAllowed, approveDraft, checkGrounding, draftAnswer, verifiedFacts } from '../ai-drafter.mjs';
import { matchQuestion } from '../question-matcher.mjs';
import { runForm } from '../run-form.mjs';
import { replicaServer, replicaTarget } from '../replica.mjs';
import { TARGETS } from './real-form-questions.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student, syntheticSession } from '../../autofill/synthetic-applyra-student.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const job = TARGETS.lever;

/** Fake Luna client. `make(facts)` builds the structured reply from the facts it was given. */
function fakeClient(make) {
  const calls = [];
  return { calls, model: 'gpt-6-luna', async structured(req) {
    calls.push(req);
    const facts = JSON.parse(req.input).FACTS;
    return { data: make(facts), model: 'gpt-6-luna', usage: { input_tokens: 500, output_tokens: 120 }, costUsd: 0.00011 };
  } };
}
const grounded = facts => {
  const project = facts.find(f => /Campus Events Finder/.test(f.text));
  return { status: 'draft', draft: 'I built Campus Events Finder, a React app with a Python and SQL backend that about 300 students used.',
    claims: [{ text: 'Built Campus Events Finder used by about 300 students', fact_ids: [project.id] }], supporting_fact_ids: [project.id],
    missing_information: [], job_requirements_not_supported: [] };
};

test('legal, consent, demographic and pay questions never reach AI', async () => {
  const client = fakeClient(grounded);
  for (const q of ['Are you legally authorized to work in the United States?', 'Will you require visa sponsorship?', 'Are you a U.S. citizen?',
    'I consent to receive text messages', 'Gender', 'Are you Hispanic/Latino?', 'What are your salary expectations?', 'Veteran status']) {
    assert.equal(aiAllowed(q), false, q);
    await assert.rejects(draftAnswer(client, { question: q, job, student }), /never used/);
  }
  assert.equal(client.calls.length, 0);
  assert.equal(aiAllowed('What is the most impressive thing you have ever accomplished?'), true);
});

test('AI only sees verified, non-sensitive facts the student entered', () => {
  const text = verifiedFacts(student).map(f => f.text).join('\n');
  for (const secret of [student.profile.contact_email, student.profile.phone, 'authorized', 'sponsorship', 'citizen', 'decline', 'not_veteran', 'USD', 'per hour', 'stipend', 'Boston, MA']) {
    assert.ok(!text.includes(secret), `facts must not include "${secret}"`);
  }
  assert.match(text, /Campus Events Finder/); assert.match(text, /Career goals/); assert.match(text, /Computer Science/);
  assert.ok(!/Jordan Rivera/.test(text), 'name only for cover letters');
  assert.match(verifiedFacts(student, { includeName: true })[0].text, /Jordan Rivera/);
  const declined = { ...student, preferences: { ...student.preferences, declined_fields: ['career_goals'] } };
  assert.ok(!verifiedFacts(declined).some(f => /Career goals/.test(f.text)), 'declined answers are never shared');
});

test('grounded drafts require approval; invented details and unknown facts are rejected; thin profiles ask the student', async () => {
  const ok = await draftAnswer(fakeClient(grounded), { question: 'Tell us about a project you are proud of.', job, student });
  assert.equal(ok.status, 'requires_student_approval'); assert.equal(ok.requires_student_approval, true);
  assert.match(ok.supportingFacts[0].text, /Campus Events Finder/);

  const invented = await draftAnswer(fakeClient(f => ({ ...grounded(f), draft: 'I led a team of 12 engineers at Google.' })), { question: 'Tell us about yourself.', job, student });
  assert.equal(invented.status, 'needs_student_input'); assert.equal(invented.draft, '');
  assert.match(invented.grounding.problems.join(' '), /12/);
  assert.match(invented.grounding.warnings.join(' '), /Google/);

  const badId = await draftAnswer(fakeClient(f => ({ ...grounded(f), supporting_fact_ids: ['F99'] })), { question: 'Tell us about yourself.', job, student });
  assert.equal(badId.status, 'needs_student_input');

  const thin = await draftAnswer(fakeClient(() => ({ status: 'insufficient_information', draft: '', claims: [], supporting_fact_ids: [],
    missing_information: ['Describe any RF or antenna experience'], job_requirements_not_supported: ['Electromagnetics'] })), { question: 'Describe your antenna design experience.', job, student });
  assert.deepEqual([thin.status, thin.missingInformation], ['needs_student_input', ['Describe any RF or antenna experience']]);

  const empty = fakeClient(grounded);
  const bare = { ...student, entries: [], preferences: {}, questionnaire: { declined_questions: [] }, profile: { ...student.profile, school: null } };
  const none = await draftAnswer(empty, { question: 'Why do you want this internship?', job, student: bare });
  assert.equal(none.status, 'needs_student_input'); assert.equal(empty.calls.length, 0, 'no API call without facts');
  assert.equal(checkGrounding({ status: 'draft', draft: 'Dear [Company],', claims: [{ text: 'x', fact_ids: ['F1'] }], supporting_fact_ids: ['F1'] },
    verifiedFacts(student), { question: 'q', job }).passed, false, 'placeholders rejected');
});

test('an approved draft is saved for this employer only and then entered by the matcher', async () => {
  const q = 'ADDITIONAL INFORMATION';
  const d = await draftAnswer(fakeClient(grounded), { question: q, job, student });
  const ctx = { employer: job.company, jobCountry: 'FR', facts: {} };
  assert.equal(matchQuestion({ kind: 'textarea', label: q }, student, ctx).policy, 'ai_draft', 'before approval');
  const entry = approveDraft(d, { employer: job.company, jobTitle: job.title });
  assert.deepEqual([entry.scope, entry.scope_value, entry.provenance], ['employer', 'Palantir Technologies', 'ai_draft_approved']);
  const approved = { ...student, answerLibrary: [...student.answerLibrary, entry] };
  const after = matchQuestion({ kind: 'textarea', label: q }, approved, ctx);
  assert.deepEqual([after.policy, after.value], ['auto', d.draft]);
  assert.equal(matchQuestion({ kind: 'textarea', label: q }, approved, { ...ctx, employer: 'Other Corp' }).policy, 'ai_draft', 'not reused for another employer');
  assert.equal(approveDraft(d, { employer: job.company, jobTitle: job.title, editedText: 'My own words.' }).provenance, 'ai_draft_edited');
  await assert.rejects(async () => approveDraft({ ...d, draft: '' }, { employer: 'x', jobTitle: 'y' }), /student's own answer/);
});

test('replicas: drafts wait for approval and are never typed in; after approval they are entered',
  { skip: existsSync(CHROME) ? false : 'Chrome not installed', timeout: 180_000 }, async () => {
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    const server = replicaServer();
    try {
      const context = await browser.newContext();
      const asked = [];
      const client = fakeClient(grounded);
      const drafter = args => { asked.push(args.question); return draftAnswer(client, { ...args, student }); };
      const approvals = [];
      for (const provider of ['greenhouse', 'lever']) {
        const r = await runForm(context, replicaTarget(provider), { student, session: syntheticSession(), local: server.local, drafter });
        for (const row of r.rows.filter(x => x.aiDraft)) {
          assert.equal(row.status, 'awaiting_approval'); assert.equal(row.value, undefined, 'nothing entered');
          approvals.push(approveDraft(row.aiDraft, { employer: TARGETS[provider].company, jobTitle: TARGETS[provider].title }));
        }
        assert.equal(r.reviewItems.filter(i => i.aiDraft).length, r.rows.filter(x => x.aiDraft).length, 'drafts appear in the checklist');
      }
      assert.deepEqual(asked.map(q => q.slice(0, 22)), ['Attach Cover Letter co', 'ADDITIONAL INFORMATION'], 'only the writing questions went to AI');
      // Phase 2: with the approvals saved in the answer library, the same forms are filled.
      const approved = { ...student, answerLibrary: [...student.answerLibrary, ...approvals] };
      const gh = await runForm(context, replicaTarget('greenhouse'), { student: approved, session: syntheticSession(), local: server.local, drafter });
      const lv = await runForm(context, replicaTarget('lever'), { student: approved, session: syntheticSession(), local: server.local, drafter });
      const cover = gh.rows.find(x => x.intent === 'coverLetter');
      assert.equal(cover.status, 'cleared', 'cover letter attached as a PDF; the Greenhouse-style upload is blocked by the test guard so the page drops it');
      assert.equal(lv.rows.find(x => x.question === 'ADDITIONAL INFORMATION').status, 'filled');
      assert.equal(asked.length, 2, 'no new AI calls once answers are approved');
      assert.deepEqual(server.received, []);
    } finally { await browser.close(); }
  });
