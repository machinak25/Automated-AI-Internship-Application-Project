// Durable consent records, AI-processing consent, saved-answer preview, quotas and recovery of
// interrupted attempts. Service-level tests with test doubles: no network, credentials or paid calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, A, B, JOB, RESUME, fields } from './support.mjs';
import { CONSENT } from '../service.mjs';
import { resolveForSession } from '../questions.mjs';

const rejects = (call, code) => assert.rejects(call, e => e.code === code);
const AUTH = { accept: true, version: 'autofill-transmit-v1' };
async function ready(t) { const c = await t.service.create(t.user, { internshipId: JOB }); await t.service.inspect(t.user, c.id); await t.service.idle(); return t.service.get(t.user, c.id); }
async function approveRequired(t, s) {
  for (const q of s.questions.filter(q => q.required && q.policy !== 'auto' && q.kind !== 'file')) {
    await t.service.answer(t.user, s.id, { questionId: q.id, value: q.kind === 'select' ? 'No' : 'I wrote Python scripts for a fictional test.' });
  }
  return t.service.get(t.user, s.id);
}

test('AI-processing consent is recorded durably before anything is sent to OpenAI; no record, no AI call', async () => {
  const t = await setup(); let s = await ready(t); const essay = s.questions.find(q => q.intent === 'essay');
  await rejects(t.service.draft(t.user, s.id, { questionId: essay.id, style: 'professional' }), 'ai_processing_authorization_required');
  assert.equal(t.records.length, 0); assert.equal(t.calls.ai, 0);
  t.store.failRecords = true;
  await assert.rejects(t.service.draft(t.user, s.id, { questionId: essay.id, style: 'professional', allowAi: true }));
  assert.equal(t.calls.ai, 0, 'the consent record could not be written, so nothing was sent');
  t.store.failRecords = false;
  const aiBefore = t.calls.ai; const original = t.luna.structured;
  t.luna.structured = async args => { assert.equal(t.records.at(-1)?.event, 'ai_processing', 'record exists before the model call'); return original(args); };
  s = await t.service.draft(t.user, s.id, { questionId: essay.id, style: 'professional', allowAi: true, useResume: false });
  assert.equal(t.calls.ai, aiBefore + 1);
  const record = t.records.at(-1);
  assert.deepEqual([record.event, record.consent_version, record.user_id, record.attempt_id], ['ai_processing', CONSENT.ai, A, s.id]);
  assert.deepEqual(record.scope, { purpose: 'answer_draft', questionId: essay.id, model: 'gpt-6-luna', savedProfileFacts: true, jobDescription: true, resume: null });
  assert.equal(record.employer_name, 'Fictional Company'); assert.match(record.authorized_origin, /^https:\/\/jobs\.lever\.co$/);
});

