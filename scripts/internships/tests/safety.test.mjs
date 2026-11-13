import assert from 'node:assert/strict';
import { readFile, readdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { backendConfig, createBackendClient, restrictedBackendFetch } from '../backend.mjs';
import { main } from '../import.mjs';
import { fetchJson, normalized, validateSnapshot } from '../common.mjs';
import { fetchGreenhouse } from '../greenhouse.mjs';
import { fetchLever } from '../lever.mjs';
import { fetchAshby } from '../ashby.mjs';
import { refreshBoard } from '../runner.mjs';

const board = { provider: 'greenhouse', boardId: 'example', company: 'Example', enabled: true, accessReviewed: true };
const row = normalized({ externalId: 'x', title: 'Engineering Intern', sourceUrl: 'https://example.com/job', applicationUrl: 'https://example.com/apply' });
const snapshot = { complete: true, total: 3, rows: [row] };
const fakeKey = 'sb_secret_UNIT_TEST_ONLY_not_a_real_key';
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: fakeKey };
const config = async () => ({ boards: [board] });

test('partial HTTP responses and HTTP 200 error envelopes cannot become snapshots', async () => {
  for (const response of [
    Response.json({ jobs: [row] }, { status: 206 }),
    Response.json({ jobs: [row] }, { headers: { 'Content-Range': '0-0/20' } }),
    Response.json({ jobs: [row], success: false }),
    Response.json({ jobs: [row], error: 'upstream failure' }),
  ]) {
    await assert.rejects(fetchJson('https://example.com', { fetcher: async () => response }));
  }
});

test('empty, zero-match, incomplete, inconsistent, malformed and duplicate snapshots never reach SQL', async () => {
  const invalid = [
    { complete: true, total: 0, rows: [] },
    { complete: true, total: 5, rows: [] },
    { total: 3, rows: [row] },
    { complete: false, total: 3, rows: [row] },
    { complete: true, total: 0, rows: [row] },
    { complete: true, total: -1, rows: [row] },
    { complete: true, total: 1.5, rows: [row] },
    { complete: true, total: 3, rows: [row, row] },
    { complete: true, total: 3, rows: [null] },
    { complete: true, total: 3, rows: [{ ...row, application_url: 'javascript:alert(1)' }] },
    { complete: true, total: 3, rows: [{ ...row, title: '' }] },
  ];
  let calls = 0;
  for (const bad of invalid) {
    assert.throws(() => validateSnapshot(bad));
    for (const write of [false, true]) {
      await assert.rejects(refreshBoard(board, { write, client: { rpc: async () => { calls++; } }, importer: async () => bad }));
    }
  }
  assert.equal(calls, 0);
});

test('all provider-valid HTTP 200 empty arrays are blocked by the runner', async () => {
  for (const [provider, importer] of [
    ['greenhouse', b => fetchGreenhouse(b, { get: async () => ({ jobs: [], meta: { total: 0 } }) })],
    ['lever', b => fetchLever(b, { get: async () => [], sleep: async () => {} })],
    ['ashby', b => fetchAshby(b, { get: async () => ({ jobs: [] }) })],
  ]) {
    let called = false;
    await assert.rejects(refreshBoard({ ...board, provider }, { write: true, importer, client: { rpc: async () => { called = true; } } }));
    assert.equal(called, false);
  }
});

test('reconciliation requires writing and an exact removal count, then passes it explicitly', async () => {
  let calls = 0;
  const client = { rpc: async (_name, payload) => {
    calls++;
    assert.equal(payload.p_listings.reconcile, true);
    assert.equal(payload.p_listings.expected_removals, 1);
    return { data: { refreshed: 1, deactivated: 1, would_deactivate: 1 }, error: null };
  } };
  for (const options of [{ reconcile: true }, { write: true, reconcile: true, expectedRemovals: -1 }, { write: true, expectedRemovals: 1 }]) {
    await assert.rejects(refreshBoard(board, { ...options, client, importer: async () => snapshot }));
  }
  assert.equal(calls, 0);
  await refreshBoard(board, { write: true, reconcile: true, expectedRemovals: 1, client, importer: async () => snapshot });
  assert.equal(calls, 1);
});

test('legacy SQL rejection is not retried with the unsafe bare-array protocol', async () => {
  let calls = 0;
  await assert.rejects(refreshBoard(board, { write: true, importer: async () => snapshot, client: { rpc: async (_name, args) => {
    calls++;
    assert.equal(args.p_listings.version, 2);
    return { error: { code: 'P0001', message: `unsafe diagnostic ${fakeKey}` } };
  } } }));
  assert.equal(calls, 1);
});

test('unexpected SDK/configuration errors and response fields never leak into CLI logs', async () => {
  const logs = [];
  const base = { env, args: ['--provider', 'greenhouse', '--board', 'example', '--write'], loadConfig: config,
    createClient: async () => { throw new Error(`SDK error ${fakeKey}`); }, log: x => logs.push(x), logError: x => logs.push(x) };
  assert.equal(await main(base), 1);
  assert.equal(await main({ ...base, createClient: async () => ({}), runBoard: async () => { throw new Error(`Transport ${fakeKey}`); } }), 1);
  assert.equal(await main({ ...base, createClient: async () => ({}), runBoard: async () => ({ dryRun: false, published: 3, matched: 1, refreshed: 1, deactivated: 0, password: fakeKey }) }), 0);
  assert.equal(await main({ ...base, loadConfig: async () => { throw new Error(fakeKey); } }), 1);
  assert.ok(!logs.join('\n').includes(fakeKey));
});

