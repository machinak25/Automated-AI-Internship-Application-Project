// Browser Use Cloud smoke test: start ONE cloud browser (API v4), open https://example.com,
// check the page title, then stop the browser (always, including on errors or Ctrl+C).
//
//   node scripts/browser-use-test/example-title.mjs
//
// Dependency-free: Node's built-in fetch and WebSocket speak the Chrome DevTools Protocol.
// The API key is read from .env.browser.local (or the environment) and is never printed;
// the live-view and CDP URLs are not printed either, because they grant browser access.
import { readFile } from 'node:fs/promises';

const API = 'https://api.browser-use.com/api/v4';
const TARGET_URL = 'https://example.com/';
const EXPECTED_TITLE = 'Example Domain';

async function loadKey() {
  if (process.env.BROWSER_USE_API_KEY) return process.env.BROWSER_USE_API_KEY.trim();
  const text = await readFile(new URL('../../.env.browser.local', import.meta.url), 'utf8');
  const line = text.split(/\r?\n/).find(l => /^\s*(export\s+)?BROWSER_USE_API_KEY\s*=/.test(l));
  const value = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  if (!value) throw new Error('BROWSER_USE_API_KEY is missing from .env.browser.local.');
  return value;
}

const key = await loadKey();
const redact = value => String(value).split(key).join('[redacted]');
const log = (...parts) => console.log(...parts.map(redact));

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'X-Browser-Use-API-Key': key, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${redact(text).slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

// The CDP URL is either a WebSocket URL or an HTTP base that publishes one at /json/version.
async function browserWebSocketUrl(cdpUrl) {
  if (/^wss?:/i.test(cdpUrl)) return cdpUrl;
  const res = await fetch(new URL('/json/version', cdpUrl), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`CDP /json/version -> HTTP ${res.status}`);
  return (await res.json()).webSocketDebuggerUrl;
}

function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map(); const listeners = new Set(); let nextId = 0;
    const timer = setTimeout(() => { ws.close(); reject(new Error('CDP connection timed out.')); }, 20_000);
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { ok, fail } = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) fail(new Error(`CDP: ${msg.error.message}`)); else ok(msg.result);
      } else for (const fn of listeners) fn(msg);
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP WebSocket error.')); };
    ws.onopen = () => {
      clearTimeout(timer);
      resolve({
        send: (method, params = {}, sessionId) => new Promise((ok, fail) => {
          const id = ++nextId; pending.set(id, { ok, fail });
          ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
        }),
        waitFor: (method, sessionId, ms = 30_000) => new Promise((ok, fail) => {
          const t = setTimeout(() => { listeners.delete(fn); fail(new Error(`Timed out waiting for ${method}.`)); }, ms);
          const fn = msg => { if (msg.method === method && msg.sessionId === sessionId) { clearTimeout(t); listeners.delete(fn); ok(msg.params); } };
          listeners.add(fn);
        }),
        close: () => ws.close(),
      });
    };
  });
}

let session = null; let stopped = false; let cdp = null;
async function stopBrowser() {
  if (!session || stopped) return;
  stopped = true;
  try { cdp?.close(); } catch {}
  try { await api('PATCH', `/browsers/${session.id}`, { action: 'stop' }); log('Browser stopped.'); }
  catch (error) { console.error(redact(`Could not stop browser ${session.id}: ${error.message}. It auto-stops at ${session.timeoutAt}.`)); }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await stopBrowser(); process.exit(130); });

let passed = false;
const started = Date.now();
try {
  // No proxy (cheapest; example.com needs none). timeout=2 min is a safety net if stopping fails.
  session = await api('POST', '/browsers', { timeout: 2, proxyCountryCode: null });
  log(`Browser started: session ${session.id}, status ${session.status}.`);
  if (!session.cdpUrl) throw new Error('The API returned no CDP URL.');

  cdp = await cdpConnect(await browserWebSocketUrl(session.cdpUrl));
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  const loaded = cdp.waitFor('Page.loadEventFired', sessionId);
  const nav = await cdp.send('Page.navigate', { url: TARGET_URL }, sessionId);
  if (nav.errorText) throw new Error(`Navigation failed: ${nav.errorText}`);
  await loaded;
  const { result } = await cdp.send('Runtime.evaluate', { expression: '[document.title, location.href]', returnByValue: true }, sessionId);
  const [title, href] = result.value;
  passed = title === EXPECTED_TITLE;
  log(`Page: ${href}`);
  log(`Title: "${title}" (${passed ? 'matches' : `expected "${EXPECTED_TITLE}"`})`);
} catch (error) {
  console.error(redact(`Test error: ${error.message}`));
} finally {
  await stopBrowser();
}

// Final cost: billing is per minute (1-minute minimum), refunded for unused time after stop.
if (session) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const final = await api('GET', `/browsers/${session.id}`);
      if (final.status === 'stopped' || attempt === 4) {
        const total = Number(final.browserCost || 0) + Number(final.proxyCost || 0);
        log(`Final status: ${final.status}. Cost: browser $${final.browserCost}, proxy $${final.proxyCost} (${final.proxyUsedMb} MB), total $${total.toFixed(4)}.`);
        break;
      }
    } catch (error) { console.error(redact(`Cost lookup failed: ${error.message}`)); break; }
    await new Promise(r => setTimeout(r, 2000));
  }
}
log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(1)} s. Result: ${passed ? 'PASS' : 'FAIL'}`);
process.exitCode = passed ? 0 : 1;
