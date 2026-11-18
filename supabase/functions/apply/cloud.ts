// Browser Use Cloud (API v4). The API key stays on the backend. CDP and live-view URLs are browser-control
// credentials: they are read from the provider when needed and never stored, logged or returned, except the live
// view, which is handed only to the run's owner while a CAPTCHA waits for them.
export type CloudSession = { id: string; status: string; cdpUrl: string | null; liveUrl: string | null; timeoutAt: string | null; cost: number };
export type Cloud = {
  start(minutes: number, runId: string): Promise<CloudSession>;
  get(id: string): Promise<CloudSession | null>;
  stop(id: string): Promise<number | null>;
};

const API = 'https://api.browser-use.com/api/v4';

export function browserUseCloud(apiKey: string, fetcher: typeof fetch = fetch): Cloud {
  if (!apiKey) throw new Error('browser_automation_not_configured');
  async function api(method: string, path: string, body?: unknown) {
    const res = await fetcher(API + path, { method, headers: { 'X-Browser-Use-API-Key': apiKey, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`browser_api_${res.status}`), { status: res.status });
    return text ? JSON.parse(text) : {};
  }
  // deno-lint-ignore no-explicit-any
  const view = (s: { id: unknown; status: unknown; cdpUrl?: string; liveUrl?: string; timeoutAt?: string; browserCost?: string | number; proxyCost?: string | number }): CloudSession => ({ id: String(s.id), status: String(s.status), cdpUrl: s.cdpUrl ?? null, liveUrl: s.liveUrl ?? null,
    timeoutAt: s.timeoutAt ?? null, cost: Number(s.browserCost ?? 0) + Number(s.proxyCost ?? 0) });
  return {
    // Never retried after an ambiguous failure (a retry could start a second paid browser).
    async start(minutes, runId) {
      return view(await api('POST', '/browsers', { timeout: minutes, browserScreenWidth: 1280, browserScreenHeight: 800, allowResizing: false,
        proxyCountryCode: null, profileId: null, enableRecording: false, solveCaptchas: false, metadata: { aplyvioRun: runId } }));
    },
    async get(id) {
      try { return view(await api('GET', `/browsers/${encodeURIComponent(id)}`)); }
      catch (e) { if ((e as { status?: number }).status === 404) return null; throw e; }
    },
    async stop(id) {
      for (let i = 0; i < 3; i++) {
        try { await api('PATCH', `/browsers/${encodeURIComponent(id)}`, { action: 'stop' }); } catch { /* checked below */ }
        for (let j = 0; j < 4; j++) {
          let s;
          try { s = await this.get(id); } catch { continue; }
          if (!s || s.status === 'stopped') return s?.cost ?? null;
          await new Promise(r => setTimeout(r, 1500));
        }
      }
      throw new Error('browser_cleanup_pending');
    },
  };
}

/** The provider's live viewer is the only browser URL ever given to a student, and only on this exact host. */
export function safeLiveUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'live.browser-use.com' && !u.port && !u.username && !u.password && (u.pathname !== '/' || u.search.length > 1) ? u.href : null;
  } catch { return null; }
}
