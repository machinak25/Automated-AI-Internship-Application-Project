// Legal pages: drafts are never linked or published with placeholders.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const legalFile = new URL('../../src/lib/legal.ts', import.meta.url);
const legal = readFileSync(legalFile, 'utf8');

test('footer and sign-up only link the legal pages once reviewed; drafts are hidden from search engines', () => {
  const footer = readFileSync(new URL('../../src/components/marketing/site-footer.tsx', import.meta.url), 'utf8');
  const form = readFileSync(new URL('../../src/components/auth/auth-form.tsx', import.meta.url), 'utf8');
  assert.match(footer, /LEGAL\.reviewed && \(/);
  assert.match(form, /isSignup && LEGAL\.reviewed && \(/);
  for (const page of ['privacy', 'terms']) assert.match(readFileSync(new URL(`../../src/app/${page}/page.tsx`, import.meta.url), 'utf8'), /robots: LEGAL\.reviewed \? undefined : \{ index: false, follow: false \}/);
});

test('owner decisions: placeholders while a draft; none left once reviewed (nothing invented or half-filled)', () => {
  const keys = ['operator', 'contactEmail', 'governingLaw', 'effectiveDate', 'requestResponseDays', 'backupRetentionDays'];
  const reviewed = /^\s*reviewed:\s*true,/m.test(legal);
  for (const key of keys) {
    const value = legal.match(new RegExp(`${key}: "([^"]*)"`))?.[1];
    assert.ok(value, `${key} present`);
    if (reviewed) assert.doesNotMatch(value, /\[[^\]]+\]/, `${key} filled in`); else assert.match(value, /^\[[^\]]+\]$/, `${key} still a placeholder`);
  }
});

test('the production build refuses "reviewed" legal text that still has placeholders', () => {
  const marked = legal.replace(/^(\s*operator: )"[^"]*"/m, '$1"[Operator legal name]"').replace('reviewed: false', 'reviewed: true');
  writeFileSync(legalFile, marked);
  try {
    const r = spawnSync('node', ['scripts/production/build-site.mjs', 'out-legal-check'], { encoding: 'utf8', cwd: new URL('../../', import.meta.url) });
    assert.notEqual(r.status, 0); assert.match(r.stderr, /marked reviewed but still has/);
  } finally { writeFileSync(legalFile, legal); }
});
