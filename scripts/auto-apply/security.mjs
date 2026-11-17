import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { isIP } from 'node:net';
const scrypt = promisify(scryptCallback);
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export class BetaError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
export const requireThat = (condition, code, status = 400) => { if (!condition) throw new BetaError(code, status); };
export const ipKey = (ip, pepper) => createHmac('sha256', pepper).update(ip).digest('hex');
export async function hashPassword(password) {
  const salt = randomBytes(32).toString('hex');
  const key = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt:32768:8:1:${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(password, encoded) {
  requireThat(typeof password === 'string' && password.length <= 200, 'invalid_beta_password', 403);
  requireThat(/^scrypt:32768:8:1:[a-f0-9]{64}:[a-f0-9]{128}$/.test(encoded ?? ''), 'beta_not_configured', 503);
  const [, , , , salt, expected] = encoded.split(':');
  const key = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}
export function targetFromListing(job) {
  requireThat(job && ['greenhouse','lever','ashby'].includes(job.provider), 'unsupported_application');
  const url = new URL(job.application_url);
  requireThat(url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash, 'unsupported_application');
  const parts = url.pathname.split('/').filter(Boolean);
  const hosts = { greenhouse: ['boards.greenhouse.io','job-boards.greenhouse.io'], lever: ['jobs.lever.co'], ashby: ['jobs.ashbyhq.com'] };
  requireThat(hosts[job.provider].includes(url.hostname), 'unsupported_application');
  requireThat(parts[0] === job.board_id && parts.every(p => !/%|\.\./.test(p)), 'application_identity_mismatch');
  const expected = job.provider === 'greenhouse' ? ['jobs', String(job.external_id)] : [String(job.external_id)];
  requireThat(expected.every((p,i) => parts[i+1] === p) && parts.length <= expected.length+2
    && (parts.length === expected.length+1 || ['apply','application'].includes(parts.at(-1))), 'application_identity_mismatch');
  // Only ATS-owned application URLs tied to the listing's actual board and posting ID.
  // No arbitrary URLs, custom employer domains, IP addresses or redirects to other jobs.
  url.search = '';
  return { provider: job.provider, company: job.company, title: job.title, location: job.location,
    description: String(job.description ?? '').slice(0,6000), internshipId: job.id,
    boardId: job.board_id, externalId: String(job.external_id), url: url.href };
}
export function inApplicationScope(value, target) {
  try { targetFromListing({ ...target, application_url: value, board_id: target.boardId, external_id: target.externalId }); return true; }
  catch { return false; }
}
export function questionIdentity(field) {
  return sha256(JSON.stringify([field.label,field.group??'',field.name,field.kind,field.inputType??'',field.required,field.options??[]]));
}
export function publicError(error) {
  return error instanceof BetaError ? { error: error.code } : { error: 'operation_failed' };
}

// ---------------------------------------------------------------------------
// Client address behind a documented reverse proxy.
// `hops` = number of trusted proxies in front of this process (0 = none).
// Each trusted proxy APPENDS the address it received the request from, so the
// client is the entry `hops` from the RIGHT of X-Forwarded-For. Everything
// further left is supplied by the client and is never trusted. With hops = 0
// the header is ignored entirely. Returns null when the header does not match
// the configured topology (callers reject the request).
// ---------------------------------------------------------------------------
export function clientIp(req, hops = 0) {
  if (!hops) return req.socket?.remoteAddress ?? null;
  const entries = String(req.headers['x-forwarded-for'] ?? '').split(',').map(v => v.trim()).filter(Boolean);
  if (entries.length < hops) return null;
  const value = entries.at(-hops).replace(/^\[(.*)\]$/, '$1');
  return isIP(value) ? value : null;
}
/** Pseudonymous reference for logs: stable per user, not reversible without the pepper. */
export const userRef = (userId, pepper) => createHmac('sha256', pepper).update(`user:${userId}`).digest('hex').slice(0, 16);
export const routeName = url => String(url).split('?')[0].replace(/[a-f0-9]{8}-[a-f0-9-]{27}/gi, ':id').slice(0, 80);

/** In-process fixed-window limiter for pre-authentication traffic (single instance by design). Fails closed when full. */
export function memoryLimiter({ clock = Date.now, maxKeys = 20000 } = {}) {
  const buckets = new Map();
  const live = key => { const b = buckets.get(key); return b && b.reset > clock() ? b : null; };
  const prune = () => { const now = clock(); for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k); };
  return {
    take(key, limit, seconds) {
      let b = live(key);
      if (!b) {
        if (buckets.size >= maxKeys) prune();
        if (buckets.size >= maxKeys) return false;
        b = { hits: 0, reset: clock() + seconds * 1000 }; buckets.set(key, b);
      }
      return ++b.hits <= limit;
    },
    count: key => live(key)?.hits ?? 0,
    prune, size: () => buckets.size,
  };
}

// Structured, privacy-conscious logs: a fixed set of short fields only. No bodies,
// answers, file names, IP addresses, tokens, e-mail addresses or URLs are ever logged.
const LOG_FIELDS = new Set(['route', 'method', 'status', 'ms', 'code', 'user', 'attempt', 'count', 'reason', 'signal']);
export function safeLogger(write = line => console.log(line)) {
  return (event, fields = {}) => {
    const out = { at: new Date().toISOString(), event: String(event).replace(/[^\w.-]/g, '_').slice(0, 60) };
    for (const [key, value] of Object.entries(fields)) {
      if (!LOG_FIELDS.has(key) || value == null) continue;
      if (typeof value === 'number' || typeof value === 'boolean') { out[key] = value; continue; }
      const text = String(value);
      out[key] = /:\/\/|@/.test(text) ? '[redacted]' : text.replace(/[^\w:./-]/g, '_').slice(0, 80);
    }
    try { write(JSON.stringify(out)); } catch { /* logging must never break a request */ }
  };
}

/**
 * Explicit extra upload destinations, e.g. "greenhouse:uploads.example-bucket.s3.amazonaws.com".
 * Exact host names only: no wildcards, patterns, ports or paths.
 */
export function parseUploadHosts(value) {
  const hosts = { greenhouse: [], lever: [], ashby: [] };
  for (const item of String(value ?? '').split(',').map(v => v.trim()).filter(Boolean)) {
    const [provider, host, ...rest] = item.split(':');
    requireThat(!rest.length && Object.hasOwn(hosts, provider) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host ?? '') && host.length <= 200,
      'invalid_upload_host_configuration', 503);
    hosts[provider].push(host);
  }
  return hosts;
}
