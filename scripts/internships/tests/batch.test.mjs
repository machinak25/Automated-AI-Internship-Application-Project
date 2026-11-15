import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { prepareBatch } from '../batch.mjs';
import { validateConfig } from '../source-policy.mjs';
import { collect, runPipeline } from '../pipeline.mjs';
import { discover } from '../discovery.mjs';
import { directoryFeedRows } from '../directory.mjs';
import { batchDatabase, STUDENT } from './helpers/batch-database.mjs';

const noop = () => {};
const providers = ['greenhouse', 'lever', 'ashby'];
// Independent fixtures: approving the real configuration must not break tests.
const pendingPolicy = () => ({ status: 'pending', scope: 'all_records', discover: false, apiAccess: false,
  store: false, publish: false, evidence: '', reviewedBy: '', expiresAt: null });
const pending = { version: 1, directory: { ...pendingPolicy(), scope: 'discovery_only' },
  providers: Object.fromEntries(providers.map(provider => [provider, { ...pendingPolicy(), provider,
    contentMode: 'metadata_only', coverage: 'verified_directory', excludeBoards: [] }])) };
const grant = { status: 'approved', evidence: 'SYNTHETIC LOCAL TEST GRANT ONLY: metadata and outbound links',
  reviewedBy: 'Synthetic test operator', expiresAt: '2099-01-01T00:00:00Z' };
export const testPermissions = () => ({ ...structuredClone(pending),
  directory: { ...pending.directory, ...grant, discover: true },
  providers: Object.fromEntries(providers.map(p => [p, { ...pending.providers[p], ...grant, apiAccess: true, store: true, publish: true }])) });

function inputs() {
  const commit = 'a'.repeat(40);
  const csv = 'ats_vendor,company_name,board_slug,last_crawled\n' + providers.map(p => `${p},SYNTHETIC ${p},fixture_${p},2026-08-01`).join('\n');
  const digest = createHash('sha256').update(csv).digest('hex');
  const sourceManifest = { version: 1, commit, files: [{ file: 'source.csv', sha256: digest,
    url: `https://raw.githubusercontent.com/fyrosofttech/lastroundai-hiring-data/${commit}/ats-directory/lastroundai-ats-company-directory-2026-08.csv` }] };
  const state = { version: 1, directory: { commit, csvSha256: digest }, boards: Object.fromEntries(providers.map(p => [`${p}:fixture_${p}`, {
    provider: p, boardId: `fixture_${p}`, company: `SYNTHETIC ${p}`, inDirectory: true, status: 'verified',
    checkedAt: new Date().toISOString(), nameCheck: 'directory_name', opportunityMatches: 1 }])) };
  return { csv, state, sourceManifest, permissions: testPermissions() };
}

test('one batch review prepares all providers; pending reviews never grant listing rights', () => {
  const input = inputs(); const { config, report } = prepareBatch(input);
  assert.equal(report.selected, 3); assert.equal(config.sources.length, 3); assert.deepEqual(config.boards, []);
  assert.ok(config.sources.every(s => s.autoOnboard && s.enabled && s.policy.contentMode === 'metadata_only'));
  const disabled = prepareBatch({ ...input, permissions: pending });
  assert.ok(disabled.config.sources.every(s => !s.enabled && !s.autoOnboard && !s.policy.publish));
  const discoveryOnly = testPermissions(); discoveryOnly.providers.lever = pending.providers.lever;
  const partial = prepareBatch({ ...input, permissions: discoveryOnly });
  const lever = partial.config.sources.find(s => s.listingPolicy.provider === 'lever');
  assert.equal(lever.enabled, true); assert.equal(lever.autoOnboard, false); assert.equal(lever.policy.scope, 'discovery_only');
  for (const change of [s => { delete s.listingPolicy; }, s => { s.listingPolicy.contentMode = 'full_description'; },
    s => { s.policy.expiresAt = '2100-01-01T00:00:00Z'; }, s => { s.listingPolicy.evidence = 'different grant'; },
    s => { s.boardAllowlist.push(s.boardAllowlist[0]); }, s => { s.boardAllowlist[0].boardId = 'stripe'; }]) {
    const bad = structuredClone(config); change(bad.sources[0]); assert.throws(() => validateConfig(bad));
  }
});

