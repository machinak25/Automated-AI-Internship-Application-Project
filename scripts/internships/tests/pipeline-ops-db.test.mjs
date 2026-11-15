// Migration 0006 on real PostgreSQL (PGlite, in memory). NO Supabase connection,
// network or environment files. Synthetic data only.
//
// Covers the four review findings:
//   1. collapsed/reduced feeds cannot create closure evidence or deactivate listings
//   2. the import pause is enforced at write time, including leased workers and old paths
//   3. automatic publishing fails closed
//   4. leased writes need a non-null run ID and a matching, unexpired lease
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { normalized } from '../common.mjs';

const file = name => readFile(new URL('../../../supabase/' + name, import.meta.url), 'utf8');
const STUDENT = '11111111-1111-4111-8111-111111111111';
const POLICY = { status: 'approved', scope: 'all_records', discover: true, apiAccess: true, store: true, publish: true,
  evidence: 'SYNTHETIC CONTRACT', reviewedBy: 'Synthetic operator', expiresAt: '2099-01-01T00:00:00Z' };
const SOURCE = { id: 'synthetic_feed', kind: 'json_feed', url: 'https://feeds.example.com/employers.json', enabled: true,
  autoOnboard: true, intervalHours: 24, boardIntervalHours: 24, policy: POLICY };
const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => normalized({ externalId: `fixture_${from + i}`, title: 'Engineering Intern',
  description: 'Synthetic', sourceUrl: `https://example.com/job/${from + i}`, applicationUrl: `https://example.com/apply/${from + i}` }));

