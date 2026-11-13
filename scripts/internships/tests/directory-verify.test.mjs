// Offline tests for incremental directory verification. Synthetic fixtures only;
// every HTTP response below is fabricated and no network request is made.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CSV_FILE, MAX_ALLOWLIST, approveDirectoryDiscovery, classifyFailure, displayNameOf, dueBoards, eligibleBoards, keyOf, mergeDirectory,
  parseArgs, preparePipelineConfig, probeBoard, recordResult, runVerification, seedFromPilot, shardOf,
} from '../directory-verify.mjs';
import { directoryFeedRows, directoryRows, DIRECTORY_ATTRIBUTION } from '../directory.mjs';
import { fetchJson } from '../common.mjs';
import { validateConfig } from '../source-policy.mjs';

const COMMIT = 'b'.repeat(40);
const CSV_URL = `https://raw.githubusercontent.com/fyrosofttech/lastroundai-hiring-data/${COMMIT}/ats-directory/${CSV_FILE}`;
const header = 'ats_vendor,company_name,board_slug,last_crawled\n';
const noSleep = async () => {};

/** Fabricated provider responses keyed by URL. */
function fakeApi(routes) {
  const calls = [];
  const fetcher = async url => {
    calls.push(String(url));
    const route = routes(String(url));
    if (typeof route === 'number') return new Response('{}', { status: route });
    if (route instanceof Error) throw route;
    return Response.json(route);
  };
  return { fetcher, calls };
}

const ghJobs = titles => ({ jobs: titles.map((title, i) => ({ id: i + 1, title })), meta: { total: titles.length } });

