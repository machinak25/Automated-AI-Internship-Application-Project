// Server-side security controls: authentication before bodies, strict sizes, client address behind
// a trusted proxy, pre-authentication limits, health check, privacy-conscious logs and fail-safe
// configuration. Local HTTP only; identity/store are test doubles. No credentials or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { setup, JOB } from './support.mjs';
import { handler, configuration } from '../server.mjs';
import { clientIp, memoryLimiter, safeLogger, parseUploadHosts, userRef, routeName } from '../security.mjs';

const ORIGIN = 'http://localhost:3000';
async function serve(t, options = {}) {
  const logs = [];
  const server = http.createServer(handler(t.service, { origins: [ORIGIN], pepper: 'synthetic-pepper-for-tests-only-0123456789', log: (event, fields) => logs.push({ event, ...fields }), ...options }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { base: `http://127.0.0.1:${server.address().port}`, logs, close: async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); } };
}
const headers = (jwt = 'a', extra = {}) => ({ Origin: ORIGIN, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', ...extra });

test('client address: only the entry appended by the trusted proxy is used; client-supplied values never are', () => {
  const req = (xff, socket = '10.0.0.7') => ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: socket } });
  assert.equal(clientIp(req('1.2.3.4'), 0), '10.0.0.7', 'no trusted proxy: header ignored entirely');
  assert.equal(clientIp(req('203.0.113.9'), 1), '203.0.113.9');
  assert.equal(clientIp(req('6.6.6.6, 7.7.7.7, 203.0.113.9'), 1), '203.0.113.9', 'spoofed left-hand entries are ignored');
  assert.equal(clientIp(req('6.6.6.6, 203.0.113.9, 10.1.1.1'), 2), '203.0.113.9', 'two trusted hops');
  assert.equal(clientIp(req('2001:db8::1'), 1), '2001:db8::1');
  assert.equal(clientIp(req(undefined), 1), null, 'request did not come through the proxy');
  assert.equal(clientIp(req('203.0.113.9'), 2), null, 'fewer hops than configured');
  assert.equal(clientIp(req('not-an-ip'), 1), null);
});

test('authentication and approval happen before any request body is read; sizes are strictly limited', async () => {
  const t = await setup(); const s = await t.service.create(t.user, { internshipId: JOB }); const { base, close } = await serve(t);
  let read = 0; const original = t.service.coverUpload; t.service.coverUpload = async (...a) => { read++; return original(...a); };
  const big = JSON.stringify({ name: 'x.pdf', mimeType: 'application/pdf', base64: 'A'.repeat(900000) });
  try {
    for (const jwt of ['invalid', 'd', 'c']) {
      const started = Date.now();
      const r = await fetch(`${base}/sessions/${s.id}/cover-upload`, { method: 'POST', headers: headers(jwt), body: big }).catch(e => ({ status: `closed:${e.cause?.code ?? e.message}` }));
      // Refused from the headers alone: either the early status arrives, or the connection is closed mid-upload.
      assert.ok([401, 403].includes(r.status) || /closed/.test(String(r.status)), `${jwt}: ${r.status}`);
      assert.ok(Date.now() - started < 5000);
    }
    assert.equal(read, 0, 'the upload handler never ran for unauthenticated or unapproved callers');
    // Approved caller: ordinary routes accept at most 64 KB; a declared oversize body is refused before reading.
    const tooBig = await fetch(`${base}/sessions`, { method: 'POST', headers: headers('a'), body: JSON.stringify({ internshipId: JOB, pad: 'x'.repeat(70000) }) })
      .catch(e => ({ status: `closed:${e.cause?.code ?? e.message}` }));
    assert.ok(tooBig.status === 413 || /closed/.test(String(tooBig.status)), String(tooBig.status));
    const notJson = await fetch(`${base}/sessions`, { method: 'POST', headers: { ...headers('a'), 'Content-Type': 'text/plain' }, body: 'x' });
    assert.equal(notJson.status, 415);
    assert.equal((await fetch(`${base}/sessions/${s.id}/answer`, { method: 'POST', headers: headers('a'), body: '[1,2]' })).status, 400);
    assert.equal((await fetch(`${base}/sessions/${s.id}/__proto__`, { method: 'POST', headers: headers('a'), body: '{}' })).status, 404);
    assert.equal((await fetch(`${base}/preparation?x=1`, { headers: headers('a') })).status, 400);
  } finally { await close(); }
});

