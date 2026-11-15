// Browser Use Cloud + Playwright smoke test: start ONE cloud browser, connect with
// playwright-core over CDP, open https://example.com, check the title, then close the
// Playwright connection and stop the cloud browser (always, including on errors or Ctrl+C).
//
//   node scripts/browser-use-test/playwright-example.mjs
import { chromium } from 'playwright-core';
import { browserUse } from './browser-use-api.mjs';

const TARGET_URL = 'https://example.com/';
const EXPECTED_TITLE = 'Example Domain';

const bu = await browserUse();
let session = null; let browser = null; let page = null;

async function closeAll() {
  try { await page?.close(); } catch {}
  try { await browser?.close(); } catch {}   // disconnects Playwright from the cloud browser
  page = browser = null;
  await bu.stop(session);                     // closing CDP alone does not stop billing
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await closeAll(); process.exit(130); });

let passed = false;
const started = Date.now();
try {
  session = await bu.start();
  bu.log(`Browser started: session ${session.id}, status ${session.status}.`);
  if (!session.cdpUrl) throw new Error('The API returned no CDP URL.');

  browser = await chromium.connectOverCDP(session.cdpUrl, { timeout: 30_000 });
  bu.log(`Playwright connected over CDP (Chromium ${browser.version()}).`);
  const context = browser.contexts()[0] ?? await browser.newContext();
  page = await context.newPage();
  const response = await page.goto(TARGET_URL, { waitUntil: 'load', timeout: 30_000 });
  const title = await page.title();
  passed = title === EXPECTED_TITLE;
  bu.log(`Page: ${page.url()} (HTTP ${response?.status() ?? 'unknown'})`);
  bu.log(`Title: "${title}" (${passed ? 'matches' : `expected "${EXPECTED_TITLE}"`})`);
} catch (error) {
  // Playwright errors can echo the CDP URL; keep it out of the output.
  const message = session?.cdpUrl ? error.message.split(session.cdpUrl).join('[cdp-url]') : error.message;
  console.error(bu.redact(`Test error: ${message}`));
} finally {
  await closeAll();
}

if (session) {
  try {
    const c = await bu.finalCost(session);
    bu.log(`Final status: ${c.status}. Cost: browser $${c.browserCost}, proxy $${c.proxyCost} (${c.proxyUsedMb} MB), total $${c.total}.`);
  } catch (error) { console.error(bu.redact(`Cost lookup failed: ${error.message}`)); }
}
bu.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)} s. Result: ${passed ? 'PASS' : 'FAIL'}`);
process.exitCode = passed ? 0 : 1;
