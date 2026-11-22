import test from 'node:test';
import assert from 'node:assert/strict';

import {
  matchRejectedFields,
  preserveCompletedFields,
} from '../../../supabase/functions/apply/recovery.ts';

import {
  questionIdentity,
} from '../../../supabase/functions/apply/identity.ts';

const email = {
  af: ['1'],
  htmlIds: ['email-input'],
  kind: 'text',
  label: 'Email',
  name: 'email',
  inputType: 'email',
  required: true,
};

const phone = {
  af: ['2'],
  htmlIds: ['phone-input'],
  kind: 'text',
  label: 'Phone number',
  name: 'phone',
  inputType: 'tel',
  required: true,
};

const fields = [email, phone];

test('matches rejected field by name', () => {
  const result = matchRejectedFields(fields, ['email']);
  assert.deepEqual(result.matchedIds, [questionIdentity(email)]);
});

test('matches rejected field by HTML ID', () => {
  const result = matchRejectedFields(fields, ['phone-input']);
  assert.deepEqual(result.matchedIds, [questionIdentity(phone)]);
});

test('preserves unaffected completed fields', () => {
  const done = fields.map(questionIdentity);
  const result = preserveCompletedFields(done, [questionIdentity(email)]);
  assert.deepEqual(result, [questionIdentity(phone)]);
});

test('does not guess unknown fields', () => {
  const result = matchRejectedFields(fields, ['unknown']);
  assert.deepEqual(result.matchedIds, []);
  assert.deepEqual(result.unmatched, ['unknown']);
});

test('rejects ambiguous field names', () => {
  const duplicate = { ...phone, name: 'email' };
  const result = matchRejectedFields([email, duplicate], ['email']);
  assert.deepEqual(result.matchedIds, []);
  assert.deepEqual(result.ambiguous, ['email']);
});

test('deduplicates repeated rejected identifiers', () => {
  const result = matchRejectedFields(fields, [
    'email', 'email', 'email-input'
  ]);
  assert.deepEqual(result.matchedIds, [questionIdentity(email)]);
});

test('handles multiple rejected fields', () => {
  const result = matchRejectedFields(fields, ['email', 'phone']);
  assert.equal(result.matchedIds.length, 2);
});

test('preserves all completed fields when none are rejected', () => {
  const done = fields.map(questionIdentity);
  assert.deepEqual(preserveCompletedFields(done, []), done);
});

test('HTML IDs do not change stable question identity', () => {
  assert.equal(
    questionIdentity(email),
    questionIdentity({ ...email, htmlIds: ['changed-id'] })
  );
});

test('rejects duplicate stable question identities', () => {
  const duplicate = { ...email, htmlIds: ['another-id'] };
  const result = matchRejectedFields(
    [email, duplicate],
    ['email-input']
  );
  assert.deepEqual(result.matchedIds, []);
  assert.deepEqual(result.ambiguous, ['email-input']);
});

import {
  unansweredQuestionIds,
  canRetryApplication,
} from '../../../supabase/functions/apply/recovery.ts';

const recoveryQuestions = [
  { id: 'email', required: true },
  { id: 'project', required: true },
];

const savedRecoveryAnswers = {
  email: { value: 'student@example.com' },
  project: { value: 'Previously rejected answer' },
};

test('recovery requires a freshly supplied rejected answer', () => {
  assert.deepEqual(
    unansweredQuestionIds(
      recoveryQuestions,
      savedRecoveryAnswers,
      new Set(),
      new Set(['project']),
    ),
    ['project'],
  );
});

test('fresh correction satisfies recovery requirement', () => {
  assert.deepEqual(
    unansweredQuestionIds(
      recoveryQuestions,
      {
        ...savedRecoveryAnswers,
        project: { value: 'Corrected answer' },
      },
      new Set(['project']),
      new Set(['project']),
    ),
    [],
  );
});

test('missing required answers still block resume', () => {
  assert.deepEqual(
    unansweredQuestionIds(
      recoveryQuestions,
      {},
      new Set(),
      new Set(),
    ),
    ['email', 'project'],
  );
});

test('rejected optional fields still require correction', () => {
  assert.deepEqual(
    unansweredQuestionIds(
      [{ id: 'project', required: false }],
      savedRecoveryAnswers,
      new Set(),
      new Set(['project']),
    ),
    ['project'],
  );
});

test('missing question metadata cannot bypass recovery', () => {
  assert.deepEqual(
    unansweredQuestionIds(
      [],
      savedRecoveryAnswers,
      new Set(),
      new Set(['project']),
    ),
    ['project'],
  );
});

const retryableCodes = new Set(['automation_error']);

const retryRun = {
  status: 'needs_attention',
  missing_questions: [],
  progress: {},
  submit_attempted_at: null,
  error_code: 'automation_error',
};

test('ordinary recoverable error permits retry', () => {
  assert.equal(
    canRetryApplication(retryRun, retryableCodes),
    true,
  );
});

test('unresolved rejected fields block retry', () => {
  assert.equal(
    canRetryApplication({
      ...retryRun,
      progress: { rejectedIds: ['project'] },
    }, retryableCodes),
    false,
  );
});

test('previous unresolved submission attempt blocks retry', () => {
  assert.equal(
    canRetryApplication({
      ...retryRun,
      submit_attempted_at: new Date().toISOString(),
    }, retryableCodes),
    false,
  );
});

test('unanswered questions block retry', () => {
  assert.equal(
    canRetryApplication({
      ...retryRun,
      missing_questions: recoveryQuestions,
    }, retryableCodes),
    false,
  );
});

test('submitted applications cannot be retried', () => {
  assert.equal(
    canRetryApplication({
      ...retryRun,
      status: 'submitted',
    }, retryableCodes),
    false,
  );
});

test('non-retryable errors block retry', () => {
  assert.equal(
    canRetryApplication({
      ...retryRun,
      error_code: 'submission_held',
    }, retryableCodes),
    false,
  );
});