test('sharing authorization and browser takeover leave durable, minimal records; a failed record means no authorization', async () => {
  const t = await setup(); let s = await ready(t);
  const essay = s.questions.find(q => q.intent === 'essay'), consent = s.questions.find(q => q.intent === 'consent'), work = s.questions.find(q => q.intent === 'workAuthorization');
  s = await t.service.draft(t.user, s.id, { questionId: essay.id, style: 'professional', allowAi: true });
  const draftText = s.drafts[essay.id].text;
  s = await t.service.answer(t.user, s.id, { questionId: essay.id, value: draftText });          // AI draft approved as written
  s = await t.service.answer(t.user, s.id, { questionId: consent.id, value: 'No' });
  s = await t.service.answer(t.user, s.id, { questionId: work.id, value: 'Yes' });
  assert.equal(s.answers[essay.id].provenance, 'ai_draft_approved'); assert.equal(s.answers[consent.id].provenance, 'student_provided');

  t.store.failRecords = true;
  await assert.rejects(t.service.authorize(t.user, s.id, { ...AUTH, revision: s.revision }));
  s = await t.service.get(t.user, s.id);
  assert.notEqual(s.status, 'authorized'); assert.equal(s.permission, null); await rejects(t.service.fill(t.user, s.id), 'authorization_required');
  t.store.failRecords = false;

  s = await t.service.authorize(t.user, s.id, { ...AUTH, revision: s.revision });
  const auth = t.records.find(r => r.event === 'sharing_authorization');
  assert.deepEqual([auth.user_id, auth.attempt_id, auth.consent_version, auth.employer_name], [A, s.id, 'autofill-transmit-v1', 'Fictional Company']);
  assert.equal(auth.application_url, 'https://jobs.lever.co/fictional/synthetic-posting'); assert.equal(auth.internship_id, JOB);
  assert.equal(auth.scope.shareSavedInformation, true); assert.equal(auth.scope.resume.id, RESUME); assert.match(auth.scope.resume.sha256, /^[a-f0-9]{64}$/);
  assert.equal(auth.scope.coverLetter, null);
  assert.deepEqual([auth.scope.answers.decidedByStudent, auth.scope.answers.skippedByStudent, auth.scope.answers.automaticFromSavedProfile], [3, 0, 1]);
  assert.equal(auth.scope.answers.aiGeneratedApproved.length, 1);
  const ai = auth.scope.answers.aiGeneratedApproved[0];
  assert.deepEqual([ai.questionId, ai.edited], [essay.id, false]); assert.match(ai.answerSha256, /^[a-f0-9]{64}$/);
  // Minimal: no answer text, e-mail, phone, storage path, file name, token or browser link is stored.
  const stored = JSON.stringify(t.records);
  for (const secret of [draftText, 'jordan.rivera@example.edu', '(617) 555-0142', `${A}/resume.pdf`, 'Synthetic.pdf', 'browser-use', 'Bearer'])
    assert.equal(stored.includes(secret), false, secret);
  assert.ok(stored.length < 6000, 'records stay small');

  // An edited AI draft is recorded as edited, and re-authorization writes a new record.
  s = await t.service.answer(t.user, s.id, { questionId: essay.id, value: draftText + ' Edited by me.' });
  assert.equal(s.permission, null);
  s = await t.service.authorize(t.user, s.id, { ...AUTH, revision: s.revision });
  assert.equal(t.records.filter(r => r.event === 'sharing_authorization').at(-1).scope.answers.aiGeneratedApproved[0].edited, true);

  await t.service.fill(t.user, s.id); await t.service.idle();
  t.store.failRecords = true;
  await assert.rejects(t.service.manual(t.user, s.id, { takeControl: true }));
  assert.equal(t.calls.manual, 0, 'no takeover without its record'); await rejects(t.service.live(t.user, s.id), 'explicit_manual_review_required');
  t.store.failRecords = false;
  await t.service.manual(t.user, s.id, { takeControl: true });
  const control = t.records.at(-1);
  assert.deepEqual([control.event, control.consent_version, control.scope.studentSubmitsPersonally], ['browser_control', CONSENT.control, true]);
  await t.service.cancel(t.user, s.id, true);
});

test('every automatic answer is shown before authorization, and only exactly that answer is entered', async () => {
  const t = await setup(); const s = await ready(t);
  const email = s.questions.find(q => q.intent === 'email');
  assert.deepEqual([email.policy, email.autoAnswer], ['auto', 'jordan.rivera@example.edu']);
  assert.ok(s.questions.filter(q => q.policy === 'auto' && q.kind !== 'file').every(q => q.autoAnswer), 'no hidden automatic answers');
  assert.ok(s.questions.filter(q => q.policy !== 'auto').every(q => q.autoAnswer === null), 'nothing is pre-chosen for decisions');
  const row = t.rows.get(s.id); row.state.permission = { resumeId: RESUME };
  const field = fields.find(f => f.name === 'email');
  assert.equal(resolveForSession(row.state, t.tables && { profile: t.tables.profiles[0], questionnaire: {}, preferences: {} })(field).value, 'jordan.rivera@example.edu');
  // A different saved value than the one shown is refused, not silently entered.
  const changed = { profile: { ...t.tables.profiles[0], contact_email: 'someone.else@example.edu' }, questionnaire: {}, preferences: {} };
  assert.throws(() => resolveForSession(row.state, changed)(field), e => e.code === 'profile_changed_review_again');
  // Tampering with what was shown invalidates the authorization digest.
  let a = await approveRequired(t, s); a = await t.service.authorize(t.user, a.id, { ...AUTH, revision: a.revision });
  t.rows.get(a.id).state.questions.find(q => q.intent === 'email').autoAnswer = 'tampered@example.edu';
  await rejects(t.service.fill(t.user, a.id), 'authorization_changed');
});