/** 0001–0005 with Supabase stand-ins, a real profile, Stripe-like legacy listings and a bookmark. */
async function database({ apply0006 = true } = {}) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user_id', true), '')::uuid $$;
    grant usage on schema public to anon, authenticated, service_role;
    create schema storage; grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1] $$;
    create table public.profiles (user_id uuid primary key references auth.users (id) on delete cascade,
      full_name text, school text, major text, graduation_year integer, updated_at timestamptz default now());
    alter table public.profiles enable row level security;
    insert into auth.users values ('${STUDENT}', 'student@example.edu');
    insert into public.profiles (user_id, full_name, school, major, graduation_year) values ('${STUDENT}', 'Existing Student', 'UC Irvine', 'Economics', 2028);`);
  for (const m of ['0001_profile_resume_questionnaire', '0002_onboarding_universal_questionnaire', '0003_internship_discovery', '0004_importer_safety']) {
    await db.exec(await file(`migrations/${m}.sql`));
  }
  await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,description,source_url,application_url,last_verified_at,is_approved)
    values ('greenhouse','stripe','7000001','Stripe','Software Engineer, Intern','engineering','internship','Legacy','https://stripe.com/jobs/1','https://stripe.com/jobs/1',now(),true),
           ('greenhouse','stripe','7000002','Stripe','Data Analyst, Intern','data','internship','Legacy','https://stripe.com/jobs/2','https://stripe.com/jobs/2',now(),true);
    insert into public.saved_internships(user_id, internship_id) select '${STUDENT}', id from public.internships where external_id = '7000001';`);
  await db.exec(await file('migrations/0005_automated_internship_pipeline.sql'));
  if (apply0006) await db.exec(await file('migrations/0006_pipeline_operations.sql'));

  const v2 = async (action, payload = {}) => (await db.query('select public.internship_pipeline_v2($1,$2::jsonb) r', [action, JSON.stringify(payload)])).rows[0].r;
  const scalar = async q => Number((await db.query(q)).rows[0].n);
  const as = async (role, userId, fn) => {
    await db.query("select set_config('test.user_id', $1, false)", [userId || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); }
  };
  const visible = role => as(role, null, () => scalar('select count(*) n from public.internships'));
  const snapshotOf = async () => ({
    profiles: (await db.query('select * from public.profiles order by user_id')).rows,
    bookmarks: (await db.query('select * from public.saved_internships order by internship_id')).rows,
    stripe: (await db.query("select * from public.internships where board_id = 'stripe' order by external_id")).rows,
  });
  const runId = randomUUID();
  /** Resume imports (only), register and claim one authorized board. */
  async function authorizedBoard({ policy = POLICY } = {}) {
    await v2('set_control', { importsPaused: false, reason: 'test: imports only' });
    await v2('start', { runId });
    await v2('configure', { config: { version: 1, sources: [{ ...SOURCE, policy }], boards: [] } });
    await v2('claim_sources', { runId, limit: 1 });
    await v2('ingest', { runId, sourceId: SOURCE.id, complete: true, candidates: [{ company: 'Synthetic Employer', careerUrl: 'https://jobs.ashbyhq.com/fixture', provider: 'ashby', boardId: 'fixture', region: 'global' }] });
    const [board] = await v2('claim_boards', { runId, limit: 1 });
    assert.equal(board?.boardId, 'fixture');
    return board;
  }
  let tick = 0;
  const lease = async board => {
    await db.query('update public.employer_boards set next_check_at = now(), lease = null, lease_until = null where id = $1', [board.id]);
    assert.equal((await v2('claim_boards', { runId, limit: 1 }))[0]?.id, board.id);
  };
  const refresh = (board, total, list, extra = {}) => v2('refresh', { runId, boardId: board.id, startedAt: new Date(Date.now() + (++tick)).toISOString(),
    snapshot: { complete: true, total, rows: list }, ...extra });
  const noMatches = (board, total, extra = {}) => v2('record_no_matches', { runId, boardId: board.id, snapshot: { complete: true, total, rows: [] }, ...extra });
  const boardRow = async id => (await db.query('select * from public.employer_boards where id = $1', [id])).rows[0];
  /** Moves board/observation evidence back in time, as if checks were days apart. */
  const age = async (id, hours) => {
    await db.query(`update public.employer_boards set zero_match_streak_started_at = zero_match_streak_started_at - make_interval(hours => $2),
      zero_match_last_evidence_at = zero_match_last_evidence_at - make_interval(hours => $2) where id = $1`, [id, hours]);
    await db.query(`update public.internship_missing_observations set first_missing_at = first_missing_at - make_interval(hours => $1),
      last_missing_at = last_missing_at - make_interval(hours => $1)`, [hours]);
  };
  return { db, v2, scalar, as, visible, snapshotOf, runId, authorizedBoard, lease, refresh, noMatches, boardRow, age };
}

test('install: additive, rerunnable, both pauses on, and profiles/bookmarks/Stripe rows unchanged', async () => {
  const t = await database({ apply0006: false });
  try {
    const before = await t.snapshotOf();
    await t.db.exec(await file('migrations/0006_pipeline_operations.sql'));
    await t.db.exec(await file('migrations/0006_pipeline_operations.sql'));
    assert.deepEqual(await t.snapshotOf(), before);
    assert.equal(await t.visible('anon'), 2);
    assert.deepEqual(await t.v2('control_status').then(c => [c.importsPaused, c.publishingPaused, c.controlRowPresent]), [true, true, true]);
    const defaults = (await t.db.query("select column_name, column_default from information_schema.columns where table_name = 'internship_pipeline_control' and column_name like '%paused' order by 1")).rows;
    assert.deepEqual(defaults.map(r => r.column_default), ['true', 'true']);
    // A control row left by an earlier draft (never touched by an operator) is paused again on rerun...
    await t.db.exec("update public.internship_pipeline_control set imports_paused = false, publishing_paused = false, updated_by = 'migration 0006'");
    await t.db.exec(await file('migrations/0006_pipeline_operations.sql'));
    assert.equal((await t.v2('control_status')).publishingPaused, true);
    // ...but an operator's explicit decision is preserved.
    await t.v2('set_control', { importsPaused: false, reason: 'operator decision' });
    await t.db.exec(await file('migrations/0006_pipeline_operations.sql'));
    assert.equal((await t.v2('control_status')).importsPaused, false);
    // Applying as a role that does not own 0004/0005 is refused before any change.
    await t.db.exec('create role other_admin; grant create on schema public to other_admin; set role other_admin');
    await assert.rejects(t.db.exec(await file('migrations/0006_pipeline_operations.sql')), /owns migrations 0004\/0005/);
    await t.db.exec('rollback; reset role'); // the SQL Editor aborts the whole script the same way
    assert.equal((await t.v2('control_status')).importsPaused, false, 'the refused run changed nothing');
  } finally { await t.db.close(); }
});