test('health check, retired password endpoint and pre-authentication limits behind a trusted proxy', async () => {
  const t = await setup(); let authCalls = 0; const original = t.service.protect; t.service.protect = async jwt => { authCalls++; return original(jwt); };
  const { base, close, logs } = await serve(t, { proxyHops: 1 });
  const via = (ip, jwt = 'a', spoof = '') => headers(jwt, { 'X-Forwarded-For': `${spoof}${ip}` });
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200); assert.deepEqual(await health.json(), { ok: true });
    assert.equal((await fetch(`${base}/preparation`, { headers: headers('a') })).status, 400, 'not through the configured proxy');
    assert.equal((await fetch(`${base}/preparation`, { headers: via('203.0.113.5') })).status, 200);
    // 30 failed sign-ins from one real client address, while it rotates forged left-hand entries.
    for (let i = 0; i < 30; i++) assert.equal((await fetch(`${base}/preparation`, { headers: via('198.51.100.7', 'invalid', `9.9.9.${i}, `) })).status, 401);
    const before = authCalls;
    assert.equal((await fetch(`${base}/preparation`, { headers: via('198.51.100.7', 'invalid', '8.8.8.8, ') })).status, 429);
    assert.equal((await fetch(`${base}/preparation`, { headers: via('198.51.100.7', 'a', '1.1.1.1, ') })).status, 429, 'blocked before any identity lookup');
    assert.equal(authCalls, before, 'no authentication call once the address is limited');
    assert.equal((await fetch(`${base}/preparation`, { headers: via('203.0.113.5') })).status, 200, 'other clients are unaffected');
    const unlock = await fetch(`${base}/beta/unlock`, { method: 'POST', headers: via('203.0.113.5'), body: JSON.stringify({ password: 'previously-disclosed' }) });
    assert.equal(unlock.status, 410);
    // Logs: structured, pseudonymous, and free of addresses, tokens and bodies.
    const text = JSON.stringify(logs);
    assert.ok(logs.some(l => l.event === 'request' && l.route === '/preparation' && l.status === 200 && /^[a-f0-9]{16}$/.test(l.user)));
    for (const secret of ['203.0.113.5', '198.51.100.7', 'Bearer', 'previously-disclosed', '11111111-1111-4111-8111-111111111111']) assert.equal(text.includes(secret), false, secret);
    assert.equal(logs.some(l => l.route === '/healthz'), false);
  } finally { await close(); }
});

test('logger, limiter and upload-host configuration are strict', () => {
  const lines = []; const log = safeLogger(line => lines.push(JSON.parse(line)));
  log('request', { route: '/sessions/:id/live', status: 200, user: 'abcd', url: 'https://live.browser-use.com/secret', body: { a: 1 }, reason: 'https://live.browser-use.com/secret?x=1', code: 'student@example.edu' });
  assert.deepEqual(Object.keys(lines[0]).sort(), ['at', 'code', 'event', 'reason', 'route', 'status', 'user']);
  assert.equal(lines[0].reason, '[redacted]'); assert.equal(lines[0].code, '[redacted]'); assert.equal(JSON.stringify(lines).includes('secret'), false);
  assert.equal(routeName('/sessions/33333333-3333-4333-8333-333333333333/fill'), '/sessions/:id/fill');
  assert.notEqual(userRef('u1', 'pepper-a'), userRef('u1', 'pepper-b'));
  let now = 0; const limiter = memoryLimiter({ clock: () => now, maxKeys: 2 });
  assert.equal(limiter.take('a', 1, 60), true); assert.equal(limiter.take('a', 1, 60), false);
  assert.equal(limiter.take('b', 1, 60), true); assert.equal(limiter.take('c', 1, 60), false, 'fails closed when full');
  now = 61000; assert.equal(limiter.take('c', 1, 60), true, 'expired entries are reclaimed');
  assert.deepEqual(parseUploadHosts('ashby:exact-bucket.s3.amazonaws.com'), { greenhouse: [], lever: [], ashby: ['exact-bucket.s3.amazonaws.com'] });
  for (const bad of ['ashby:*.s3.amazonaws.com', 'ashby:bucket.s3.amazonaws.com/path', 'other:host.example.com', 'ashby:host:443', 'ashby:localhost'])
    assert.throws(() => parseUploadHosts(bad), e => e.code === 'invalid_upload_host_configuration', bad);
});

