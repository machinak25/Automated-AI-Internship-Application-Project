// Shared Browser Use Cloud (API v4) helpers for the tests in this folder.
// The API key comes from the environment or .env.browser.local and is never printed;
// session live-view/CDP URLs are treated as secrets too (they grant browser access).
import { readFile } from 'node:fs/promises';

const API = 'https://api.browser-use.com/api/v4';

export async function loadKey() {
  if (process.env.BROWSER_USE_API_KEY) return process.env.BROWSER_USE_API_KEY.trim();
  const text = await readFile(new URL('../../.env.browser.local', import.meta.url), 'utf8');
  const line = text.split(/\r?\n/).find(l => /^\s*(export\s+)?BROWSER_USE_API_KEY\s*=/.test(l));
  const value = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
  if (!value) throw new Error('BROWSER_USE_API_KEY is missing from .env.browser.local.');
  return value;
}

export async function browserUse({ apiKey = null, quiet = false } = {}) {
  const key = apiKey ?? await loadKey();
  const redact = value => String(value).split(key).join('[redacted]');
  const log = (...parts) => { if (!quiet) console.log(...parts.map(redact)); };

  async function api(method, path, body) {
    const res = await fetch(path.startsWith('https://') ? path : API + path, {
      method,
      headers: { 'X-Browser-Use-API-Key': key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${redact(text).slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  }

  // No proxy (cheapest). The short timeout is a safety net if the explicit stop ever fails.
  const start = (options = {}) => api('POST', '/browsers', { timeout: 2, proxyCountryCode: null, ...options });

  let stopped = new Set();
  async function stop(session) {
    if (!session || stopped.has(session.id)) return;
    stopped.add(session.id);
    try { await api('PATCH', `/browsers/${session.id}`, { action: 'stop' }); log('Browser stopped.'); }
    catch (error) { if (!quiet) console.error(redact(`Could not stop browser ${session.id}: ${error.message}. It auto-stops at ${session.timeoutAt}.`)); }
  }

  // Billing is per minute (1-minute minimum); unused prepaid time is refunded after stop.
  async function finalCost(session) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const s = await api('GET', `/browsers/${session.id}`);
      if (s.status === 'stopped' || attempt === 4) {
        return { status: s.status, browserCost: s.browserCost, proxyCost: s.proxyCost, proxyUsedMb: s.proxyUsedMb,
          total: (Number(s.browserCost || 0) + Number(s.proxyCost || 0)).toFixed(4) };
      }
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  // Read-only account balance (v4 has no billing endpoint; v2's is documented for this).
  async function balance() {
    const a = await api('GET', 'https://api.browser-use.com/api/v2/billing/account');
    return { totalCreditsBalanceUsd: a.totalCreditsBalanceUsd, activeSessionCount: a.activeSessionCount };
  }

  return { api, start, stop, finalCost, balance, redact, log };
}
