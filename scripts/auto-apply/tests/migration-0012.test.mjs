// Migration 0012 (one-click apply) in isolated PostgreSQL (PGlite) with the real earlier migrations.
// Covers: fresh install (MAIN has no 0009/0010) and install over 0009/0010 (TEST); re-runnable; nothing existing
// changes; student isolation; duplicate prevention; "submitted" needs evidence; leases, browser concurrency, budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createLocalApplyraDb } from '../../e2e/local-db.mjs';
import { A, B, C } from './support.mjs';

const sql = name => readFile(new URL(`../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const denied = /permission denied/;
const RUN_COLS = "user_id, target_key, kind, provider, company, title, application_url, status";

async function fresh({ with0010 = false } = {}) {
  const L = await createLocalApplyraDb();
  for (const [id, email] of [[A, 'a'], [B, 'b'], [C, 'c']]) await L.createUser(id, `${email}@applyra-test.invalid`);
  await L.db.query('update auth.users set email_confirmed_at = now() where id <> $1', [C]);
  await L.db.query("insert into public.profiles(user_id, full_name) values ($1, 'Fictional A'), ($2, 'Fictional B')", [A, B]);
  if (with0010) { await L.db.exec(await sql('0009_private_auto_apply_beta')); await L.db.exec(await sql('0010_auto_apply_access_and_consent')); }
  return L;
}
const snapshot = async q => ({
  profiles: (await q('select * from public.profiles order by user_id')).rows,
  policies: (await q("select tablename, policyname, cmd, qual from pg_policies where tablename in ('profiles','resumes','answer_library','questionnaire_responses') order by 1, 2")).rows,
  columns: (await q("select table_name, column_name, data_type from information_schema.columns where table_schema='public' and table_name in ('profiles','resumes','answer_library','application_preferences') order by 1, 2")).rows,
});

test('0012 installs on a project without 0009/0010 (MAIN), twice, without changing existing tables', async () => {
  const L = await fresh(); const q = (t, p) => L.db.query(t, p);
  const before = await snapshot(q);
  await L.db.exec(await sql('0012_one_click_apply'));
  await L.db.exec(await sql('0012_one_click_apply'));
  assert.deepEqual(await snapshot(q), before, 'existing data, columns and policies unchanged');
  for (const t of ['auto_apply_beta_allowlist', 'auto_apply_beta_limits', 'auto_apply_consent_records', 'apply_authorizations',
    'application_runs', 'application_run_workers', 'apply_budget', 'apply_test_receipts']) {
    const r = (await q("select c.relrowsecurity rls, has_table_privilege('anon', c.oid, 'SELECT') anon from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relname=$1", [t])).rows[0];
    assert.ok(r?.rls && !r.anon, `${t}: RLS on, no anonymous access`);
  }
});

test('0012 over 0009/0010 (TEST): keeps old consent records valid and allows the new events', async () => {
  const L = await fresh({ with0010: true }); const q = (t, p) => L.db.query(t, p);
  await L.asService(() => q("insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version) values ($1, $2, 'sharing_authorization', 'v1')", [A, randomUUID()]));
  await L.db.exec(await sql('0012_one_click_apply'));
  await L.db.exec(await sql('0012_one_click_apply'));
  for (const event of ['apply_authorization', 'declaration_answer', 'standing_authorization', 'browser_control'])
    await L.asService(() => q('insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version) values ($1, $2, $3, $4)', [A, randomUUID(), event, 'v1']));
  await assert.rejects(L.asService(() => q("insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version) values ($1, $2, 'anything_else', 'v1')", [A, randomUUID()])), /check/);
  assert.equal((await q('select count(*)::int n from public.auto_apply_consent_records')).rows[0].n, 5);
});

test('0012: students see only their own runs, cannot write them, and manage only their own authorization', async () => {
  const L = await fresh(); const q = (t, p) => L.db.query(t, p);
  await L.db.exec(await sql('0012_one_click_apply'));
  const run = (user, key = 'internship:x', extra = {}) => L.asService(() => q(`insert into public.application_runs(${RUN_COLS}${Object.keys(extra).map(k => ', ' + k).join('')})
    values ($1, $2, $3, 'greenhouse', 'Acme', 'Intern', 'https://job-boards.greenhouse.io/acme/jobs/1', $4${Object.keys(extra).map((_, i) => `, $${i + 5}`).join('')}) returning id`,
    [user, key, extra.kind ?? 'employer', extra.status ?? 'preparing', ...Object.values(extra)].slice(0, 4 + Object.keys(extra).length)));
  const a = (await run(A)).rows[0].id; await run(B);
  const seen = await L.asStudent(A, () => q('select id from public.application_runs'));
  assert.deepEqual(seen.rows.map(r => r.id), [a], 'A sees only A’s run');
  await assert.rejects(L.asStudent(A, () => q(`insert into public.application_runs(${RUN_COLS}) values ($1, 'internship:y', 'employer', 'lever', 'X', 'Y', 'https://jobs.lever.co/x/1', 'submitted')`, [A])), denied);
  await assert.rejects(L.asStudent(A, () => q("update public.application_runs set status = 'submitted'")), denied);
  for (const t of ['application_run_workers', 'apply_budget', 'apply_test_receipts', 'auto_apply_beta_allowlist'])
    await assert.rejects(L.asStudent(A, () => q(`select * from public.${t}`)), denied, t);
  for (const f of ["claim_apply_run($1, $1, 60)", "reserve_apply_budget(array['k'], 1, array[5], 3600)", "auto_apply_beta_access($1)"])
    await assert.rejects(L.asStudent(A, () => q(`select public.${f}`, f.includes('$1') ? [A] : [])), denied, f);
  // Standing authorization: own row only.
  await L.asStudent(A, () => q("insert into public.apply_authorizations(user_id, version, auto_submit) values ($1, 'one-click-apply-v1', true)", [A]));
  await assert.rejects(L.asStudent(A, () => q("insert into public.apply_authorizations(user_id, version) values ($1, 'one-click-apply-v1')", [B])), /row-level security/);
  assert.equal((await L.asStudent(B, () => q('select * from public.apply_authorizations'))).rows.length, 0);
  await assert.rejects(L.asStudent(A, () => q("update public.apply_authorizations set version = 'v9'")), /check/);
});

test('0012: duplicates are impossible and "submitted" requires evidence', async () => {
  const L = await fresh(); const q = (t, p) => L.db.query(t, p);
  await L.db.exec(await sql('0012_one_click_apply'));
  const ins = (key, kind, status, extra = '') => L.asService(() => q(`insert into public.application_runs(${RUN_COLS}${extra ? ', submitted_at, confirmation' : ''})
    values ($1, $2, $3, 'greenhouse', 'Acme', 'Intern', 'https://job-boards.greenhouse.io/acme/jobs/1', $4${extra})`, [A, key, kind, status]));
  await ins('internship:1', 'employer', 'applying');
  await assert.rejects(ins('internship:1', 'employer', 'preparing'), /duplicate key/, 'second unfinished run for the same posting');
  await assert.rejects(ins('internship:2', 'employer', 'submitted'), /check/, 'submitted without evidence');
  await ins('internship:2', 'employer', 'submitted', ", now(), '{\"kind\":\"confirmation_page\"}'");
  await assert.rejects(ins('internship:2', 'employer', 'submitted', ", now(), '{\"kind\":\"x\"}'"), /duplicate key/, 'second submission');
  await assert.rejects(ins('internship:2', 'employer', 'submission_uncertain'), /duplicate key/, 'uncertain after a submission');
  await ins('internship:2', 'employer', 'failed'); // a failed attempt may be recorded
  await ins('test:auto', 'controlled_test', 'submitted', ", now(), '{\"kind\":\"receipt\"}'");
  await ins('test:auto', 'controlled_test', 'submitted', ", now(), '{\"kind\":\"receipt\"}'"); // practice runs may repeat
});

test('0012: leases, browser concurrency and budgets', async () => {
  const L = await fresh(); const q = (t, p) => L.db.query(t, p); const S = fn => L.asService(fn);
  await L.db.exec(await sql('0012_one_click_apply'));
  const mk = async (user, key) => {
    const id = (await S(() => q(`insert into public.application_runs(${RUN_COLS}) values ($1, $2, 'employer', 'lever', 'X', 'Y', 'https://jobs.lever.co/x/1', 'preparing') returning id`, [user, key]))).rows[0].id;
    await S(() => q('insert into public.application_run_workers(run_id, user_id) values ($1, $2)', [id, user])); return id;
  };
  const r1 = await mk(A, 'k1'), r2 = await mk(A, 'k2'), r3 = await mk(B, 'k3'), r4 = await mk(C, 'k4');
  const t1 = randomUUID(), t2 = randomUUID(), t3 = randomUUID(), t4 = randomUUID();
  const claim = (r, t) => S(() => q('select public.claim_apply_run($1, $2, 60) ok', [r, t])).then(x => x.rows[0].ok);
  assert.equal(await claim(r1, t1), true); assert.equal(await claim(r1, t2), false, 'second worker refused');
  assert.equal(await claim(r1, t1), true, 'holder may renew');
  await S(() => q('select public.release_apply_run($1, $2, null)', [r1, t1]));
  assert.equal(await claim(r1, t2), true, 'free after release'); await S(() => q('select public.release_apply_run($1, $2, null)', [r1, t2]));
  for (const [r, t] of [[r1, t1], [r2, t2], [r3, t3], [r4, t4]]) assert.equal(await claim(r, t), true);
  const browser = (r, t) => S(() => q('select public.claim_apply_browser($1, $2, 2, 12) ok', [r, t])).then(x => x.rows[0].ok);
  assert.equal(await browser(r1, t1), true);
  assert.equal(await browser(r2, t2), false, 'one browser per student');
  assert.equal(await browser(r3, t3), true);
  assert.equal(await browser(r4, t4), false, 'global limit of 2');
  assert.equal(await browser(r3, randomUUID()), false, 'only the lease holder');
  await S(() => q("update public.application_run_workers set cloud_id = null, cloud_expires_at = null where run_id = $1", [r1]));
  assert.equal(await browser(r4, t4), true, 'slot freed');
  const budget = (amt) => S(() => q("select public.reserve_apply_budget(array['g','u'], $1, array[10, 6], 86400) ok", [amt])).then(x => x.rows[0].ok);
  assert.equal(await budget(5), true); assert.equal(await budget(2), false, 'user bucket would pass 6: nothing reserved');
  assert.deepEqual((await S(() => q('select bucket_key, used::float n from public.apply_budget order by 1'))).rows, [{ bucket_key: 'g', n: 5 }, { bucket_key: 'u', n: 5 }]);
  assert.equal(await budget(1), true);
  await S(() => q("select public.refund_apply_budget(array['g','u'], 4)"));
  assert.deepEqual((await S(() => q('select bucket_key, used::float n from public.apply_budget order by 1'))).rows, [{ bucket_key: 'g', n: 2 }, { bucket_key: 'u', n: 2 }], 'unused minutes refunded');
  await S(() => q("select public.refund_apply_budget(array['g'], 50)"));
  assert.equal((await S(() => q("select used::float n from public.apply_budget where bucket_key='g'"))).rows[0].n, 0, 'never below zero');
  await assert.rejects(L.asStudent(A, () => q("select public.refund_apply_budget(array['g'], 1)")), denied);
});

test('0013: AI-answer opt-in defaults OFF, telemetry is backend-only, re-runnable, rows kept', async () => {
  const L = await fresh(); const q = (t, p) => L.db.query(t, p);
  await L.db.exec(await sql('0012_one_click_apply'));
  await L.asStudent(A, () => q("insert into public.apply_authorizations(user_id, version, auto_submit) values ($1, 'one-click-apply-v1', true)", [A]));
  await L.db.exec(await sql('0013_apply_ai_answers_and_telemetry'));
  await L.db.exec(await sql('0013_apply_ai_answers_and_telemetry'));
  assert.equal((await L.asStudent(A, () => q('select ai_written_answers from public.apply_authorizations'))).rows[0].ai_written_answers, false, 'existing students are opted out');
  await L.asStudent(A, () => q('update public.apply_authorizations set ai_written_answers = true where user_id = $1', [A]));
  await assert.rejects(L.asStudent(B, () => q('update public.apply_authorizations set ai_written_answers = true where user_id = $1 returning 1', [A])).then(r => { if (!r.rows.length) throw new Error('row-level security'); }), /row-level security/);
  await assert.rejects(L.asStudent(A, () => q('select telemetry from public.application_run_workers')), denied);
  const id = (await L.asService(() => q("insert into public.application_runs(user_id, target_key, kind, provider, company, title, application_url, status) values ($1,'k','employer','lever','X','Y','https://jobs.lever.co/x/1','preparing') returning id", [A]))).rows[0].id;
  await L.asService(() => q('insert into public.application_run_workers(run_id, user_id) values ($1, $2)', [id, A]));
  assert.deepEqual((await L.asService(() => q('select telemetry from public.application_run_workers'))).rows[0].telemetry, {});
  await assert.rejects(L.asService(() => q(`update public.application_run_workers set telemetry = '[]'::jsonb`)), /check/);
});

test('0014: application modes default safely and enforce limits', async () => {
  const L = await fresh();
  const q = (t, p) => L.db.query(t, p);

  await L.db.exec(await sql('0012_one_click_apply'));

  await L.asStudent(A, () => q(
    "insert into public.apply_authorizations(user_id, version, auto_submit) values ($1, 'one-click-apply-v1', true)", [A]
  ));

  await L.db.exec(await sql('0014_application_modes'));
  await L.db.exec(await sql('0014_application_modes'));

  const auth = (await q(
    'select batch_apply_enabled, automatic_apply_enabled, automatic_daily_limit from public.apply_authorizations where user_id = $1', [A]
  )).rows[0];

  assert.equal(auth.batch_apply_enabled, false);
  assert.equal(auth.automatic_apply_enabled, false);
  assert.equal(auth.automatic_daily_limit, 3);

  for (const limit of [0, -1, 11]) {
    await assert.rejects(
      L.asStudent(A, () => q(
        'update public.apply_authorizations set automatic_daily_limit = $1 where user_id = $2',
        [limit, A]
      )), /check/
    );
  }

  const run = await L.asService(() => q(
    `insert into public.application_runs(${RUN_COLS})
     values ($1, 'mode-test', 'employer', 'lever', 'X', 'Intern', 'https://jobs.lever.co/x/1', 'preparing')
     returning application_mode, batch_id`, [A]
  ));

  assert.equal(run.rows[0].application_mode, 'manual');
  assert.equal(run.rows[0].batch_id, null);

  await assert.rejects(
    L.asService(() => q(
      "update public.application_runs set application_mode = 'invalid' where user_id = $1", [A]
    )), /check/
  );

  await assert.rejects(
    L.asStudent(A, () => q(
      "update public.application_runs set application_mode = 'automatic'"
    )), /permission denied/
  );
});
