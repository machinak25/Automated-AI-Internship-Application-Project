
import test from 'node:test';
import assert from 'node:assert/strict';
import { readOutcome } from '../../../supabase/functions/apply/page-ops.ts';

const FORM_URL = 'https://example.com/apply';

function mockPage({
  url = FORM_URL,
  text = '',
  formPresent = false,
  errors = [],
  invalid = [],
  receipt = null,
  captcha = false,
  evaluationFails = false,
} = {}) {
  return {
    url() {
      return url;
    },

    async evaluate(fn) {
      if (fn.name === 'challengeInPage') {
        return {
          waiting: captcha,
          kind: captcha ? 'challenge' : null,
        };
      }

      if (evaluationFails) {
        throw new Error('Browser evaluation failed');
      }

      return {
        text,
        formPresent,
        errors,
        invalid,
        receipt,
      };
    },
  };
}

test('genuine employer confirmation is accepted', async () => {
  const page = mockPage({
    url: 'https://example.com/confirmation',
    text: 'Thank you for applying! We have received your application.',
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.equal(result.state, 'confirmed');
});

test('confirmation URL alone is not enough', async () => {
  const page = mockPage({
    url: 'https://example.com/confirmation',
    text: 'Loading...',
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.notEqual(result.state, 'confirmed');
});

test('future submission instructions are not confirmation', async () => {
  const page = mockPage({
    text: 'You will receive an email once your application has been submitted.',
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.notEqual(result.state, 'confirmed');
});

test('validation errors override confirmation URL', async () => {
  const page = mockPage({
    url: 'https://example.com/confirmation',
    text: 'Please complete all required fields.',
    formPresent: true,
    errors: ['Email address is required'],
    invalid: ['email'],
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.equal(result.state, 'errors');
});

test('CAPTCHA prevents premature confirmation', async () => {
  const page = mockPage({
    url: 'https://example.com/confirmation',
    captcha: true,
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.equal(result.state, 'captcha');
});

test('browser evaluation failure cannot verify submission', async () => {
  const page = mockPage({
    url: 'https://example.com/confirmation',
    evaluationFails: true,
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.notEqual(result.state, 'confirmed');
});

test('missing confirmation remains pending', async () => {
  const page = mockPage({
    text: 'Processing your application...',
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.equal(result.state, 'pending');
});

test('genuine confirmation without URL change is accepted', async () => {
  const page = mockPage({
    text: 'Thank you for applying!',
    formPresent: false,
  });

  const result = await readOutcome(page, 'greenhouse', FORM_URL);

  assert.equal(result.state, 'confirmed');
});