test('browser quotas: a refused claim consumes nothing; limits are all-or-nothing and still enforced', async () => {
  const t = await setup(); let s = await approveRequired(t, await ready(t));
  s = await t.service.authorize(t.user, s.id, { ...AUTH, revision: s.revision });
  await t.service.fill(t.user, s.id); await t.service.idle();                    // browser held for review
  const userKey = `browser:user:${A}`; const used = () => [t.limits.get(userKey)?.hits ?? 0, t.limits.get('browser:global')?.hits ?? 0];
  assert.deepEqual(used(), [2, 2], 'one inspection + one fill');
  const second = await t.service.create(t.user, { internshipId: JOB });
  for (let i = 0; i < 8; i++) await rejects(t.service.inspect(t.user, second.id), 'browser_capacity_busy');
  assert.deepEqual(used(), [2, 2], 'refused claims used no quota');
  assert.equal(t.limits.has(`browser:application:${second.id}`), false);
  await t.service.cancel(t.user, s.id, true);
  // Per-application limit of 4: the 5th start is refused, releases its lease, and moves no other counter.
  for (let i = 0; i < 4; i++) { await t.service.inspect(t.user, second.id); await t.service.idle(); }
  const before = used();
  await rejects(t.service.inspect(t.user, second.id), 'rate_limit_exceeded');
  assert.deepEqual(used(), before, 'all-or-nothing: user and global counters did not move');
  assert.equal(t.leases.size, 0, 'the lease taken for the refused start was released');
  assert.equal(t.calls.inspect, 5);
});

test('interrupted attempts are recovered instead of staying locked; active and leased attempts are untouched', async () => {
  const t = await setup(); const stuck = await ready(t), draftStuck = await t.service.create(t.user, { internshipId: JOB });
  // Simulate a crash: one attempt left "filling" with no browser lease, one left "generating".
  t.rows.get(stuck.id).state = { ...t.rows.get(stuck.id).state, status: 'filling', permission: { at: 'x', expiresAt: 0 } };
  t.rows.get(draftStuck.id).state = { ...t.rows.get(draftStuck.id).state, status: 'generating' };
  // And one attempt that is legitimately working with a lease held by another worker (student B).
  const other = await t.store.create(B, { ...t.rows.get(stuck.id).state, status: 'ready_for_review' });
  t.leases.set(B, { id: other.id, worker: 'another-worker', seconds: 490 });
  await t.service.maintain();
  assert.equal(t.rows.get(stuck.id).state.status, 'filling', 'not yet: too recent to be considered interrupted');
  t.advance(5 * 60000);
  await t.service.maintain();
  for (const id of [stuck.id, draftStuck.id]) {
    const s = await t.service.get(t.user, id);
    assert.deepEqual([s.status, s.error, s.permission], ['needs_attention', 'session_interrupted', null], id);
  }
  assert.equal(t.rows.get(other.id).state.status, 'ready_for_review', 'a leased attempt is left alone');
  assert.ok(t.logs.some(l => l.event === 'beta_sessions_recovered' && l.count === 2));
  // The student can continue: the recovered attempt is usable again, no new attempt quota is spent.
  await t.service.inspect(t.user, stuck.id); await t.service.idle();
  assert.equal((await t.service.get(t.user, stuck.id)).status, 'questions_ready');
});

test('graceful shutdown closes held review browsers, frees their leases and tells the student', async () => {
  const t = await setup(); let s = await approveRequired(t, await ready(t));
  s = await t.service.authorize(t.user, s.id, { ...AUTH, revision: s.revision });
  await t.service.fill(t.user, s.id); await t.service.idle();
  assert.equal(t.leases.has(A), true);
  await t.service.shutdown();
  assert.equal(t.leases.has(A), false);
  const row = t.rows.get(s.id);
  assert.deepEqual([row.state.status, row.state.error, row.state.permission], ['needs_attention', 'session_interrupted', null]);
});
