// Proposed performance fix: isolated SQL only. No environment files or network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { batchDatabase } from './helpers/batch-database.mjs';
import { runPipeline } from '../pipeline.mjs';
import { normalized } from '../common.mjs';

test('review-only publication lookup preserves ACL, RLS, immediate revocation and student data', async t => {
  const { db, call, publicRows } = await batchDatabase(); t.after(() => db.close());
  const grant = { status: 'approved', scope: 'all_records', discover: true, apiAccess: true, store: true, publish: true,
    evidence: 'SYNTHETIC TEST GRANT ONLY', reviewedBy: 'Synthetic local test', expiresAt: '2099-01-01T00:00:00Z' };
  const providers = ['greenhouse', 'lever', 'ashby'];
  await call({}, 'configure', { config: { version: 1, boards: [], sources: [{ id: 'synthetic-publication-lookup', kind: 'json_feed',
    url: 'https://example.org/authorized-feed.json', enabled: true, autoOnboard: true, intervalHours: 168, boardIntervalHours: 24, policy: grant }] } });
  await call({}, 'set_control', { importsPaused: false, reason: 'Synthetic isolated test' });
  await runPipeline({ client: {}, call, sourceLimit: 1, boardLimit: 3, log: () => {},
    discoverSource: async () => ({ complete: true, unresolved: 0, candidates: providers.map(provider => ({ provider,
      boardId: `fixture_${provider}`, company: `Synthetic ${provider}`, region: 'global', careerUrl: `https://example.org/${provider}` })) }),
    collectBoard: async b => ({ complete: true, total: 1, rows: [normalized({ externalId: b.provider, title: 'Engineering Intern',
      sourceUrl: `https://example.org/${b.provider}/job`, applicationUrl: `https://example.org/${b.provider}/apply` })] }) });
  await call({}, 'set_control', { publishingPaused: false, confirm: 'enable-automatic-publishing', reason: 'Synthetic isolated test' });
  const q = async sql => (await db.query(sql)).rows;
  const students = await q('select * from public.profiles');
  const bookmarks = await q('select * from public.saved_internships');
  const stripes = await q("select * from public.internships where board_id='stripe' order by id");
  const catalog = async () => ({ acl: await q("select proacl::text,prosecdef,provolatile,proconfig from pg_proc where oid='public.pipeline_can_publish(text,text)'::regprocedure"),
    policies: await q('select * from pg_policies order by schemaname,tablename,policyname') });
  const original = (await q("select pg_get_functiondef('public.pipeline_can_publish(text,text)'::regprocedure) sql"))[0].sql;
  const permissions = await catalog();
  const inspect = async () => {
    const out = {};
    out.normal = (await publicRows('anon')).map(r => r.id).sort();
    out.authenticated = (await publicRows('authenticated')).map(r => r.id).sort();
    await db.exec('update public.internship_pipeline_control set publishing_paused=true');
    out.paused = (await publicRows('anon')).length;
    await db.exec('update public.internship_pipeline_control set publishing_paused=false');
    for (const [name, assignment] of Object.entries({ blocked: 'blocked=true', disabled: 'enabled=false', pending: `policy='{"status":"pending"}'::jsonb` })) {
      await db.exec(`update public.employer_boards set ${assignment} where provider='lever'`);
      out[name] = (await publicRows('anon')).length;
      await db.exec("update public.employer_boards set blocked=false,enabled=true,policy=null where provider='lever'");
    }
    for (const [name, policy] of Object.entries({ expired: { ...grant, expiresAt: '2000-01-01T00:00:00Z' },
      noApi: { ...grant, apiAccess: false }, noStore: { ...grant, store: false }, noPublish: { ...grant, publish: false },
      malformedExpiry: { ...grant, expiresAt: 'invalid' }, missingEvidence: { ...grant, evidence: '' },
      missingReviewer: { ...grant, reviewedBy: '' }, stringStore: { ...grant, store: 'true' },
      stringApi: { ...grant, apiAccess: 'true' }, stringPublish: { ...grant, publish: 'true' },
      missingStore: { ...grant, store: undefined }, missingApi: { ...grant, apiAccess: undefined },
      nullApi: { ...grant, apiAccess: null } })) {
      await db.query("update public.employer_discovery_sources set config=jsonb_set(config,'{policy}',$1::jsonb)", [JSON.stringify(policy)]);
      out[name] = (await publicRows('anon')).length;
    }
    await db.query("update public.employer_discovery_sources set config=jsonb_set(config,'{policy}',$1::jsonb)", [JSON.stringify(grant)]);
    out.missingBoard = (await q("select public.pipeline_can_publish('greenhouse','missing_fixture') ok"))[0].ok;
    out.wrongCase = (await q("select public.pipeline_can_publish('greenhouse','FIXTURE_GREENHOUSE') ok"))[0].ok;
    await db.exec('delete from public.internship_pipeline_control');
    out.missingControl = (await publicRows('anon')).length;
    await db.exec("insert into public.internship_pipeline_control(id,imports_paused,publishing_paused) values(true,false,false)");
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      try { await assert.rejects(db.query('select * from public.employer_boards')); await assert.rejects(call({}, 'configure', { config: { version: 1, sources: [], boards: [] } })); }
      finally { await db.exec('reset role'); }
    }
    return out;
  };
  const before = await inspect();
  await db.exec(await readFile(new URL('../../../supabase/review/publication_lookup_optimization.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await catalog(), permissions);
  const after = await inspect();
  assert.deepEqual(after, before);
  assert.equal(after.normal.length, 24); assert.equal(after.paused, 21); assert.equal(after.missingControl, 21);
  for (const key of ['blocked', 'disabled', 'pending']) assert.equal(after[key], 23);
  for (const key of ['expired', 'noApi', 'noStore', 'noPublish', 'malformedExpiry', 'missingEvidence',
    'missingReviewer', 'stringStore', 'stringApi', 'stringPublish', 'missingStore', 'missingApi', 'nullApi']) assert.equal(after[key], 21);
  assert.equal(after.missingBoard, false); assert.equal(after.wrongCase, false);
  assert.deepEqual(await q('select * from public.profiles'), students);
  assert.deepEqual(await q('select * from public.saved_internships'), bookmarks);
  assert.deepEqual(await q("select * from public.internships where board_id='stripe' order by id"), stripes);
  // Existing function is retained separately for an owner-reviewed rollback; no production SQL executes here.
  assert.match(original, /pipeline_effective_policy/);
});