test('problem 3: automatic publishing fails closed and needs an explicit, confirmed action', async () => {
  const t = await database();
  try {
    const board = await t.authorizedBoard();
    const first = await t.refresh(board, 100, rows(4));
    assert.equal(first.published, 0); assert.equal(first.withheld, 4); assert.equal(first.publishingPaused, true);
    assert.equal(await t.visible('anon'), 2, 'stored but not shown while publishing is paused by default');
    assert.equal(await t.scalar("select count(*) n from public.internship_publication_audit where decision = 'withheld' and reason = 'publishing_paused'"), 4);
    await assert.rejects(t.v2('set_control', { publishingPaused: false, reason: 'no confirmation' }), /confirmation/);
    await assert.rejects(t.v2('set_control', { publishingPaused: false, reason: 'wrong phrase', confirm: 'yes' }), /confirmation/);
    assert.equal(await t.visible('anon'), 2);
    await t.v2('set_control', { publishingPaused: false, reason: 'owner approved', confirm: 'enable-automatic-publishing' });
    assert.equal(await t.visible('anon'), 6); assert.equal(await t.visible('authenticated'), 6);
    // A missing control row means paused for both, everywhere.
    await t.db.exec('delete from public.internship_pipeline_control');
    assert.equal(await t.visible('anon'), 2);
    const missing = await t.v2('control_status');
    assert.deepEqual([missing.importsPaused, missing.publishingPaused, missing.controlRowPresent], [true, true, false]);
    assert.deepEqual(await t.v2('claim_boards', { runId: t.runId, limit: 1 }), []);
    assert.equal((await t.v2('status')).publishingPaused, true);
    // Restoring the row requires the same confirmed action; withdrawing permission still hides managed rows.
    await t.v2('set_control', { importsPaused: false, publishingPaused: false, reason: 'restore', confirm: 'enable-automatic-publishing' });
    assert.equal(await t.visible('anon'), 6);
    await t.v2('configure', { config: { version: 1, sources: [{ ...SOURCE, policy: { ...POLICY, publish: false } }], boards: [] } });
    assert.equal(await t.visible('anon'), 2, 'disabled permission hides managed listings even with publishing on');
    assert.equal(await t.scalar('select count(*) n from public.internships where is_approved'), 6, 'no approval flag was rewritten');
    // Students cannot touch the switch.
    for (const role of ['anon', 'authenticated']) {
      await t.as(role, STUDENT, async () => {
        await assert.rejects(t.db.query('update public.internship_pipeline_control set publishing_paused = false'));
        await assert.rejects(t.v2('set_control', { publishingPaused: false, reason: 'x', confirm: 'enable-automatic-publishing' }));
      });
    }
  } finally { await t.db.close(); }
});