async function workspace(rows) {
  const dir = await mkdtemp(join(tmpdir(), 'applyra-dirverify-'));
  const source = join(dir, 'source');
  await mkdir(source);
  await writeFile(join(source, CSV_FILE), header + rows.join('\n'));
  await writeFile(join(source, 'LICENSE'), `Creative Commons Attribution 4.0 International. Credit ${DIRECTORY_ATTRIBUTION.study}`);
  await writeFile(join(source, 'provenance.json'), JSON.stringify({ commit: COMMIT, files: [{ file: `ats-directory/${CSV_FILE}`, url: CSV_URL }] }));
  return { dir, source, out: join(dir, 'out'), resolutions: join(dir, 'resolutions.json'), cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('probes count explicit student titles per provider without fetching descriptions', async () => {
  const { fetcher, calls } = fakeApi(url => {
    if (url.endsWith('/boards/fixture_gh/jobs')) return ghJobs(['Software Engineering Intern', 'Staff Engineer', 'Co-op, Hardware']);
    if (url.endsWith('/boards/fixture_gh')) return { name: 'Fixture GH' };
    if (url.includes('api.lever.co') && url.includes('skip=0')) return Array.from({ length: 100 }, (_, i) => ({ id: `l${i}`, text: i < 2 ? 'Summer Intern' : 'Engineer', categories: {} }));
    if (url.includes('api.lever.co') && url.includes('skip=100')) return [{ id: 'l100', text: 'Analyst', categories: { commitment: 'Internship' } }];
    if (url.includes('api.ashbyhq.com')) return { jobs: [{ title: 'Research Intern', isListed: true }, { title: 'Secret Intern', isListed: false }, { title: 'Designer', isListed: true, employmentType: 'Intern' }] };
    return 404;
  });
  const get = url => fetchJson(url, { fetcher, sleep: noSleep });
  const gh = await probeBoard({ provider: 'greenhouse', boardId: 'fixture_gh' }, { get, needOfficialName: true });
  assert.deepEqual(gh, { publishedJobs: 3, types: { internship: 1, 'co-op': 1, student: 0 }, officialName: 'Fixture GH' });
  const lever = await probeBoard({ provider: 'lever', boardId: 'fixture_lever' }, { get });
  assert.equal(lever.publishedJobs, 101); assert.equal(lever.types.internship, 3);
  const ashby = await probeBoard({ provider: 'ashby', boardId: 'fixture_ashby' }, { get });
  assert.equal(ashby.publishedJobs, 2); assert.equal(ashby.types.internship, 2); // unlisted roles are never counted
  assert.ok(!calls.some(url => /content=true|\/jobs\/\d/.test(url)), 'no per-job detail or description requests');
  await probeBoard({ provider: 'greenhouse', boardId: 'fixture_gh' }, { get });
  assert.equal(calls.filter(url => url.endsWith('/boards/fixture_gh')).length, 1, 'official name requested only when needed');
});

test('incomplete or malformed provider responses are failures, never zero vacancies', async () => {
  const get = url => fetchJson(url, { sleep: noSleep, fetcher: fakeApi(u =>
    u.includes('greenhouse') ? { jobs: [{ id: 1, title: 'Intern' }], meta: { total: 9 } } : { jobs: [{ title: 'Intern' }] }).fetcher });
  await assert.rejects(probeBoard({ provider: 'greenhouse', boardId: 'x' }, { get }));
  await assert.rejects(probeBoard({ provider: 'ashby', boardId: 'x' }, { get }));
});

test('provider failures are classified using the shared retrying client', async () => {
  const outcome = async status => {
    try { await fetchJson('https://boards-api.greenhouse.io/v1/boards/x/jobs', { sleep: noSleep, fetcher: fakeApi(() => status).fetcher }); }
    catch (error) { return classifyFailure(error); }
  };
  assert.equal(await outcome(404), 'not_found');
  assert.equal(await outcome(429), 'rate_limited');
  assert.equal(await outcome(503), 'unavailable');
  assert.equal(await outcome(new TypeError('socket hang up')), 'unavailable');
  assert.equal(classifyFailure(new Error('RAW PRIVATE DETAIL')), 'invalid_response');
});

test('results schedule rechecks, back off failures, and retire boards after three 404s', () => {
  const now = Date.parse('2026-11-12T00:00:00Z');
  const base = { provider: 'lever', boardId: 'x', company: 'Fixture', status: 'pending', failures: 0 };
  const ok = recordResult(base, { publishedJobs: 4, types: { internship: 1, 'co-op': 0, student: 0 } }, { now });
  assert.equal(ok.status, 'verified'); assert.equal(ok.opportunityMatches, 1); assert.equal(ok.nextCheckAt, '2026-11-26T00:00:00.000Z');
  const empty = recordResult(base, { publishedJobs: 0, types: { internship: 0, 'co-op': 0, student: 0 } }, { now });
  assert.equal(empty.status, 'empty_unconfirmed');
  let failing = base;
  for (const days of [1, 2, 4]) { failing = recordResult(failing, { error: 'unavailable' }, { now }); assert.equal(Date.parse(failing.nextCheckAt) - now, days * 86_400_000); }
  assert.equal(failing.publishedJobs, null, 'a failed board has unknown counts');
  let missing = base;
  for (const status of ['not_found', 'not_found', 'gone']) { missing = recordResult(missing, { error: 'not_found' }, { now }); assert.equal(missing.status, status); }
  assert.equal(missing.nextCheckAt, null);
  assert.equal(missing.history.length, 2);
});

test('provider-reported names only correct capitalization and spacing, never rename', () => {
  const now = Date.now(); const types = { internship: 0, 'co-op': 0, student: 0 };
  const lower = { provider: 'greenhouse', boardId: 'fixture', company: 'fixture co', status: 'pending' };
  const fixed = recordResult(lower, { publishedJobs: 1, types, officialName: 'Fixture Co.' }, { now });
  assert.equal(fixed.nameCheck, 'official_match'); assert.equal(displayNameOf(fixed), 'Fixture Co.');
  const other = recordResult(lower, { publishedJobs: 1, types, officialName: 'Different Company' }, { now });
  assert.equal(other.nameCheck, 'official_mismatch'); assert.equal(displayNameOf(other), 'fixture co');
  const csv = header + 'greenhouse,fixture co,fixture,2026-08-01';
  assert.equal(directoryFeedRows(csv, [{ provider: 'greenhouse', boardId: 'fixture', displayName: 'Fixture Co.' }])[0].company, 'Fixture Co.');
  assert.throws(() => directoryFeedRows(csv, [{ provider: 'greenhouse', boardId: 'fixture', displayName: 'Another Employer' }]));
});

test('directory updates add new boards, flag removed ones, and keep unsupported or existing boards out', () => {
  const rows = directoryRows(header + ['greenhouse,Fixture A,fixture_a,2026-07-01', 'lever,Dotted,fixture.dotted,2026-07-01', 'greenhouse,Stripe,stripe,2026-07-01'].join('\n'));
  const state = mergeDirectory(null, rows, { commit: COMMIT });
  assert.equal(state.boards['lever:fixture.dotted'].status, 'unsupported_identifier');
  assert.equal(state.boards['greenhouse:stripe'].status, 'existing_applyra_board');
  assert.deepEqual(dueBoards(state, { now: Date.now(), priority: ['greenhouse:stripe', 'lever:fixture.dotted'] }), ['greenhouse:fixture_a']);
  state.boards['greenhouse:fixture_a'] = { ...state.boards['greenhouse:fixture_a'], status: 'gone', nextCheckAt: null };
  const newer = mergeDirectory(state, directoryRows(header + 'greenhouse,Fixture A,fixture_a,2026-09-01\nashby,Fixture B,fixture_b,2026-09-01'), { commit: COMMIT });
  assert.equal(newer.boards['greenhouse:fixture_a'].status, 'pending', 'a board re-confirmed by a newer directory is checked again');
  assert.equal(newer.boards['greenhouse:stripe'].inDirectory, false);
  assert.equal(newer.lastMerge.added, 1); assert.equal(newer.lastMerge.removed, 2);
});

test('same-name companies on several live boards wait for a human decision', () => {
  const types = { internship: 0, 'co-op': 0, student: 0 };
  const v = (provider, boardId, company) => ({ provider, boardId, company, inDirectory: true, status: 'verified', publishedJobs: 5, types, opportunityMatches: 0, nameCheck: 'directory_name' });
  const state = { directory: { files: [{ file: CSV_FILE, url: CSV_URL }] }, boards: {
    'ashby:fixture': v('ashby', 'fixture', 'Fixture'), 'greenhouse:fixture': v('greenhouse', 'fixture', 'fixture'),
    'lever:solo': v('lever', 'solo', 'Solo'), 'lever:gone': { ...v('lever', 'gone', 'Gone'), status: 'not_found' } } };
  const open = eligibleBoards(state);
  assert.deepEqual(open.eligible, ['lever:solo']); assert.equal(open.duplicateGroups.length, 1);
  const resolved = eligibleBoards(state, { version: 1, resolutions: [{ company: 'Fixture', keep: ['ashby:fixture'], exclude: ['greenhouse:fixture'], reason: 'Synthetic' }] });
  assert.deepEqual(resolved.eligible, ['ashby:fixture', 'lever:solo']); assert.equal(resolved.duplicateGroups.length, 0);
});

test('prepared configuration is sharded stably, disabled, discovery-only and valid at full directory scale', () => {
  const types = { internship: 0, 'co-op': 0, student: 0 };
  const boards = {};
  for (let i = 0; i < 9935; i++) {
    const provider = ['greenhouse', 'lever', 'ashby'][i % 3];
    boards[keyOf(provider, `fixture_${i}`)] = { provider, boardId: `fixture_${i}`, company: `Synthetic ${i}`, inDirectory: true, status: 'verified', publishedJobs: 1, types, opportunityMatches: 0 };
  }
  const state = { directory: { files: [{ file: CSV_FILE, url: CSV_URL }] }, boards };
  const { eligible } = eligibleBoards(state);
  const { sourceConfig, boardPolicies } = preparePipelineConfig(state, eligible);
  assert.equal(sourceConfig.sources.reduce((n, s) => n + s.boardAllowlist.length, 0), 9935);
  assert.ok(sourceConfig.sources.every(s => s.boardAllowlist.length <= MAX_ALLOWLIST && !s.enabled && !s.autoOnboard &&
    s.policy.status === 'pending' && s.policy.scope === 'discovery_only' && !s.policy.store && !s.policy.publish));
  assert.ok(boardPolicies.boards.every(b => !b.enabled && b.policy.status === 'pending' && !b.policy.publish));
  assert.equal(shardOf('ashby:fixture_7'), shardOf('ashby:fixture_7'));
  validateConfig(sourceConfig); validateConfig(boardPolicies);
});

test('a run checks only its batch, saves progress, and the next run continues incrementally', async () => {
  const rows = Array.from({ length: 7 }, (_, i) => `${['greenhouse', 'lever', 'ashby'][i % 3]},Fixture ${i},fixture_${i},2026-08-01`);
  const ws = await workspace([...rows, 'greenhouse,stripe,stripe,2026-08-01', 'lever,Dotted,fixture.dotted,2026-08-01']);
  try {
    const { fetcher, calls } = fakeApi(url => {
      if (url.includes('fixture_6')) return 404;
      if (url.includes('greenhouse')) return ghJobs(['Engineering Intern']);
      if (url.includes('lever')) return [{ id: 'a', text: 'Engineer', categories: {} }];
      return { jobs: [{ title: 'Co-op Student', isListed: true }] };
    });
    let clock = Date.now();
    const options = { sourceDir: ws.source, outDir: ws.out, resolutionsFile: ws.resolutions, fetcher, sleep: noSleep, intervalMs: 0, now: () => (clock += 10), log: () => {} };
    const first = await runVerification({ ...options, batch: 3 });
    assert.equal(first.run.checked, 3); assert.equal(first.summary.checked, 3);
    const second = await runVerification({ ...options, batch: 10 });
    assert.equal(second.run.checked, 4); assert.equal(second.run.stoppedReason, 'no_more_due_boards');
    assert.equal(second.summary.verifiedBoards, 6); assert.equal(second.state.boards['greenhouse:fixture_6'].status, 'not_found');
    assert.ok(!calls.some(url => url.includes('stripe') || url.includes('dotted')), 'existing Stripe board and unsupported IDs are never requested');
    assert.ok(calls.every(url => /^https:\/\/(boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com)\//.test(url)));
    const third = await runVerification({ ...options, batch: 10 });
    assert.equal(third.run.checked, 0, 'nothing is re-requested before it is due');
    const config = JSON.parse(await readFile(join(ws.out, 'pipeline-sources.json'), 'utf8'));
    assert.equal(config.sources.reduce((n, s) => n + s.boardAllowlist.length, 0), 6);
    validateConfig(config);
    assert.ok((await readFile(join(ws.out, 'summary.md'), 'utf8')).includes('LastRound AI'));
  } finally { await ws.cleanup(); }
});

test('repeated rate limits pause that provider and network outages stop the run', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => `${i < 6 ? 'lever' : 'ashby'},Fixture ${i},fixture_${i},2026-08-01`);
  const ws = await workspace(rows);
  try {
    const { fetcher, calls } = fakeApi(url => url.includes('lever') ? 429 : new TypeError('network down'));
    let clock = Date.now();
    const result = await runVerification({ sourceDir: ws.source, outDir: ws.out, resolutionsFile: ws.resolutions, fetcher, sleep: noSleep, intervalMs: 0, now: () => (clock += 10), log: () => {}, batch: 50 });
    const statuses = Object.values(result.state.boards).map(b => `${b.provider}:${b.status}`);
    assert.equal(statuses.filter(s => s === 'lever:rate_limited').length, 2, 'only two Lever boards were attempted');
    assert.equal(statuses.filter(s => s === 'ashby:failed').length, 5);
    assert.equal(result.run.stoppedReason, 'consecutive_unavailable_boards');
    assert.ok(calls.length < 60);
  } finally { await ws.cleanup(); }
});

test('concurrent runs are refused and an interrupted checkpoint is never silently discarded', async () => {
  const ws = await workspace(['ashby,Fixture,fixture_1,2026-08-01']);
  try {
    await mkdir(ws.out, { recursive: true });
    await writeFile(join(ws.out, 'state.json.lock'), 'busy');
    await assert.rejects(runVerification({ sourceDir: ws.source, outDir: ws.out, prepareOnly: true, log: () => {} }), /in progress/);
    await rm(join(ws.out, 'state.json.lock'));
    await writeFile(join(ws.out, 'state.json'), '{corrupt');
    await assert.rejects(runVerification({ sourceDir: ws.source, outDir: ws.out, prepareOnly: true, log: () => {} }), /unreadable/);
  } finally { await ws.cleanup(); }
});

test('pilot results seed the checkpoint so verified boards are not requested again', () => {
  const rows = directoryRows(header + 'greenhouse,Fixture,fixture_1,2026-08-01\nlever,Missing,fixture_2,2026-08-01');
  const state = mergeDirectory(null, rows, { commit: COMMIT });
  const seeded = seedFromPilot(state, { realData: true, boards: [
    { provider: 'greenhouse', boardId: 'fixture_1', status: 'verified', publishedListings: 9, types: { internship: 2, 'co-op': 0, student: 0 }, checkedAt: new Date().toISOString() },
    { provider: 'lever', boardId: 'fixture_2', status: 'failed', reason: 'Source HTTP 404; check board ID', checkedAt: new Date().toISOString() },
  ] });
  assert.equal(seeded, 2);
  assert.equal(state.boards['greenhouse:fixture_1'].opportunityMatches, 2);
  assert.equal(state.boards['lever:fixture_2'].status, 'not_found');
  assert.deepEqual(dueBoards(state, { now: Date.now() }), []);
  assert.throws(() => seedFromPilot(state, { realData: false, boards: [] }));
});

test('CLI is bounded, read-only, and cannot write outside reports/ or config/', async () => {
  assert.throws(() => parseArgs(['--batch', '501']));
  assert.throws(() => parseArgs(['--write']));
  assert.throws(() => parseArgs(['--out-dir', '/tmp/elsewhere']));
  assert.throws(() => parseArgs(['--export-config', '../outside.json']));
  assert.deepEqual(parseArgs(['--batch', '25', '--priority', 'ashby:a, lever:b']).priority, ['ashby:a', 'lever:b']);
  const source = await readFile(new URL('../directory-verify.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /backend\.mjs|createBackendClient|\.rpc\(|process\.env|env-file|dotenv/);
  const pkg = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['internships:directory:verify'], 'node scripts/internships/directory-verify.mjs');
});

test('the owner can record a directory discovery review, which never grants listing storage or publication', () => {
  const types = { internship: 0, 'co-op': 0, student: 0 };
  const state = { directory: { files: [{ file: CSV_FILE, url: CSV_URL }] }, boards: { 'lever:solo': { provider: 'lever', boardId: 'solo', company: 'Solo', inDirectory: true, status: 'verified', publishedJobs: 1, types, opportunityMatches: 0 } } };
  const { sourceConfig } = preparePipelineConfig(state, ['lever:solo']);
  const now = Date.parse('2026-11-12T00:00:00Z');
  const approved = approveDirectoryDiscovery(sourceConfig, { reviewedBy: 'Owner', expires: '2027-05-12', now });
  const policy = approved.sources[0].policy;
  assert.equal(policy.discover, true); assert.equal(policy.scope, 'discovery_only');
  assert.equal(policy.apiAccess || policy.store || policy.publish, false);
  assert.equal(approved.sources[0].autoOnboard, false);
  for (const bad of [{ reviewedBy: '', expires: '2027-05-12' }, { reviewedBy: 'Owner', expires: '2026-11-01' }, { reviewedBy: 'Owner', expires: '2029-01-01' }, { reviewedBy: 'Owner' }]) {
    assert.throws(() => approveDirectoryDiscovery(sourceConfig, { ...bad, now }));
  }
  assert.throws(() => parseArgs(['--approve-discovery-by', 'Owner']), /expires/);
});