test('batch excludes stale, ambiguous, duplicate and Stripe boards and rejects mismatched provenance', () => {
  const input = inputs();
  input.state.boards['greenhouse:fixture_greenhouse'].nameCheck = 'official_mismatch';
  input.state.boards['lever:fixture_lever'].checkedAt = '2000-01-01T00:00:00Z';
  const result = prepareBatch(input);
  assert.equal(result.report.selected, 1); assert.equal(result.report.held.length, 2);
  input.state.boards['ashby:fixture_ashby'].company = 'Stripe';
  assert.equal(prepareBatch(input).report.selected, 0);
  assert.throws(() => prepareBatch({ ...input, csv: input.csv + '\n' }));
  assert.throws(() => prepareBatch({ ...input, state: { ...input.state, directory: { ...input.state.directory, commit: 'b'.repeat(40) } } }));
  const excluded = inputs(); excluded.permissions.providers.ashby.excludeBoards = ['fixture_ashby'];
  assert.equal(prepareBatch(excluded).report.selected, 2);
  const duplicate = inputs();
  duplicate.csv += '\nashby,SYNTHETIC greenhouse,fixture_duplicate,2026-08-01';
  const digest = createHash('sha256').update(duplicate.csv).digest('hex');
  duplicate.state.directory.csvSha256 = digest; duplicate.sourceManifest.files[0].sha256 = digest;
  duplicate.state.boards['ashby:fixture_duplicate'] = { ...duplicate.state.boards['greenhouse:fixture_greenhouse'], provider: 'ashby', boardId: 'fixture_duplicate' };
  assert.equal(prepareBatch(duplicate).report.duplicateGroups.length, 1);
  assert.equal(prepareBatch(duplicate).report.selected, 2);
});