test('problem 2: once a pause commits, leased workers, discovery and direct old entry points cannot write', async () => {
  const t = await database();
  try {
    const board = await t.authorizedBoard();
    await t.refresh(board, 100, rows(4));
    await t.lease(board);
    await t.db.query("update public.employer_discovery_sources set next_check_at = now(), lease = null, lease_until = null");
    assert.equal((await t.v2('claim_sources', { runId: t.runId, limit: 1 })).length, 1);
    const listings = async () => (await t.db.query('select id, title, is_active, is_approved, last_verified_at from public.internships order by id')).rows;
    const before = await listings();
    await t.v2('set_control', { importsPaused: true, reason: 'pause while a worker holds leases' });
    await assert.rejects(t.refresh(board, 100, rows(5)), /paused/);
    await assert.rejects(t.noMatches(board, 100), /paused/);
    await assert.rejects(t.v2('ingest', { runId: t.runId, sourceId: SOURCE.id, complete: true, candidates: [] }), /paused/);
    await assert.rejects(t.v2('start', { runId: randomUUID() }), /paused/);
    assert.deepEqual(await t.v2('claim_boards', { runId: t.runId, limit: 1 }), []);
    assert.deepEqual(await listings(), before, 'no listing was written after the pause');
    // The worker hands its lease back without a failure being recorded.
    const failuresBefore = (await t.boardRow(board.id)).failures;
    assert.equal((await t.v2('release_board', { runId: t.runId, boardId: board.id })).released, 1);
    assert.equal((await t.v2('release_source', { runId: t.runId, sourceId: SOURCE.id })).released, 1);
    const released = await t.boardRow(board.id);
    assert.equal(released.lease, null); assert.equal(released.failures, failuresBefore);
    // service_role can no longer reach the 0005 function or the 0004 refresh function directly.
    await t.as('service_role', null, async () => {
      await assert.rejects(t.db.query("select public.internship_pipeline('claim_boards', $1::jsonb)", [JSON.stringify({ runId: t.runId, limit: 1 })]), /permission denied/);
      await assert.rejects(t.db.query("select public.refresh_internship_board('ashby','fixture','Synthetic Employer', now(), '{}'::jsonb)"), /permission denied/);
      assert.equal((await t.db.query("select public.internship_pipeline_v2('control_status') r")).rows[0].r.importsPaused, true);
    });
    // The separate manual path cannot write a pipeline-managed board...
    const manual = (provider, boardId, company, list) => t.as('service_role', null, () => t.db.query(
      'select public.manual_refresh_internship_board($1,$2,$3,now(),$4::jsonb) r',
      [provider, boardId, company, JSON.stringify({ version: 2, complete: true, source_total: list.length, rows: list, reconcile: false, expected_removals: null })]));
    await assert.rejects(manual('ashby', 'fixture', 'Synthetic Employer', rows(5)), /managed by the automated pipeline/);
    // ...even after it is disabled, while pipeline-managed listings remain on it.
    await t.db.exec("update public.employer_boards set enabled = false where board_id = 'fixture'");
    await assert.rejects(manual('ashby', 'fixture', 'Synthetic Employer', rows(5)), /managed by the automated pipeline/);
    assert.deepEqual(await listings(), before);
    // It still serves unmanaged legacy boards (the existing Stripe path), with 0004 safeguards.
    const stripeRow = normalized({ externalId: '7000001', title: 'Software Engineer, Intern', description: 'Legacy', sourceUrl: 'https://stripe.com/jobs/1', applicationUrl: 'https://stripe.com/jobs/1' });
    assert.equal((await manual('greenhouse', 'stripe', 'Stripe', [stripeRow])).rows[0].r.refreshed, 1);
    await assert.rejects(manual('greenhouse', 'stripe', 'Stripe', []), /Empty/);
    // Students cannot call any backend entry point.
    for (const role of ['anon', 'authenticated']) {
      await t.as(role, STUDENT, async () => {
        await assert.rejects(t.v2('status'), /permission denied/);
        await assert.rejects(t.db.query('select public.manual_refresh_internship_board($1,$2,$3,now(),$4::jsonb) r',
          ['greenhouse', 'stripe', 'Stripe', JSON.stringify({ version: 2, complete: true, source_total: 1, rows: [stripeRow], reconcile: false, expected_removals: null })]), /permission denied/);
      });
    }
  } finally { await t.db.close(); }
});

