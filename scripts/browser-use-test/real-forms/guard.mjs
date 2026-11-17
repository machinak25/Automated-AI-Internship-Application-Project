// Network guard for autofill: lets the page load and blocks everything that would send data out.
// Allowed: GET/HEAD/OPTIONS, and Ashby GraphQL *queries* (Ashby loads the form through POSTed queries).
// Blocked and recorded: form submissions, autosave, GraphQL mutations, analytics beacons, bot-check telemetry,
// employer résumé parsing/autofill, and résumé uploads — UNLESS the student authorized sharing that exact
// résumé with this employer (see `share`). Blocking is not bypassing: the guard never answers, solves or
// spoofs anything; it only stops our browser sending data.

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
 * Where each ATS stores résumé uploads (besides the application page's own origin).
 * Explicit destinations only: the provider's own domain, plus storage hosts that were actually
 * observed. No name-prefix wildcards (anyone can register an "ashby-…" or "grnhse-…" bucket).
 * - Greenhouse: bucket observed on a live job-boards.greenhouse.io form (2026-11-14).
 * - Ashby: no third-party storage host confirmed yet; add it explicitly (extraUploadOrigins /
 *   AUTO_APPLY_EXTRA_UPLOAD_HOSTS) after it is observed in a pilot.
 */
export const UPLOAD_HOSTS = {
  greenhouse: [/(^|\.)greenhouse\.io$/, /^grnhse-prod-jben-us-east-1\.s3\.amazonaws\.com$/],
  lever: [/(^|\.)lever\.co$/],
  ashby: [/(^|\.)ashbyhq\.com$/],
};
/** Employer résumé parsing / "autofill from résumé" endpoints: never needed, never allowed. */
export const PARSE_OR_AUTOFILL = /parse[-_]?resume|resume[-_]?pars|\/parse\b|autofill/i;
/** Application submission endpoints: never allowed, even with an authorized résumé inside. */
const SUBMIT = /submit|\/apply\b|\/applications?\b/i;
/** Upload-handle (metadata) steps some ATSs need before the file itself is sent. */
const UPLOAD_HANDLE_OPS = /^(ApiCreateFileUploadHandle|CreateFileUploadHandle|ResumeUploadHandle)$/;

/**
 * An authorized résumé upload: the request goes to the authorized employer's own upload hosts, carries the
 * exact authorized bytes (or is that ATS's upload-handle step), and is not parsing, autofill or a submission.
 */
function authorizedResumeUpload(req, url, share) {
  if (!share) return false;
  const hostOk = url.origin === share.origin || (UPLOAD_HOSTS[share.provider] ?? []).some(re => re.test(url.hostname)) ||
    (share.extraUploadOrigins ?? []).includes(url.origin);
  if (!hostOk || PARSE_OR_AUTOFILL.test(url.pathname) || SUBMIT.test(url.pathname)) return false;
  let ops = [];
  try { ops = [JSON.parse(req.postData() || 'null')].flat().filter(Boolean); } catch { /* not JSON */ }
  if (ops.length && ops.every(op => UPLOAD_HANDLE_OPS.test(op.operationName || ''))) return true;
  const body = req.postDataBuffer();
  if (!body || !share.bytes || body.indexOf(share.bytes) < 0) return false;
  // A multipart body that also carries applicant fields is a submission, not a file upload.
  return !/name="(email|first_name|last_name|name|phone)"/i.test(body.toString('latin1').slice(0, 20000));
}

/**
 * Install on a page. `local` (optional) serves a test origin from this machine:
 * { origin, fetch(path, req) -> Promise<{ status, contentType, body }> } (POST/PUT included once allowed).
 * `share` (optional) authorizes uploading ONE résumé: { origin, provider, bytes, extraUploadOrigins? }.
 * `allowed` (optional) records the transmissions that were let through.
 * `allowRequest` (optional) is an extra allowlist every request must pass first.
 * `release` (optional) returns true once the student has explicitly taken control of the browser:
 *   requests that passed `allowRequest` are then let through whatever their method.
 *
 * `target` may be a Page or a BrowserContext. Install it on the CONTEXT to cover every tab, popup
 * and redirect; a page-level guard does not apply to pages opened later.
 */
export async function installGuard(target, blocked, local = null, { share = null, allowed = [], allowRequest = null, release = null } = {}) {
  await target.route('**/*', async route => {
    const req = route.request();
    let url;
    try { url = new URL(req.url()); } catch { blocked.push('unparseable request'); return route.abort('blockedbyclient'); }
    if (allowRequest && !await allowRequest(req)) { blocked.push(describe(req)); return route.abort('blockedbyclient'); }
    const isLocal = local && (url.origin === local.origin || (local.extraOrigins ?? []).includes(url.origin));
    const read = ['GET', 'HEAD'].includes(req.method());
    const released = !read && release ? Boolean(await release(req)) : false;
    const upload = !read && !released && authorizedResumeUpload(req, url, share);
    if (upload) allowed.push(describe(req));
    if (isLocal && (read || upload || released)) {
      const r = await local.fetch(url.pathname + url.search, req, url.origin);
      return route.fulfill({ status: r.status, contentType: r.contentType, body: r.body });
    }
    if (!isLocal && (upload || released || isReadOnlyRequest(req))) return route.continue();
    blocked.push(describe(req));
    return route.abort('blockedbyclient');
  });
}