test('all three actual adapters -> 0003–0006 -> RLS; second batch updates stable IDs, preserves students and Stripe', async t => {
  const { db, call, publicRows } = await batchDatabase(); t.after(() => db.close());
  const initial = JSON.parse(await readFile(new URL('../../../config/internship-pipeline.initial.json', import.meta.url), 'utf8'));
  await call({}, 'configure', { config: initial });
  const originalSources = (await db.query('select id,config from public.employer_discovery_sources order by id')).rows;
  assert.equal(originalSources.length, 7);
  const input = inputs(); const { config } = prepareBatch(input);
  let round = 1; const requested = []; const refreshPayloads = [];
  const get = async address => {
    requested.push(address); const url = new URL(address); const title = `Engineering Intern round ${round}`;
    if (url.hostname === 'boards-api.greenhouse.io') {
      assert.ok(url.pathname.endsWith('/jobs'), 'metadata collection must not request descriptions through Greenhouse detail calls');
      return { meta: { total: 1 }, jobs: [{ id: 701, title, location: { name: 'Remote' }, absolute_url: 'https://job-boards.greenhouse.io/fixture_greenhouse/jobs/701', content: 'DO NOT STORE EMPLOYER PROSE' }] };
    }
    if (url.hostname === 'api.lever.co') return [{ id: 'posting-lever', text: title, categories: { location: 'London', commitment: 'Intern' },
      hostedUrl: 'https://jobs.lever.co/fixture_lever/posting-lever', applyUrl: 'https://jobs.lever.co/fixture_lever/posting-lever/apply', descriptionPlain: 'DO NOT STORE EMPLOYER PROSE' }];
    if (url.hostname === 'api.ashbyhq.com') return { jobs: [{ title, isListed: true, location: 'New York', employmentType: 'Intern',
      jobUrl: 'https://jobs.ashbyhq.com/fixture_ashby/posting-ashby', applyUrl: 'https://jobs.ashbyhq.com/fixture_ashby/posting-ashby/application', descriptionPlain: 'DO NOT STORE EMPLOYER PROSE' }] };
    assert.fail('Unexpected endpoint');
  };
  const callChecked = async (client, action, payload) => {
    if (action === 'refresh') { refreshPayloads.push(payload); assert.ok(payload.snapshot.rows.every(r => r.description === '')); }
    return call(client, action, payload);
  };
  const worker = () => runPipeline({ client: {}, call: callChecked, sourceLimit: 3, boardLimit: 3, log: noop,
    discoverSource: source => discover(source, { fetcher: async () => new Response(input.csv), sleep: async () => {} }),
    collectBoard: board => collect(board, { get, sleep: async () => {} }) });
  const baseline = async () => ({
    stripe: (await db.query("select * from public.internships where board_id='stripe' order by id")).rows,
    users: (await db.query('select * from auth.users')).rows, profiles: (await db.query('select * from public.profiles')).rows,
    bookmarks: (await db.query('select * from public.saved_internships')).rows });
  const preserved = await baseline();
  await call({}, 'configure', { config });
  assert.equal((await worker()).paused, true); assert.equal(requested.length, 0);
  await call({}, 'set_control', { importsPaused: false, reason: 'Synthetic isolated test only', updatedBy: 'test' });
  const first = await worker();
  assert.equal(first.discovered, 3); assert.equal(first.boards, 3); assert.equal(first.refreshed, 3);
  assert.equal(first.failures, 0); assert.equal(first.published, 0); assert.equal(first.withheld, 3);
  assert.equal((await publicRows('anon')).length, 21);
  const firstRows = (await db.query('select id,external_id from public.internships where managed_by_pipeline order by external_id')).rows;
  assert.equal(firstRows.length, 3);
  await call({}, 'set_control', { publishingPaused: false, confirm: 'enable-automatic-publishing', reason: 'Synthetic test release', updatedBy: 'test' });
  assert.equal((await publicRows('anon')).length, 24); assert.equal((await publicRows('authenticated')).length, 24);
  round = 2;
  await db.exec('update public.employer_boards set next_check_at=now(); update public.employer_discovery_sources set next_check_at=now();');
  const second = await worker();
  assert.equal(second.discovered, 0); assert.equal(second.refreshed, 3); assert.equal(second.published, 3); assert.equal(second.failures, 0);
  assert.deepEqual((await db.query('select id,external_id from public.internships where managed_by_pipeline order by external_id')).rows, firstRows);
  assert.equal((await db.query("select count(*)::int n from public.internships where managed_by_pipeline and title like '%round 2' and description=''")).rows[0].n, 3);
  assert.equal((await db.query('select count(*)::int n from public.employer_boards')).rows[0].n, 3);
  assert.equal((await db.query('select count(*)::int n from public.employer_companies')).rows[0].n, 3);
  assert.deepEqual(await baseline(), preserved);
  assert.deepEqual((await db.query("select id,config from public.employer_discovery_sources where id like 'lastround-initial-reviewed-%' order by id")).rows, originalSources);
  assert.equal(refreshPayloads.length, 6);
  // Students cannot inspect registry rows or invoke the backend RPC.
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    try { await assert.rejects(db.query('select * from public.employer_boards')); await assert.rejects(call({}, 'configure', { config })); }
    finally { await db.exec('reset role'); }
  }
  await db.query("select set_config('test.user_id',$1,false)", [STUDENT]);
  await db.exec('set role authenticated');
  assert.equal((await db.query('select count(*)::int n from public.saved_internships')).rows[0].n, 1); await db.exec('reset role');
  await db.query("select set_config('test.user_id','22222222-2222-4222-8222-222222222222',false)");
  await db.exec('set role authenticated');
  assert.equal((await db.query('select count(*)::int n from public.saved_internships')).rows[0].n, 0); await db.exec('reset role');
  // Both a board block and permission expiry withdraw only pipeline publications.
  await db.exec("update public.employer_boards set blocked=true where provider='lever'");
  assert.equal((await publicRows('anon')).length, 23);
  await call({}, 'configure', { config });
  assert.equal((await publicRows('anon')).length, 23, 'batch reconfiguration must preserve takedown blocks');
  await db.exec("update public.employer_discovery_sources set config=jsonb_set(config,'{policy,expiresAt}','\"2000-01-01T00:00:00Z\"')");
  assert.equal((await publicRows('anon')).length, 21);
});

test('metadata worker strips adapter prose and unknown fields before RPC without mutating source data', async () => {
  const payload = { complete: true, total: 1, rows: [{ external_id: 'fixture', title: 'Engineering Intern', location: null,
    work_mode: null, category: 'engineering', opportunity_type: 'internship', source_url: 'https://employer.org/job',
    application_url: 'https://employer.org/apply', published_at: null, application_deadline: null,
    description: 'COPYRIGHTED PROSE', rawHtml: '<p>COPYRIGHTED PROSE</p>' }] };
  let claims = 0; let refreshed = false;
  await runPipeline({ client: {}, sourceLimit: 1, boardLimit: 1, log: noop, collectBoard: async () => payload,
    call: async (_client, action, data) => {
      if (action === 'version') return { version: 6 };
      if (action === 'control_status') return { importsPaused: false };
      if (action === 'claim_sources') return [];
      if (action === 'claim_boards') return claims++ ? [] : [{ id: 'fixture', provider: 'ashby' }];
      if (action === 'refresh') {
        refreshed = true; assert.equal(data.snapshot.rows[0].description, '');
        assert.equal(data.snapshot.rows[0].rawHtml, undefined); assert.doesNotMatch(JSON.stringify(data), /COPYRIGHTED/);
        return { refreshed: 1, published: 0, withheld: 1, closed: 0 };
      }
      return {};
    } });
  assert.ok(refreshed); assert.equal(payload.rows[0].description, 'COPYRIGHTED PROSE');
});

