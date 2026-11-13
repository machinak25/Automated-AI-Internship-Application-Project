import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchJson, normalized, opportunityType, plainText, safeUrl, dateOrNull, validateBoard } from '../common.mjs';
import { fetchGreenhouse } from '../greenhouse.mjs';
import { fetchLever } from '../lever.mjs';
import { fetchAshby } from '../ashby.mjs';
import { refreshBoard } from '../runner.mjs';

const board = { provider: 'greenhouse', boardId: 'example', company: 'Example', enabled: true, accessReviewed: true };
const noop = async () => {};
const gh = { id: 12, title: 'Software Engineering Intern', location: { name: 'New York' }, absolute_url: 'https://job-boards.greenhouse.io/example/jobs/12', content: '&lt;p&gt;Build software.&lt;/p&gt;' };
const leverJob = (id) => ({ id, text: 'Finance Internship', categories: { location: 'London', commitment: 'Intern' }, workplaceType: 'hybrid', hostedUrl: `https://jobs.lever.co/example/${id}`, applyUrl: `https://jobs.lever.co/example/${id}/apply`, descriptionPlain: 'Learn with our team.' });
const ashbyJob = { title: 'Research Intern', isListed: true, location: 'Remote', isRemote: true, employmentType: 'Intern', descriptionPlain: 'Research role', jobUrl: 'https://jobs.ashbyhq.com/example/posting-123', applyUrl: 'https://jobs.ashbyhq.com/example/posting-123/application', publishedAt: '2026-11-01T12:00:00Z' };
const row = normalized({ externalId: '12', title: 'Intern', sourceUrl: 'https://example.com/job', applicationUrl: 'https://example.com/apply' });
const snapshot = () => ({ complete: true, rows: [row], total: 10 });

test('student matching excludes incidental intern mentions and senior/internal roles', () => {
  for (const title of ['Software Intern', 'Summer Internship', 'Engineering Co-op', 'Working Student', 'Student Researcher']) assert.ok(opportunityType(title));
  for (const title of ['Internal Auditor', 'Senior Software Engineer', 'International Sales Manager']) assert.equal(opportunityType(title), null);
  assert.equal(normalized({ title: 'Senior Engineer', description: 'Mentor interns.' }), null);
});

test('HTML descriptions become inert text, including encoded markup', () => {
  assert.equal(plainText('&amp;lt;p&amp;gt;Hello &amp;amp; welcome&amp;lt;/p&amp;gt;'), 'Hello & welcome');
  assert.equal(plainText('<script>alert(1)</script><p>Actual role</p>'), 'Actual role');
});

test('unknown facts stay null and bad dates/unsafe links fail closed', () => {
  const row = normalized({ externalId: 'x', title: 'Intern', sourceUrl: 'https://example.com/job', applicationUrl: 'https://example.com/apply' });
  assert.equal(row.location, null);
  assert.equal(row.work_mode, null);
  assert.equal(row.published_at, null);
  assert.equal(row.application_deadline, null);
  for (const url of ['javascript:alert(1)', 'http://example.com', 'https://user:password@example.com', 'https://127.0.0.1/job']) assert.throws(() => safeUrl(url));
  assert.throws(() => dateOrNull('next Friday'));
});

test('source access review is required before enabling a board', () => {
  assert.throws(() => validateBoard({ ...board, accessReviewed: false }));
  assert.throws(() => validateBoard({ ...board, boardId: '../other' }));
});

test('429 Retry-After is honored and transient failures retry', async () => {
  const waits = [];
  let calls = 0;
  const data = await fetchJson('https://example.com', {
    fetcher: async () => ++calls === 1 ? new Response('', { status: 429, headers: { 'Retry-After': '3' } }) : Response.json({ jobs: [] }),
    sleep: async (ms) => waits.push(ms),
  });
  assert.deepEqual(data, { jobs: [] });
  assert.equal(calls, 2);
  assert.equal(waits[0], 3000);
});

test('long rate limits and permanent errors never cause aggressive retries', async () => {
  let waits = 0;
  await assert.rejects(fetchJson('https://example.com', { fetcher: async () => new Response('', { status: 429, headers: { 'Retry-After': '3600' } }), sleep: async () => waits++ }));
  assert.equal(waits, 0);
  let calls = 0;
  await assert.rejects(fetchJson('https://example.com', { fetcher: async () => { calls++; return new Response('', { status: 403 }); }, sleep: noop }));
  assert.equal(calls, 1);
});

test('invalid JSON and exhausted transient failures abort', async () => {
  await assert.rejects(fetchJson('https://example.com', { fetcher: async () => new Response('<html>Error</html>') }));
  let calls = 0;
  await assert.rejects(fetchJson('https://example.com', { fetcher: async () => { calls++; throw new Error('offline'); }, sleep: noop }));
  assert.equal(calls, 4);
});

test('Greenhouse imports publication/deadline from details and leaves work mode unknown', async () => {
  const result = await fetchGreenhouse(board, { sleep: noop, get: async url => url.endsWith('/12') ? { ...gh, first_published: '2026-11-01T12:00:00Z', application_deadline: '2026-12-01T23:59:00Z' } : { jobs: [gh, { id: 13, title: 'Senior Engineer' }], meta: { total: 2 } } });
  assert.equal(result.total, 2);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].external_id, '12');
  assert.equal(result.rows[0].work_mode, null);
  assert.equal(result.rows[0].application_deadline, '2026-12-01T23:59:00.000Z');
});