test('problem 4: leased writes reject null, missing, malformed, wrong, expired and released leases', async () => {
  const t = await database();
  try {
    const board = await t.authorizedBoard();
    await t.refresh(board, 100, rows(4));
    const state = async () => (await t.db.query('select verification_status, last_verified_at, last_source_total, lease from public.employer_boards where id = $1', [board.id])).rows[0];
    const attempts = [
      ['missing run ID', { runId: undefined }], ['null run ID', { runId: null }], ['empty run ID', { runId: '' }],
      ['malformed run ID', { runId: 'not-a-uuid' }], ['another run', { runId: randomUUID() }],
    ];
    await t.lease(board);
    for (const [name, override] of attempts) {
      const before = await state();
      await assert.rejects(t.noMatches(board, 100, override), undefined, `record_no_matches: ${name}`);
      await assert.rejects(t.refresh(board, 100, rows(4), override), undefined, `refresh: ${name}`);
      assert.deepEqual(await state(), before, name);
    }
    // The exact case from the review: no lease at all and no run ID.
    await t.db.query('update public.employer_boards set lease = null, lease_until = null where id = $1', [board.id]);
    await assert.rejects(t.noMatches(board, 100, { runId: null }));
    await assert.rejects(t.noMatches(board, 100), /lease/);
    await assert.rejects(t.refresh(board, 100, rows(4)), /lease/);
    // Matching lease but no expiry, or an expired one.
    await t.db.query('update public.employer_boards set lease = $2, lease_until = null where id = $1', [board.id, t.runId]);
    await assert.rejects(t.noMatches(board, 100), /lease/);
    await t.db.query("update public.employer_boards set lease = $2, lease_until = now() - interval '1 second' where id = $1", [board.id, t.runId]);
    await assert.rejects(t.noMatches(board, 100), /lease/);
    await assert.rejects(t.refresh(board, 100, rows(4)), /lease/);
    // Released leases cannot be used again; source leases follow the same rule.
    await t.lease(board);
    await t.v2('release_board', { runId: t.runId, boardId: board.id });
    await assert.rejects(t.noMatches(board, 100), /lease/);
    await assert.rejects(t.v2('release_board', { runId: null, boardId: board.id }), /run ID/);
    await assert.rejects(t.v2('ingest', { runId: t.runId, sourceId: SOURCE.id, complete: true, candidates: [] }), /lease/);
    // A valid lease still works.
    await t.lease(board);
    assert.equal((await t.noMatches(board, 100)).verifiedNoMatches, 1);
  } finally { await t.db.close(); }
});

test('problem 1: a collapsed feed is an error, breaks closure evidence, and cannot deactivate valid listings', async () => {
  const t = await database();
  try {
    await t.v2('set_control', { publishingPaused: false, reason: 'test visibility', confirm: 'enable-automatic-publishing' });
    const board = await t.authorizedBoard();
    await t.refresh(board, 100, rows(4));
    // Three reliable zero-match checks, 21 hours apart, building mature evidence...
    for (let i = 0; i < 3; i++) {
      await t.lease(board);
      const result = await t.noMatches(board, 100);
      assert.equal(result.verifiedNoMatches, 1); assert.equal(result.closureEvidenceChecks, i + 1);
      await t.age(board.id, 25);
    }
    assert.equal(await t.scalar('select count(*) n from public.internship_missing_observations'), 0, 'zero-match checks never feed automatic closure');
    // ...then the feed collapses (3 of 100 jobs): Codex's scenario.
    const verifiedBefore = (await t.boardRow(board.id)).last_verified_at;
    await t.lease(board);
    const collapsed = await t.noMatches(board, 3);
    assert.equal(collapsed.sourceCountCollapsed, true); assert.equal(collapsed.verifiedNoMatches, 0);
    const b = await t.boardRow(board.id);
    assert.equal(b.verification_status, 'error'); assert.equal(b.last_error, 'source_count_collapsed');
    assert.deepEqual(b.last_verified_at, verifiedBefore, 'a collapsed feed is not a fresh verification');
    assert.equal(b.zero_match_streak, 0); assert.equal(b.last_source_total, 100, 'baseline is not lowered by a collapse');
    await assert.rejects(t.v2('close_held', { provider: 'ashby', boardId: 'fixture', expectedClosures: 4, reason: 'test' }), /no recent, reliable/);
    assert.equal(await t.visible('anon'), 6, 'all valid listings remain visible');
    assert.equal((await t.v2('status')).failuresByReason.source_count_collapsed, 1);
    // Slow decay is caught against the streak's starting baseline (100 -> 80 -> 64).
    for (const total of [80]) { await t.lease(board); assert.equal((await t.noMatches(board, total)).sourceCountCollapsed, false); }
    await t.age(board.id, 25);
    await t.lease(board);
    assert.equal((await t.noMatches(board, 64)).sourceCountCollapsed, true);
    // A board with no baseline cannot start a closure streak on its first check.
    await t.db.exec('update public.employer_boards set last_source_total = null, zero_match_streak = 0, zero_match_baseline_total = null');
    await t.db.exec('delete from public.internship_import_boards');
    await t.lease(board);
    assert.equal((await t.noMatches(board, 100)).closureEvidenceChecks, 0);
  } finally { await t.db.close(); }
});