test('prepared real batch has unique non-Stripe identities and maps every selected row when the pinned CSV is available', async () => {
  const config = JSON.parse(await readFile(new URL('../../../config/internship-pipeline.batch.json', import.meta.url), 'utf8'));
  validateConfig(config);
  const entries = config.sources.flatMap(s => s.boardAllowlist);
  const identities = entries.map(b => `${b.provider}:${b.boardId.toLowerCase()}`);
  assert.equal(new Set(identities).size, entries.length); assert.ok(!identities.includes('greenhouse:stripe'));
  for (const p of providers) assert.ok(entries.some(b => b.provider === p));
  let csv;
  try { csv = await readFile(new URL('../../../reports/ats-directory-source/lastroundai-ats-company-directory-2026-08.csv', import.meta.url), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  assert.equal(config.sources.reduce((n, s) => n + directoryFeedRows(csv, s.boardAllowlist).length, 0), entries.length);
});

test('a capped next batch keeps every current board and adds the best new boards first', () => {
  const commit = 'b'.repeat(40);
  const boards = [['current_one', 0, 10], ['current_two', 0, 0], ['many_interns', 9, 50], ['some_interns', 2, 900],
    ['no_interns_big', 0, 400], ['no_interns_small', 0, 3]];
  const csv = 'ats_vendor,company_name,board_slug,last_crawled\n' + boards.map(([id]) => `greenhouse,SYNTHETIC ${id},${id},2026-08-01`).join('\n');
  const digest = createHash('sha256').update(csv).digest('hex');
  const sourceManifest = { version: 1, commit, files: [{ file: 'source.csv', sha256: digest,
    url: `https://raw.githubusercontent.com/fyrosofttech/lastroundai-hiring-data/${commit}/ats-directory/lastroundai-ats-company-directory-2026-08.csv` }] };
  const state = { version: 1, directory: { commit, csvSha256: digest }, boards: Object.fromEntries(boards.map(([id, matches, jobs]) => [`greenhouse:${id}`, {
    provider: 'greenhouse', boardId: id, company: `SYNTHETIC ${id}`, inDirectory: true, status: 'verified', checkedAt: new Date().toISOString(),
    nameCheck: 'directory_name', opportunityMatches: matches, publishedJobs: jobs }])) };
  const current = new Set(['greenhouse:current_one', 'greenhouse:current_two']);
  const input = { csv, state, sourceManifest, permissions: testPermissions(), current };
  const allowlist = r => r.config.sources.flatMap(s => s.boardAllowlist.map(b => b.boardId)).sort();

  const capped = prepareBatch({ ...input, maxNew: 3 });
  assert.deepEqual(allowlist(capped), ['current_one', 'current_two', 'many_interns', 'no_interns_big', 'some_interns']);
  assert.deepEqual(capped.report.newBoardKeys, ['greenhouse:many_interns', 'greenhouse:some_interns', 'greenhouse:no_interns_big']);
  assert.deepEqual([capped.report.currentBoards, capped.report.newBoards, capped.report.newBoardsWithMatches,
    capped.report.newBoardTitleMatches, capped.report.notSelectedForBatchCap], [2, 3, 2, 11, 1]);
  assert.deepEqual(allowlist(prepareBatch({ ...input, maxNew: 0 })), ['current_one', 'current_two'], 'a zero cap never drops current boards');
  assert.equal(allowlist(prepareBatch({ ...input, current: undefined })).length, 6, 'without a cap the existing behaviour is unchanged');
  assert.throws(() => prepareBatch({ ...input, maxNew: -1 }), /max-new/);
  const full = prepareBatch({ ...input, perProvider: 2, maxNew: 3 });
  assert.deepEqual(allowlist(full), ['current_one', 'current_two'], 'provider capacity never displaces connected boards');
  assert.equal(full.report.newBoards, 0, 'reported additions match the actual prepared configuration');
  assert.throws(() => prepareBatch({ ...input, perProvider: 1, maxNew: 3 }), /drop existing boards/);
});