test('configuration fails closed: missing or unsafe security settings stop the backend', () => {
  const jwt = role => `x.${Buffer.from(JSON.stringify({ role, ref: 'abcdefghijklmnopqrst' })).toString('base64url')}.y`;
  const good = { AUTO_APPLY_ENABLED: 'true', AUTO_APPLY_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: jwt('anon'), SUPABASE_SERVICE_ROLE_KEY: jwt('service_role'), BROWSER_USE_API_KEY: 'synthetic', OPENAI_API_KEY: 'synthetic',
    OPENAI_MODEL: 'gpt-6-luna', AUTO_APPLY_ALLOWED_ORIGINS: 'http://localhost:3000', AUTO_APPLY_IP_PEPPER: 'p'.repeat(32) };
  const fails = (patch, code) => assert.throws(() => configuration({ ...good, ...patch }), e => e.code === code, code);
  const local = configuration(good);
  assert.deepEqual([local.host, local.proxyHops, local.allowLive, local.retiredPasswordPresent], ['127.0.0.1', 0, false, false]);
  assert.equal(configuration({ ...good, AUTO_APPLY_BETA_PASSWORD_HASH: 'scrypt:anything' }).retiredPasswordPresent, true, 'old hash is ignored, never used');
  fails({ AUTO_APPLY_ENABLED: 'false' }, 'beta_disabled');
  fails({ AUTO_APPLY_DISABLE_PASSWORD: 'true' }, 'open_beta_switch_retired');
  fails({ AUTO_APPLY_TRUST_PROXY: 'true' }, 'legacy_proxy_switch_retired');
  fails({ AUTO_APPLY_IP_PEPPER: 'short' }, 'strong_ip_pepper_required');
  fails({ OPENAI_MODEL: 'gpt-5.4-mini' }, 'luna_only');
  fails({ SUPABASE_SERVICE_ROLE_KEY: jwt('anon') }, 'backend_control_key_required');
  fails({ SUPABASE_PUBLISHABLE_KEY: jwt('service_role') }, 'publishable_user_key_required');
  fails({ SUPABASE_URL: 'https://otherprojectrefxxxxxx.supabase.co' }, 'explicit_project_pin_required');
  fails({ AUTO_APPLY_ALLOWED_ORIGINS: 'http://example.com' }, 'invalid_allowed_origin');
  fails({ AUTO_APPLY_TRUSTED_PROXY_HOPS: 'many' }, 'invalid_trusted_proxy_hops');
  fails({ AUTO_APPLY_EXTRA_UPLOAD_HOSTS: 'ashby:*.amazonaws.com' }, 'invalid_upload_host_configuration');
  // A TEST configuration can name projects it must never use (e.g. MAIN): a match stops startup.
  fails({ AUTO_APPLY_FORBIDDEN_PROJECT_REFS: 'abcdefghijklmnopqrst' }, 'forbidden_project');
  fails({ AUTO_APPLY_FORBIDDEN_PROJECT_REFS: 'not-a-ref' }, 'invalid_forbidden_project_refs');
  assert.equal(configuration({ ...good, AUTO_APPLY_FORBIDDEN_PROJECT_REFS: 'zzzzzzzzzzzzzzzzzzzz' }).proxyHops, 0);
  // Publicly reachable: the proxy topology and HTTPS origins must be stated explicitly.
  const hosted = { AUTO_APPLY_HOST: '0.0.0.0', AUTO_APPLY_ALLOWED_ORIGINS: 'https://applyra.example' };
  fails(hosted, 'trusted_proxy_hops_required');
  fails({ ...hosted, AUTO_APPLY_TRUSTED_PROXY_HOPS: '1', AUTO_APPLY_ALLOWED_ORIGINS: 'https://applyra.example,http://localhost:3000' }, 'https_origin_required_for_public_host');
  assert.equal(configuration({ ...good, ...hosted, AUTO_APPLY_TRUSTED_PROXY_HOPS: '1' }).proxyHops, 1);
});