test('problem 1: close_held needs a recent streak of reliable checks spanning 48h and the exact count', async () => {
  const t = await database();
  try {
    await t.v2('set_control', { publishingPaused: false, reason: 'test visibility', confirm: 'enable-automatic-publishing' });
    const board = await t.authorizedBoard();
    await t.refresh(board, 100, rows(4));
    const close = expectedClosures => t.v2('close_held', { provider: 'ashby', boardId: 'fixture', expectedClosures, reason: 'Absent from employer feed' });
    // Two checks inside 20 hours count once.
    await t.lease(board); await t.noMatches(board, 100);
    await t.lease(board); assert.equal((await t.noMatches(board, 100)).closureEvidenceChecks, 1);
    await t.age(board.id, 25);
    await t.lease(board); await t.noMatches(board, 100);
    await t.age(board.id, 25);
    await assert.rejects(close(4), /no recent, reliable/, 'only two spaced checks');
    // A failed check breaks the streak.
    await t.lease(board);
    await t.v2('fail_board', { runId: t.runId, boardId: board.id, errorCode: 'source_unavailable' });
    assert.equal((await t.boardRow(board.id)).zero_match_streak, 0);
    // A refresh with student roles also breaks it.
    for (let i = 0; i < 3; i++) { await t.lease(board); await t.noMatches(board, 100); await t.age(board.id, 25); }
    await t.lease(board); await t.refresh(board, 100, rows(4));
    assert.equal((await t.boardRow(board.id)).zero_match_streak, 0);
    // Three spaced checks over only 42 hours: not old enough.
    for (let i = 0; i < 3; i++) { await t.lease(board); await t.noMatches(board, 100); if (i < 2) await t.age(board.id, 21); }
    assert.equal((await t.boardRow(board.id)).zero_match_streak, 3);
    await t.db.query("update public.internships set last_verified_at = now() - interval '5 days' where board_id = 'fixture'");
    await assert.rejects(close(4), /no recent, reliable/, 'streak not yet 48 hours old');
    await t.db.query("update public.employer_boards set zero_match_streak_started_at = now() - interval '50 hours' where id = $1", [board.id]);
    // Stale evidence is refused.
    await t.db.query("update public.employer_boards set zero_match_last_evidence_at = now() - interval '40 hours' where id = $1", [board.id]);
    await assert.rejects(close(4), /no recent, reliable/);
    await t.db.query('update public.employer_boards set zero_match_last_evidence_at = now() where id = $1', [board.id]);
    await assert.rejects(close(3), /count/); await assert.rejects(close(5), /count/);
    await assert.rejects(t.v2('close_held', { provider: 'ashby', boardId: 'fixture', expectedClosures: 4, reason: ' ' }), /reason/);
    // Listings seen in a feed after the streak began are never eligible.
    await t.db.query("update public.internships set last_verified_at = now() where external_id = 'fixture_0'");
    await assert.rejects(close(4), /recently seen/);
    await t.db.query("update public.internships set last_verified_at = now() - interval '5 days' where board_id = 'fixture'");
    const user = randomUUID(); await t.db.query('insert into auth.users(id) values($1)', [user]);
    await t.db.query("insert into public.saved_internships(user_id, internship_id) select $1, id from public.internships where external_id = 'fixture_1'", [user]);
    assert.equal((await close(4)).closed, 4);
    assert.equal(await t.visible('anon'), 2, 'only the Stripe listings remain');
    assert.equal(await t.scalar('select count(*) n from public.saved_internships'), 2, 'bookmarks are kept');
    assert.equal(await t.scalar("select count(*) n from public.internships where board_id = 'stripe' and is_active and is_approved"), 2);
    assert.equal(await t.scalar("select count(*) n from public.internship_publication_audit where reason = 'operator_confirmed_absent_zero_match_board'"), 4);
  } finally { await t.db.close(); }
});

