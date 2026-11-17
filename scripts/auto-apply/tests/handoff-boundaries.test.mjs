// Browser handoff security boundaries (audit findings H1–H3), in REAL local Chrome on an isolated
// synthetic form. Every request is answered from this process; nothing reaches an employer.
// Cloud/billing APIs are test doubles. No paid services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { browserDriver, allowedPageRequest, allowedHost } from '../browser.mjs';
import { describeQuestions } from '../questions.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin = 'https://handoff.applyra-test.invalid';
const target = { provider: 'lever', company: 'Fictional Company', title: 'Summer 2027 Intern', location: 'Boston, MA', url: origin + '/apply' };
const html = `<!doctype html><title>Isolated application</title><form id="app" action="/submit" method="post">
<label for="name">Full name</label><input id="name" name="name" required>
<label for="email">Email</label><input id="email" name="email" type="email" required>
<a id="newtab" href="/apply" target="_blank">Open in a new tab</a>
<button type="submit" id="go">Submit application</button></form>`;
const wait = ms => new Promise(r => setTimeout(r, ms));

test('one guard for the whole browser: new tabs, popups, reloads and submissions before and after the student takes control',
  { skip: !existsSync(CHROME), timeout: 90000 }, async () => {
    const posts = []; let context, page, expire, browser;
    const sessions = new Map();
    const cloud = { async start() { sessions.set('1', true); return { id: '1', cdpUrl: 'synthetic', liveUrl: 'https://live.browser-use.com/fictional-control-link' }; },
      async api() { sessions.set('1', false); }, async finalCost() { return { status: sessions.get('1') ? 'active' : 'stopped', browserCost: 0, proxyCost: 0, total: '0' }; } };
    const driver = await browserDriver({ cloud, setTimer: fn => { expire = fn; return 0; }, clearTimer: () => {}, connect: async () => {
      browser = await chromium.launch({ executablePath: CHROME, headless: true });
      const original = browser.newContext.bind(browser);
      browser.newContext = async options => { context = await original(options); context.once('page', p => { page = p; }); return context; };
      return browser;
    }, fixture: { origin, async fetch(path, req) { if (req.method() !== 'GET') posts.push(`${req.method()} ${path}`); return { status: 200, contentType: 'text/html', body: html }; } } });
    const tryToSubmit = async p => {
      // Every way a page (or a stray click) could submit: requestSubmit, native submit, the button, and a raw POST.
      await p.evaluate(() => { const f = document.getElementById('app'); f.name.value = 'x'; f.email.value = 'x@example.edu'; f.requestSubmit(); });
      await p.evaluate(() => document.getElementById('app').submit());
      await p.locator('#go').click({ noWaitAfter: true });
      await p.evaluate(() => fetch('/submit', { method: 'POST', body: 'x' }).catch(() => {}));
      await wait(300);
    };
    try {
      const inspected = await driver.inspect(target, { sessionId: 'inspect', onCloud: async () => {} });
      const state = { target, questions: describeQuestions(inspected.fields, student, target), answers: {}, cover: { mode: 'skip' },
        permission: { at: new Date().toISOString(), expiresAt: Date.now() + 60000, resumeId: null } };
      sessions.set('1', true);
      await driver.fill(state, { sessionId: 'fill', data: student, resume: null, onCloud: async () => {}, onStage: async () => {}, isCancelled: async () => false });
      assert.equal(await page.inputValue('#name'), 'Jordan Rivera');

      // ---------- BEFORE the student takes control ----------
      await assert.rejects(driver.reviewUrl('fill'), e => e.code === 'explicit_manual_review_required', 'no browser-control link before takeover');
      await tryToSubmit(page);
      assert.deepEqual(posts, [], 'nothing can be submitted before takeover');
      await page.reload(); await tryToSubmit(page);
      assert.deepEqual(posts, [], 'the block survives a reload');
      // New tabs and popups cannot bypass the restrictions: they are closed at once.
      await page.evaluate(() => { window.open(location.href); });
      await page.locator('#newtab').click({ noWaitAfter: true }).catch(() => {});
      const stray = await context.newPage().catch(() => null); // what a "new tab" button in a viewer would do
      await wait(500);
      assert.equal(context.pages().filter(p => !p.isClosed()).length, 1, 'only the application tab exists');
      assert.equal(stray === null || stray.isClosed(), true);
      assert.deepEqual(posts, []);

      // ---------- AFTER the explicit takeover ----------
      await driver.manualReview('fill');
      assert.match(await driver.reviewUrl('fill'), /^https:\/\/live\.browser-use\.com\//);
      assert.equal(await page.evaluate(() => window.__applyraManualReview), true);
      await page.reload();
      assert.equal(await page.evaluate(() => window.__applyraManualReview), true, 'the student-submission policy persists across navigation');
      const second = await context.newPage(); await second.goto(origin + '/apply');
      assert.equal(second.isClosed(), false, 'the student may open tabs after takeover');
      assert.equal(await second.evaluate(() => window.__applyraManualReview), true, 'same policy in a new tab');
      await second.evaluate(() => document.getElementById('app').submit()); await wait(400);
      assert.deepEqual(posts, ['POST /submit'], 'after takeover the student can submit, even from a new tab');
      await page.evaluate(() => document.getElementById('app').submit()); await wait(400);
      assert.equal(posts.length, 2, 'and from the original tab after a reload');

      // Short lifetime and cleanup still apply after takeover.
      await expire();
      assert.equal(sessions.get('1'), false, 'timeout stops the cloud browser through the API');
      await assert.rejects(driver.reviewUrl('fill'), e => e.code === 'browser_review_expired');
      assert.equal(driver.activeCount(), 0);
    } finally { await driver.shutdown(); await browser?.close().catch(() => {}); }
  });

test('request policy: explicit destinations only; after takeover the browser still cannot leave the employer site', () => {
  const t = { provider: 'greenhouse', boardId: 'fictional', externalId: '123', url: 'https://job-boards.greenhouse.io/fictional/jobs/123' };
  const request = (url, { method = 'GET', navigation = false } = {}) => {
    const frame = { page: () => ({ mainFrame: () => frame }) };
    return { url: () => url, method: () => method, isNavigationRequest: () => navigation, frame: () => frame, postData: () => null };
  };
  // Before takeover: top-level navigation only to this posting.
  assert.equal(allowedPageRequest(request(t.url, { navigation: true }), t), true);
  assert.equal(allowedPageRequest(request('https://job-boards.greenhouse.io/other/jobs/9', { navigation: true }), t), false);
  // After takeover: confirmation pages on the employer's ATS site are fine; any other site is not.
  assert.equal(allowedPageRequest(request('https://job-boards.greenhouse.io/fictional/jobs/123/confirmation', { navigation: true }), t, { manual: true }), true);
  for (const url of ['https://evil.invalid/', 'https://jobs.lever.co/x/y', 'http://127.0.0.1/', 'https://metadata.google.internal/']) {
    assert.equal(allowedPageRequest(request(url, { navigation: true }), t, { manual: true }), false, url);
    assert.equal(allowedPageRequest(request(url, { method: 'POST' }), t, { manual: true }), false, `POST ${url}`);
  }
  // CAPTCHA providers may load inside the page, but the browser can never be navigated to them.
  assert.equal(allowedPageRequest(request('https://www.google.com/recaptcha/api2/reload', { method: 'POST' }), t, { manual: true }), true);
  assert.equal(allowedPageRequest(request('https://www.google.com/', { navigation: true }), t, { manual: true }), false);
  assert.equal(allowedPageRequest(request('https://job-boards.greenhouse.io/fictional/jobs/123', { method: 'POST' }), t, { manual: true }), true);
  // Upload/storage hosts are explicit names, not name-prefix wildcards.
  assert.equal(allowedHost('grnhse-prod-jben-us-east-1.s3.amazonaws.com', t), true, 'observed Greenhouse storage host');
  assert.equal(allowedHost('grnhse-attacker-bucket.s3.amazonaws.com', t), false, 'look-alike bucket');
  assert.equal(allowedHost('ashby-anything.s3.amazonaws.com', { provider: 'ashby' }), false, 'unconfirmed Ashby storage is not assumed');
  assert.equal(allowedHost('exact-bucket.s3.amazonaws.com', { provider: 'ashby' }, ['exact-bucket.s3.amazonaws.com']), true, 'explicitly configured');
  assert.equal(allowedHost('exact-bucket.s3.amazonaws.com.evil.invalid', { provider: 'ashby' }, ['exact-bucket.s3.amazonaws.com']), false);
});
