// Network guard for autofill tests: lets the page load, blocks everything that would send data out.
// Allowed: GET/HEAD/OPTIONS, and Ashby GraphQL *queries* (Ashby loads the form through POSTed queries).
// Blocked and recorded: form submissions, résumé uploads/parsing, autosave (e.g. Ashby ApiSetFormValue),
// GraphQL mutations, analytics beacons and bot-check telemetry. Blocking is not bypassing:
// the guard never answers, solves or spoofs anything; it only stops our browser sending data.

export function isReadOnlyRequest(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return true;
  const url = new URL(req.url());
  if (url.hostname === 'jobs.ashbyhq.com' && url.pathname.startsWith('/api/non-user-graphql')) {
    try {
      const ops = [JSON.parse(req.postData() || 'null')].flat();
      return ops.length > 0 && ops.every(op => op && typeof op.query === 'string' && !/^\s*(#[^\n]*\n\s*)*mutation\b/.test(op.query) &&
        !/submit|upload|create|apply/i.test(op.operationName || ''));
    } catch { return false; }
  }
  return false;
}

function describe(req) {
  const url = new URL(req.url());
  let op = ''; try { op = [JSON.parse(req.postData() || 'null')].flat().map(o => o?.operationName).filter(Boolean).join('+'); } catch {}
  return `${req.method()} ${url.hostname}${url.pathname}${op ? ` (${op})` : ''}`;
}

/**
 * Install on a page. `local` (optional) serves a test origin from this machine:
 * { origin, fetch(path, req) -> Promise<{ status, contentType, body }> }.
 */
export async function installGuard(page, blocked, local = null) {
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (local && url.origin === local.origin && ['GET', 'HEAD'].includes(req.method())) {
      const r = await local.fetch(url.pathname + url.search, req);
      return route.fulfill({ status: r.status, contentType: r.contentType, body: r.body });
    }
    if (!(local && url.origin === local.origin) && isReadOnlyRequest(req)) return route.continue();
    blocked.push(describe(req));
    return route.abort('blockedbyclient');
  });
}