test('problem 1: reduced feeds on the refresh path cannot add, mature or act on missing-listing evidence', async () => {
  const t = await database();
  try {
    await t.v2('set_control', { publishingPaused: false, reason: 'test visibility', confirm: 'enable-automatic-publishing' });
    const board = await t.authorizedBoard();
    const observations = async () => (await t.db.query('select internship_id, observations, first_missing_at, last_missing_at from public.internship_missing_observations order by internship_id')).rows;
    // First refresh has no baseline: no evidence even for listings it does not contain.
    const firstRefresh = await t.refresh(board, 100, rows(8));
    assert.equal(firstRefresh.evidenceSuppressed, true);
    // A normal, non-reduced feed missing one listing records evidence as in 0005.
    await t.lease(board); assert.equal((await t.refresh(board, 100, rows(7))).evidenceSuppressed, false);
    assert.equal(await t.scalar('select count(*) n from public.internship_missing_observations'), 1);
    // Make that evidence two checks old and nearly mature.
    await t.db.exec("update public.internship_missing_observations set observations = 2, first_missing_at = now() - interval '60 hours', last_missing_at = now() - interval '25 hours'");
    const before = await observations();
    // A reduced feed (7 -> 4 student roles) would have added and matured evidence and closed fixture_7 in 0005.
    await t.lease(board);
    const reduced = await t.refresh(board, 100, rows(4));
    assert.equal(reduced.evidenceSuppressed, true); assert.equal(reduced.closed, 0);
    assert.deepEqual(await observations(), before, 'no new, incremented or matured evidence');
    assert.equal(await t.scalar("select count(*) n from public.internships where board_id = 'fixture' and is_active"), 8, 'nothing deactivated');
    // Source totals: a 24% drop is within the rule (normal evidence); a drop past 25% is
    // refused by the 0004 safeguard as a whole, so it writes neither listings nor evidence.
    await t.lease(board); await t.refresh(board, 100, rows(4));
    await t.lease(board);
    assert.equal((await t.refresh(board, 76, rows(4))).evidenceSuppressed, false);
    const beforeCliff = await observations();
    const listingsBefore = (await t.db.query("select id, last_verified_at from public.internships where board_id = 'fixture' order by id")).rows;
    await t.lease(board);
    await assert.rejects(t.refresh(board, 56, rows(4)));
    assert.deepEqual(await observations(), beforeCliff);
    assert.deepEqual((await t.db.query("select id, last_verified_at from public.internships where board_id = 'fixture' order by id")).rows, listingsBefore);
    // Stable feeds still close listings exactly as 0005 intends (>=3 checks over 48h, <=25%).
    const stable = await database();
    try {
      await stable.v2('set_control', { publishingPaused: false, reason: 'test', confirm: 'enable-automatic-publishing' });
      const sb = await stable.authorizedBoard();
      await stable.refresh(sb, 100, rows(8));
      const closedPerCheck = [];
      for (let i = 0; i < 3; i++) {
        await stable.lease(sb); closedPerCheck.push((await stable.refresh(sb, 100, rows(7))).closed);
        await stable.db.exec("update public.internship_missing_observations set first_missing_at = first_missing_at - interval '25 hours', last_missing_at = last_missing_at - interval '25 hours'");
      }
      assert.deepEqual(closedPerCheck, [0, 0, 1], 'closed on the third complete check, 50 hours after first absence');
      assert.equal(await stable.scalar("select count(*) n from public.internships where board_id = 'fixture' and not is_active"), 1);
    } finally { await stable.db.close(); }
  } finally { await t.db.close(); }
});