test('dry-run CLI never constructs a credentialed backend client', async () => {
  let created = false;
  const code = await main({ args: [], env, loadConfig: config,
    createClient: async () => { created = true; },
    runBoard: async (_board, options) => { assert.equal(options.write, false); return { dryRun: true, published: 3, matched: 1 }; },
    log: () => {}, logError: () => {} });
  assert.equal(code, 0);
  assert.equal(created, false);
});

test('CLI requires one explicit board for reconciliation before any network operation', async () => {
  for (const args of [['--reconcile'], ['--write', '--reconcile', '--expected-removals', '0'], ['--write', '--expected-removals', '0']]) {
    const code = await main({ args, env, loadConfig: async () => { assert.fail('must validate before loading boards'); }, logError: () => {} });
    assert.equal(code, 1);
  }
});

test('only backend environment names are accepted; destination and key types are checked', () => {
  assert.equal(backendConfig(env).origin, env.SUPABASE_URL);
  assert.throws(() => backendConfig({ NEXT_PUBLIC_SUPABASE_URL: env.SUPABASE_URL, NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: fakeKey }));
  for (const url of ['http://example.supabase.co', 'https://evil.example', 'https://example.supabase.co.evil.example', 'https://user:pass@example.supabase.co', 'https://example.supabase.co/path', 'https://example.supabase.co?token=x']) {
    assert.throws(() => backendConfig({ ...env, SUPABASE_URL: url }));
  }
  assert.throws(() => backendConfig({ ...env, SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_FAKE_PUBLIC_KEY' }));
  const token = role => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'UNIT_TEST_ONLY'].join('.');
  assert.throws(() => backendConfig({ ...env, SUPABASE_SERVICE_ROLE_KEY: token('anon') }));
  assert.ok(backendConfig({ ...env, SUPABASE_SERVICE_ROLE_KEY: token('service_role') }));
});

test('backend requests cannot send credentials to other origins, paths, or redirects', async () => {
  const calls = [];
  const guarded = restrictedBackendFetch(env.SUPABASE_URL, async (...args) => { calls.push(args); return Response.json({}); });
  await assert.rejects(guarded('https://evil.example/rest/v1/rpc/refresh_internship_board', { headers: { apikey: fakeKey } }));
  await assert.rejects(guarded(env.SUPABASE_URL + '/auth/v1/token', {}));
  assert.equal(calls.length, 0);
  await guarded(env.SUPABASE_URL + '/rest/v1/rpc/refresh_internship_board', { method: 'POST', redirect: 'follow' });
  assert.equal(calls[0][1].redirect, 'error');
  for (const path of ['manual_refresh_internship_board', 'internship_pipeline_v2']) await guarded(`${env.SUPABASE_URL}/rest/v1/rpc/${path}`, { method: 'POST' });
  for (const path of ['pipeline_admin_overview', 'internship_pipeline_v2?select=*', 'exec_sql']) await assert.rejects(guarded(`${env.SUPABASE_URL}/rest/v1/rpc/${path}`, { method: 'POST' }));
  assert.equal(calls.length, 3);
});

test('actual SDK client builds its RPC with fake backend credentials and redirects disabled', async () => {
  const requests = [];
  const client = await createBackendClient(env, async (url, init) => {
    requests.push({ url: String(url), init });
    return Response.json({ refreshed: 1, deactivated: 0, would_deactivate: 0 });
  });
  assert.equal(requests.length, 0);
  const response = await client.rpc('refresh_internship_board', { p_listings: { version: 2 } });
  assert.equal(response.error, null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, env.SUPABASE_URL + '/rest/v1/rpc/refresh_internship_board');
  assert.equal(new Headers(requests[0].init.headers).get('apikey'), fakeKey);
  assert.equal(requests[0].init.redirect, 'error');
});

test('npm uses the root importer env file and Node loads only that explicit path', async () => {
  const pkg = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['internships:import'], 'node --env-file-if-exists=.env.importers.local scripts/internships/import.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'applyra-env-test-'));
  try {
    await writeFile(join(dir, '.env.importers.local'), 'SUPABASE_URL=https://root-test.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_SYNTHETIC_ROOT_FIXTURE\n');
    const childEnv = { ...process.env };
    delete childEnv.SUPABASE_URL;
    delete childEnv.SUPABASE_SERVICE_ROLE_KEY;
    delete childEnv.NODE_OPTIONS;
    const result = spawnSync(process.execPath, ['--env-file-if-exists=.env.importers.local', '-e', 'if(process.env.SUPABASE_URL!=="https://root-test.supabase.co"||process.env.SUPABASE_SERVICE_ROLE_KEY!=="sb_secret_SYNTHETIC_ROOT_FIXTURE")process.exit(1)'], { cwd: dir, env: childEnv, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, '');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('frontend source has no backend credential names or imports from importer scripts', async () => {
  async function scan(dir) {
    for (const file of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, file.name);
      if (file.isDirectory()) await scan(path);
      else if (/\.[cm]?[jt]sx?$/.test(file.name)) {
        const text = await readFile(path, 'utf8');
        assert.doesNotMatch(text, /SUPABASE_SERVICE_ROLE_KEY|sb_secret_|scripts\/internships|internships\/backend/);
      }
    }
  }
  await scan(new URL('../../../src', import.meta.url).pathname);
});
