// Regression for the real production failure (2026-11-18): hCaptcha's dynamic hosts were blocked, so Lever/other
// submissions using hCaptcha could never complete. CAPTCHA providers must be reachable; spoofs/trackers must not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hostAllowed, afterSubmitAllowed } from '../../../supabase/functions/apply/targets.ts';

test('CAPTCHA provider hosts (incl. hCaptcha dynamic subdomains) are reachable in the guarded browser', () => {
  const t = { provider: 'lever' };
  for (const h of ['fdca345946e5.w.hcaptcha.com', 'imgs3.hcaptcha.com', 'imgs4.hcaptcha.com', 'newassets.hcaptcha.com', 'api2.hcaptcha.com', 'hcaptcha.com',
    'www.google.com', 'www.gstatic.com', 'www.recaptcha.net', 'challenges.cloudflare.com'])
    assert.equal(hostAllowed(h, t), true, `${h} must be allowed`);
});
test('look-alike CAPTCHA hosts and trackers are still blocked', () => {
  const t = { provider: 'lever' };
  for (const h of ['evil-hcaptcha.com.attacker.net', 'hcaptcha.com.evil.net', 'notgoogle.com', 'www.googletagmanager.com', 'platform.linkedin.com', 'random-tracker.com'])
    assert.equal(hostAllowed(h, t), false, `${h} must be blocked`);
});
test('after submit, top-level navigation still only within the employer ATS (CAPTCHA hosts are subresources, not pages)', () => {
  const t = { provider: 'lever' };
  assert.equal(afterSubmitAllowed('https://jobs.lever.co/x/1/thanks', t), true);
  assert.equal(afterSubmitAllowed('https://hcaptcha.com/anything', t), false);
});