test('Greenhouse incomplete totals and failed details cannot be treated as complete', async () => {
  await assert.rejects(fetchGreenhouse(board, { get: async () => ({ jobs: [gh], meta: { total: 2 } }) }));
  await assert.rejects(fetchGreenhouse(board, { sleep: noop, get: async url => { if (url.endsWith('/12')) throw new Error('404'); return { jobs: [gh], meta: { total: 1 } }; } }));
});

test('large Greenhouse boards list lightweight metadata while matching internships still fetch full details',async()=>{
  const calls=[];
  const result=await fetchGreenhouse(board,{sleep:noop,get:async url=>{
    calls.push(url);
    if(url.endsWith('/12'))return {...gh,content:'Full internship description from the required detail request.'};
    assert.equal(new URL(url).search,'');
    return {jobs:[{id:12,title:gh.title},{id:13,title:'Senior Engineer'}],meta:{total:2}};
  }});
  assert.equal(calls.length,2);assert.match(result.rows[0].description,/Full internship description/);
});

test('Lever paginates through an empty final page and verifies a second snapshot', async () => {
  const calls = [];
  const result = await fetchLever({ ...board, provider: 'lever', region: 'eu' }, { pageSize: 1, sleep: noop, get: async url => { calls.push(url); return Number(new URL(url).searchParams.get('skip')) === 0 ? [leverJob('a')] : []; } });
  assert.equal(calls.length, 4);
  assert.ok(calls[0].startsWith('https://api.eu.lever.co/'));
  assert.equal(result.rows[0].work_mode, 'hybrid');
  assert.equal(result.rows[0].published_at, null);
});

test('Lever rejects changing, repeated, and truncated pagination', async () => {
  let round = 0;
  await assert.rejects(fetchLever(board, { sleep: noop, get: async () => [leverJob(String(round++))] }));
  await assert.rejects(fetchLever(board, { sleep: noop, pageSize: 1, get: async () => [leverJob('repeated')] }));
  await assert.rejects(fetchLever(board, { sleep: noop, pageSize: 1, maxPages: 1, get: async () => [leverJob('a')] }));
});

test('Ashby skips unlisted posts and uses the stable job URL posting ID', async () => {
  const result = await fetchAshby({ ...board, provider: 'ashby' }, { get: async () => ({ jobs: [ashbyJob, { ...ashbyJob, isListed: false }] }) });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].external_id, 'posting-123');
  assert.equal(result.rows[0].work_mode, 'remote');
  assert.equal(result.rows[0].category, 'research');
  assert.equal(result.rows[0].application_deadline, null);
});

test('Ashby missing visibility or mismatched URLs abort the refresh', async () => {
  await assert.rejects(fetchAshby(board, { get: async () => ({ jobs: [{ ...ashbyJob, isListed: undefined }] }) }));
  await assert.rejects(fetchAshby(board, { get: async () => ({ jobs: [{ ...ashbyJob, jobUrl: 'https://jobs.ashbyhq.com/other/id' }] }) }));
});

test('dry runs never call the database and failed boards never deactivate anything', async () => {
  let writes = 0;
  const client = { rpc: async () => { writes++; return { data: { refreshed: 0 }, error: null }; } };
  const result = await refreshBoard(board, { client, importer: async () => snapshot() });
  assert.equal(result.dryRun, true);
  assert.equal(writes, 0);
  await assert.rejects(refreshBoard(board, { write: true, client, importer: async () => { throw new Error('incomplete source'); } }));
  assert.equal(writes, 0);
});

test('successful nonempty boards use one upsert-only versioned RPC; failed RPCs propagate', async () => {
  const calls = [];
  await refreshBoard(board, { write: true, importer: async () => snapshot(), client: { rpc: async (...args) => { calls.push(args); return { data: { refreshed: 1, deactivated: 0, would_deactivate: 2 }, error: null }; } } });
  assert.equal(calls.length, 1);
  // After migration 0006 the manual importer uses its own function, separate from the pipeline.
  assert.equal(calls[0][0], 'manual_refresh_internship_board');
  assert.equal(calls[0][1].p_listings.version, 2);
  assert.equal(calls[0][1].p_listings.reconcile, false);
  assert.equal(calls[0][1].p_listings.expected_removals, null);
  assert.deepEqual(calls[0][1].p_listings.rows, [row]);
  await assert.rejects(refreshBoard(board, { write: true, importer: async () => snapshot(), client: { rpc: async () => ({ error: { code: '23514' } }) } }));
});

test('manual importer falls back to the 0004 function only when 0006 is not installed, never after a real error', async () => {
  const run = async errors => {
    const calls = [];
    const client = { rpc: async (name, args) => { calls.push([name, args]); const error = errors.shift(); return error ? { data: null, error } : { data: { refreshed: 1, deactivated: 0, would_deactivate: 0 }, error: null }; } };
    const result = await refreshBoard(board, { write: true, importer: async () => snapshot(), client }).catch(error => error);
    return { calls, result };
  };
  const missing = await run([{ code: 'PGRST202' }]);
  assert.deepEqual(missing.calls.map(c => c[0]), ['manual_refresh_internship_board', 'refresh_internship_board']);
  assert.deepEqual(missing.calls[0][1], missing.calls[1][1], 'identical payload');
  assert.equal(missing.result.refreshed, 1);
  for (const code of ['P0001', '42501', '23514', undefined]) {
    const failed = await run([{ code, message: 'refused' }]);
    assert.equal(failed.calls.length, 1, `no retry or fallback after ${code}`);
    assert.ok(failed.result instanceof Error);
  }
});
