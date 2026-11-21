
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  categoryOf,
  hasVerifiedEvidence,
} from '../../../src/lib/application-history.ts';

const validRun = {
  id: 'test-application',
  company: 'Example Company',
  title: 'Software Intern',
  kind: 'employer',
  status: 'submitted',
  submitted_at: '2026-11-21T20:00:00Z',
  created_at: '2026-11-21T19:59:00Z',
  internship_id: 'test-internship',
  confirmation: {
    kind: 'confirmation_page',
    url: 'https://example.com/confirmation',
    text: 'Thank you for submitting your application.',
    verifiedAt: '2026-11-21T20:00:00Z',
    verificationVersion: 2,
  },
};

test('valid employer confirmation is verified', () => {
  assert.equal(hasVerifiedEvidence(validRun), true);
  assert.equal(categoryOf(validRun), 'verified');
});

test('confirmation message is accepted', () => {
  const run = structuredClone(validRun);
  run.confirmation.kind = 'confirmation_message';

  assert.equal(categoryOf(run), 'verified');
});

test('missing confirmation is unverified', () => {
  const run = { ...validRun, confirmation: null };

  assert.equal(categoryOf(run), 'unverified');
});

test('legacy confirmation is unverified', () => {
  const run = structuredClone(validRun);
  delete run.confirmation.verificationVersion;

  assert.equal(categoryOf(run), 'unverified');
});

test('outdated verification version is rejected', () => {
  const run = structuredClone(validRun);
  run.confirmation.verificationVersion = 1;

  assert.equal(categoryOf(run), 'unverified');
});

test('confirmation URL alone is insufficient', () => {
  const run = structuredClone(validRun);
  delete run.confirmation.text;

  assert.equal(categoryOf(run), 'unverified');
});

test('blank confirmation text is rejected', () => {
  const run = structuredClone(validRun);
  run.confirmation.text = '   ';

  assert.equal(categoryOf(run), 'unverified');
});

test('invalid verification timestamp is rejected', () => {
  const run = structuredClone(validRun);
  run.confirmation.verifiedAt = 'invalid';

  assert.equal(categoryOf(run), 'unverified');
});

test('missing verification timestamp is rejected', () => {
  const run = structuredClone(validRun);
  delete run.confirmation.verifiedAt;

  assert.equal(categoryOf(run), 'unverified');
});

test('invalid submission timestamp is rejected', () => {
  const run = { ...validRun, submitted_at: 'invalid' };

  assert.equal(categoryOf(run), 'unverified');
});

test('missing submission timestamp is rejected', () => {
  const run = { ...validRun, submitted_at: null };

  assert.equal(categoryOf(run), 'unverified');
});

test('unsafe confirmation URL is rejected', () => {
  const run = structuredClone(validRun);
  run.confirmation.url = 'javascript:alert(1)';

  assert.equal(categoryOf(run), 'unverified');
});

test('unknown evidence type is rejected', () => {
  const run = structuredClone(validRun);
  run.confirmation.kind = 'unknown';

  assert.equal(categoryOf(run), 'unverified');
});

test('controlled tests cannot count as verified employer applications', () => {
  const run = { ...validRun, kind: 'controlled_test' };

  assert.equal(hasVerifiedEvidence(run), false);
});

test('uncertain submission remains unverified', () => {
  const run = {
    ...validRun,
    status: 'submission_uncertain',
  };

  assert.equal(categoryOf(run), 'unverified');
});

test('CAPTCHA requires user attention', () => {
  const run = { ...validRun, status: 'captcha_required' };

  assert.equal(categoryOf(run), 'attention');
});

test('missing answers require user attention', () => {
  const run = { ...validRun, status: 'needs_attention' };

  assert.equal(categoryOf(run), 'attention');
});

test('active applications remain in progress', () => {
  for (const status of [
    'preparing',
    'applying',
    'ready_to_resume',
  ]) {
    assert.equal(
      categoryOf({ ...validRun, status }),
      'progress'
    );
  }
});

test('failed applications remain failed', () => {
  assert.equal(
    categoryOf({ ...validRun, status: 'failed' }),
    'failed'
  );
});

test('cancelled applications remain cancelled', () => {
  assert.equal(
    categoryOf({ ...validRun, status: 'cancelled' }),
    'cancelled'
  );
});
