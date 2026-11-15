// Opt-in real public GETs, but every database operation is in-memory PGlite.
// Synthetic grants below exercise controls; they confer NO production publication rights.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { prepareBatch } from '../batch.mjs';
import { collect, runPipeline } from '../pipeline.mjs';
import { discover } from '../discovery.mjs';
import { batchDatabase } from './helpers/batch-database.mjs';

test('real public three-provider batch imported twice into isolated PostgreSQL', {
  skip: process.env.APPLYRA_PUBLIC_BATCH_PILOT !== '1', timeout: 240000,
}, async t => {
  const json = async file => JSON.parse(await readFile(new URL('../../../' + file, import.meta.url), 'utf8'));
  const [state, sourceManifest, permissions, csv] = await Promise.all([
    json('reports/directory-verification/state.json'), json('config/internship-directory-source.json'),
    json('config/internship-metadata-permissions.json'),
    readFile(new URL('../../../reports/ats-directory-source/lastroundai-ats-company-directory-2026-08.csv', import.meta.url), 'utf8')]);
  const synthetic = { status: 'approved', evidence: 'SYNTHETIC IN-MEMORY TEST ONLY; not a grant of real publication rights',
    reviewedBy: 'Isolated public API test', expiresAt: '2099-01-01T00:00:00Z' };
  Object.assign(permissions.directory, synthetic, { discover: true });
  for (const grant of Object.values(permissions.providers)) Object.assign(grant, synthetic, { apiAccess: true, store: true, publish: true });
  const { config } = prepareBatch({ state, sourceManifest, permissions, csv, perProvider: 1 });
  assert.equal(config.sources.length, 3);
  const { db, call, publicRows } = await batchDatabase(); t.after(() => db.close());
  const originalStripe = (await db.query("select * from public.internships where board_id='stripe' order by id")).rows;
  await call({}, 'configure', { config });
  await call({}, 'set_control', { importsPaused: false, reason: 'Isolated public GET pilot only', updatedBy: 'local test' });
  const boards = new Map(); let round = 1;
  const run = () => runPipeline({ client: {}, call, sourceLimit: 3, boardLimit: 3, log: () => {},
    discoverSource: source => discover(source, { fetcher: async () => new Response(csv), sleep: async () => {} }),
    collectBoard: async board => {
      const snapshot = await collect(board);
      const key = `${board.provider}:${board.boardId}`;
      const item = boards.get(key) || { provider: board.provider, boardId: board.boardId, company: board.company, rounds: [] };
      item.rounds.push({ round, sourceJobs: snapshot.total, internshipsAndStudentRoles: snapshot.rows.length,
        jobs: snapshot.rows.map(r => ({ externalId: r.external_id, title: r.title, type: r.opportunity_type, applicationUrl: r.application_url })) });
      boards.set(key, item);
      return snapshot;
    } });
  const first = await run();
  assert.equal(first.failures, 0); assert.equal(first.boards, 3); assert.equal(first.discovered, 3);
  assert.equal(first.published, 0); assert.ok(first.withheld > 0);
  assert.equal((await publicRows('anon')).length, 21);
  const firstRows = (await db.query('select id,provider,board_id,external_id,last_verified_at from public.internships where managed_by_pipeline')).rows;
  await call({}, 'set_control', { publishingPaused: false, confirm: 'enable-automatic-publishing', reason: 'Local RLS test only', updatedBy: 'local test' });
  assert.equal((await publicRows('anon')).length, 21 + firstRows.length);
  round = 2;
  await db.exec('update public.employer_boards set next_check_at=now(); update public.employer_discovery_sources set next_check_at=now();');
  const second = await run();
  assert.equal(second.failures, 0); assert.equal(second.boards, 3); assert.equal(second.discovered, 0);
  const after = (await db.query('select id,provider,board_id,external_id,last_verified_at from public.internships where managed_by_pipeline')).rows;
  const identity = r => `${r.provider}:${r.board_id}:${r.external_id}`;
  const ids = new Map(after.map(r => [identity(r), r]));
  assert.equal(ids.size, after.length, 'no duplicate identities');
  for (const row of firstRows) {
    assert.equal(ids.get(identity(row))?.id, row.id, 'second real fetch updates the original row');
    assert.ok(Date.parse(ids.get(identity(row)).last_verified_at) > Date.parse(row.last_verified_at));
  }
  assert.equal((await db.query("select count(*)::int n from public.internships where managed_by_pipeline and description<>''")).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from public.employer_boards')).rows[0].n, 3);
  assert.deepEqual((await db.query("select * from public.internships where board_id='stripe' order by id")).rows, originalStripe);
  await call({}, 'set_control', { importsPaused: true, publishingPaused: true, reason: 'Local pilot finished', updatedBy: 'local test' });
  const report = { realPublicApiData: true, productionWrites: 0, database: 'Isolated in-memory PostgreSQL with synthetic test grants and 21 synthetic Stripe fixtures',
    publicationPermission: 'NOT established; all visibility assertions were local tests only', completedAt: new Date().toISOString(),
    firstRun: first, secondRun: second, uniqueImportedListings: after.length,
    duplicateIdentities: after.length - ids.size, descriptionsStored: 0, stripeFixturesPreserved: true, boards: [...boards.values()] };
  await writeFile(new URL('../../../reports/metadata-batch-public-pilot.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
});