test('0005 safeguards still apply, status is complete, and the admin overview stays aggregate-only', async () => {
  const t = await database();
  try {
    const board = await t.authorizedBoard();
    await t.lease(board);
    await assert.rejects(t.refresh(board, 0, []));
    await assert.rejects(t.v2('drop_everything'));
    await t.refresh(board, 100, rows(4));
    await t.v2('finish', { runId: t.runId, summary: { failures: 0, boards: 1 } });
    const s = await t.v2('status');
    for (const key of ['authorizedBoards', 'publishingBoards', 'pendingPermissionReviews', 'blockedBoards', 'boardsWithMatches',
      'boardsVerifiedNoMatches', 'boardsWithClosureEvidence', 'pipelineManagedActiveInternships', 'newInternships24h',
      'policiesExpiringSoon', 'lastSuccessfulRunAt', 'importsPaused', 'publishingPaused', 'controlRowPresent']) assert.ok(key in s, key);
    assert.equal(s.authorizedBoards, 1); assert.equal(s.publishingBoards, 0, 'publishing is still paused');
    assert.equal(s.activePublishedInternships, 2); assert.equal(s.newInternships24h, 4);
    const admin = randomUUID();
    await t.db.query('insert into auth.users(id) values($1)', [admin]);
    await t.db.query("insert into public.pipeline_admins(user_id, note) values($1, 'founder')", [admin]);
    const overview = () => t.db.query('select public.pipeline_admin_overview() r');
    await assert.rejects(t.as('anon', null, overview));
    await assert.rejects(t.as('authenticated', STUDENT, overview), /authorized/i);
    const data = (await t.as('authenticated', admin, overview)).rows[0].r;
    assert.equal(data.companies, 1);
    assert.ok(!JSON.stringify(data).match(/fixture|example\.com|SYNTHETIC|evidence|reviewedBy/));
    for (const role of ['anon', 'authenticated']) {
      await t.as(role, admin, async () => {
        for (const table of ['pipeline_admins', 'internship_pipeline_control', 'employer_boards']) await assert.rejects(t.db.query(`select * from public.${table}`));
      });
    }
    // Function privileges: only the intended roles can execute each entry point.
    const can = async (role, fn) => (await t.db.query('select has_function_privilege($1, $2, $3) v', [role, fn, 'execute'])).rows[0].v;
    const fns = { v2: 'public.internship_pipeline_v2(text,jsonb)', v1: 'public.internship_pipeline(text,jsonb)',
      refresh: 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)', manual: 'public.manual_refresh_internship_board(text,text,text,timestamptz,jsonb)',
      overview: 'public.pipeline_admin_overview()', publish: 'public.pipeline_can_publish(text,text)' };
    const matrix = {};
    for (const role of ['anon', 'authenticated', 'service_role']) for (const [k, fn] of Object.entries(fns)) matrix[`${role}.${k}`] = await can(role, fn);
    assert.deepEqual(matrix, {
      'anon.v2': false, 'anon.v1': false, 'anon.refresh': false, 'anon.manual': false, 'anon.overview': false, 'anon.publish': true,
      'authenticated.v2': false, 'authenticated.v1': false, 'authenticated.refresh': false, 'authenticated.manual': false, 'authenticated.overview': true, 'authenticated.publish': true,
      'service_role.v2': true, 'service_role.v1': false, 'service_role.refresh': false, 'service_role.manual': true, 'service_role.overview': false, 'service_role.publish': true,
    });
  } finally { await t.db.close(); }
});
