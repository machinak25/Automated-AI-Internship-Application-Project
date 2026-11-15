import assert from 'node:assert/strict';
import test from 'node:test';
import { batchDatabase } from './helpers/batch-database.mjs';
import { publicationPerformanceSql } from '../publication-performance-sql.mjs';

test('hosted Test script exercises 2,500 listings and rolls back every fixture/control/function change', async t => {
  const { db } = await batchDatabase(); t.after(() => db.close());
  await db.exec("create schema applyra_test;create table applyra_test.environment(purpose text);insert into applyra_test.environment values('Disposable Applyra TEST project. Synthetic data only. Never production.');");
  const snapshot = async () => (await db.query(`select jsonb_build_object(
    'listings',(select jsonb_agg(to_jsonb(t) order by id) from public.internships t),
    'accounts',(select jsonb_agg(to_jsonb(t) order by id) from auth.users t),
    'profiles',(select jsonb_agg(to_jsonb(t) order by user_id) from public.profiles t),
    'bookmarks',(select jsonb_agg(to_jsonb(t) order by user_id,internship_id) from public.saved_internships t),
    'control',(select to_jsonb(t) from public.internship_pipeline_control t where id),
    'fn',(select pg_get_functiondef('public.pipeline_can_publish(text,text)'::regprocedure)),
    'boards',(select count(*) from public.employer_boards)) state`)).rows[0].state;
  const before = await snapshot();
  const outputs = await db.exec(await publicationPerformanceSql());
  const report = outputs.flatMap(r => r.rows || []).find(r => r.verification)?.verification;
  assert.ok(report); assert.equal(report.fixtureInternships, 2500); assert.equal(report.fixtureBoards, 2000);
  assert.equal(report.passed, 29); assert.equal(report.failed, 0);
  assert.ok(report.results.every(r => r.passed));
  assert.deepEqual(await snapshot(), before);
});

test('hosted fixture script refuses a database without the isolated Test marker', async t => {
  const { db } = await batchDatabase(); t.after(() => db.close());
  await assert.rejects(db.exec(await publicationPerformanceSql()), /Test marker missing/);
  await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int n from public.internships')).rows[0].n, 21);
  assert.equal((await db.query('select imports_paused and publishing_paused paused from public.internship_pipeline_control where id')).rows[0].paused, true);
});

test('production repair wrapper preserves data and both pauses while testing real anonymous query shape', async t => {
  const { publicationProductionSql } = await import('../publication-production-sql.mjs');
  const { db } = await batchDatabase(); t.after(() => db.close());
  await db.exec(`insert into public.employer_discovery_sources(id,config) values('synthetic-repair-source',
    '{"enabled":true,"autoOnboard":true,"policy":{"status":"approved","scope":"all_records","publish":true,"apiAccess":true,"store":true,"evidence":"SYNTHETIC TEST ONLY","reviewedBy":"Test fixture","expiresAt":"2099-01-01T00:00:00Z"}}');
    insert into public.employer_companies(name_key,name) values('synthetic repair employer','Synthetic repair employer');
    insert into public.employer_boards(company_id,provider,board_id,career_url,source_id,enabled,verification_status)
      select id,p,'fixture_repair_'||p,'https://example.org/careers/'||p,'synthetic-repair-source',true,'verified'
      from public.employer_companies cross join (values('greenhouse'),('lever'),('ashby')) providers(p);
    insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,description,source_url,application_url,last_verified_at,is_approved,managed_by_pipeline)
      select p,'fixture_repair_'||p,'repair_post_'||n,'Synthetic repair employer','Engineering Intern','engineering','internship','',
      'https://example.org/job/'||p||'/'||n,'https://example.org/apply/'||p||'/'||n,now(),true,true
      from (values('greenhouse'),('lever'),('ashby')) providers(p) cross join generate_series(1,390) n;`);
  const snapshot = async () => (await db.query(`select jsonb_build_object(
    'data',(select jsonb_agg(to_jsonb(t) order by id) from public.internships t),
    'students',(select jsonb_agg(to_jsonb(t) order by user_id) from public.profiles t),
    'accounts',(select jsonb_agg(to_jsonb(t) order by id) from auth.users t),
    'bookmarks',(select jsonb_agg(to_jsonb(t) order by user_id,internship_id) from public.saved_internships t),
    'controls',(select to_jsonb(t) from public.internship_pipeline_control t where id)) data`)).rows[0].data;
  const before = await snapshot();
  const outputs = await db.exec(await publicationProductionSql());
  const report = outputs.flatMap(r => r.rows || []).find(r => r.verification)?.verification;
  assert.ok(report); assert.equal(report.expectedPublicRows, 1191);
  assert.equal(report.dataAndSecurityPreserved, true); assert.equal(report.bothPausesRemainEnabled, true);
  assert.ok(report.queryResults.every(r => r.rows_seen === 1191));
  assert.deepEqual(await snapshot(), before);
  await db.exec('set role anon');
  assert.equal((await db.query('select count(*)::int n from public.internships')).rows[0].n, 21);
  await db.exec('reset role');
});
