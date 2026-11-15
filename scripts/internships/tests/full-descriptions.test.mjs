// Full-description importing: per-employer permission, sanitization, refresh and preservation.
// Offline only: fake HTTP, PGlite (real PostgreSQL) with migrations 0001–0006. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { MAX_DESCRIPTION_LENGTH, descriptionSnapshot, metadataSnapshot, plainText } from '../common.mjs';
import { descriptionsAllowed, loadDescriptionPermissions, validateDescriptionPermissions } from '../description-permissions.mjs';
import { fetchGreenhouse } from '../greenhouse.mjs';
import { fetchLever } from '../lever.mjs';
import { fetchAshby } from '../ashby.mjs';
import { collect, main, runPipeline } from '../pipeline.mjs';
import { parseDescription } from '../../../src/lib/internship-description.ts';

const root = new URL('../../../', import.meta.url);
const sleep = async () => {};
const grant = (over = {}) => ({ provider: 'ashby', boardId: 'authorized_board', company: 'Authorized Employer', status: 'approved',
  descriptions: true, evidenceType: 'employer_written_permission', evidence: 'SYNTHETIC: written permission filed for tests',
  reviewedBy: 'Synthetic reviewer', reviewedAt: '2026-11-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', ...over });
const board = (over = {}) => ({ id: randomUUID(), provider: 'ashby', boardId: 'authorized_board', company: 'Authorized Employer',
  region: 'global', enabled: true, accessReviewed: true, ...over });

// Hostile markup an employer feed could contain (Greenhouse sends it HTML-escaped).
const HOSTILE = `<h3>What you will do</h3><ul><li>Build data pipelines</li><li>Ship dashboards</li></ul>
  <script>alert('x')</script><img src=x onerror="alert(1)"><a href="javascript:alert(2)">Click</a>
  <iframe src="https://evil.example"></iframe><!-- hidden --><style>body{display:none}</style>
  <h3>Qualifications</h3><ul><li>Pursuing a degree</li><li>SQL‮ experience</li></ul><p>Benefits: housing stipend.</p>`;
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const assertSafe = text => {
  assert.doesNotMatch(text, /[<>]|onerror|javascript:|alert|iframe|display:none|hidden|‮/i, text);
};

test('the shipped permission file has no grants: every board stays metadata-only by default', async () => {
  const grants = await loadDescriptionPermissions(new URL('config/internship-description-permissions.json', root).pathname);
  assert.deepEqual(grants, []);
  assert.equal(descriptionsAllowed(grants, board()), false);
  const logs = [];
  assert.equal(await main({ args: ['validate-config', '--config', 'config/internship-pipeline.json'], log: m => logs.push(m), logError: m => logs.push(m) }), 0);
  assert.match(logs.at(-1), /"descriptionGrants":0,"boardsWithFullDescriptions":0/);
});

test('a grant counts only while approved, current, documented, and for the exact board and company', async () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(descriptionsAllowed([grant()], board(), now), true);
  for (const [why, g, b] of [
    ['expired', grant({ expiresAt: '2026-11-30T00:00:00Z' }), board()], ['revoked', grant({ status: 'revoked' }), board()],
    ['pending', grant({ status: 'pending' }), board()], ['descriptions off', grant({ descriptions: false }), board()],
    ['other board', grant(), board({ boardId: 'someone_else' })], ['other provider', grant(), board({ provider: 'lever' })],
    ['company mismatch', grant(), board({ company: 'Impostor Inc' })], ['no evidence', grant({ evidence: ' ' }), board()],
  ]) assert.equal(descriptionsAllowed([g], b, now), false, why);
  assert.equal(descriptionsAllowed([grant({ boardId: 'AUTHORIZED_BOARD', company: ' authorized employer ' })], board(), now), true, 'case-insensitive identity');

  const file = grants => ({ version: 1, grants });
  validateDescriptionPermissions(file([grant(), grant({ boardId: 'other', status: 'pending', evidence: undefined })]));
  for (const bad of [[grant({ evidence: 'too short' })], [grant({ evidenceType: 'public_posting' })], [grant({ reviewedBy: '' })],
    [grant({ expiresAt: '2026-10-01T00:00:00Z' })], [grant(), grant({ boardId: 'Authorized_Board' })],
    [grant({ provider: 'greenhouse', boardId: 'stripe', company: 'Stripe' })], [grant({ provider: 'workday' })]]) {
    assert.throws(() => validateDescriptionPermissions(file(bad)), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(await loadDescriptionPermissions('missing.json', async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); }), []);
  await assert.rejects(loadDescriptionPermissions('bad.json', async () => '{not json'), /not valid JSON/);
  await assert.rejects(loadDescriptionPermissions('bad.json', async () => JSON.stringify(file([grant({ evidence: '' })]))), /needs evidence/);
});

test('descriptions are reduced to plain text: scripts, handlers, links, frames and hidden content cannot survive', () => {
  for (const input of [HOSTILE, escapeHtml(HOSTILE), escapeHtml(escapeHtml(HOSTILE))]) {
    const text = plainText(input);
    assertSafe(text);
    for (const kept of ['What you will do', 'Build data pipelines', 'Qualifications', 'SQL experience', 'Benefits: housing stipend.']) assert.ok(text.includes(kept), kept);
  }
  // The stored text renders as the Stripe-style sections and bullet lists.
  const sections = parseDescription(plainText(escapeHtml(HOSTILE)));
  assert.deepEqual(sections.map(s => s.heading), ['What you will do', 'Qualifications']);
  assert.deepEqual(sections[0].blocks[0], { type: 'list', items: ['Build data pipelines', 'Ship dashboards', 'Click'] });
  assert.equal(sections[1].requirements, true);

  // The pipeline snapshot keeps only whitelisted fields and re-strips any markup an adapter let through.
  const row = { external_id: '1', title: 'Data Intern', location: null, work_mode: null, category: 'data', opportunity_type: 'internship',
    source_url: 'https://jobs.ashbyhq.com/a/1', application_url: 'https://jobs.ashbyhq.com/a/1/application', published_at: null,
    application_deadline: null, description: HOSTILE, raw_html: HOSTILE, internal_notes: 'secret' };
  const [safe] = descriptionSnapshot({ complete: true, total: 1, rows: [row] }).rows;
  assertSafe(safe.description);
  assert.deepEqual(Object.keys(safe).sort(), [...Object.keys(row).filter(k => !['raw_html', 'internal_notes'].includes(k))].sort());
  assert.equal(metadataSnapshot({ complete: true, total: 1, rows: [row] }).rows[0].description, '');
  assert.throws(() => descriptionSnapshot({ complete: true, total: 1, rows: [{ ...row, description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1) }] }), /safety limit/);
});

function greenhouseGet(content) {
  return async url => {
    if (url.endsWith('/jobs')) return { meta: { total: 2 }, jobs: [
      { id: 11, title: 'Data Science Intern', absolute_url: 'https://boards.greenhouse.io/acme/jobs/11', location: { name: 'New York, NY' }, departments: [] },
      { id: 12, title: 'Senior Staff Engineer', absolute_url: 'https://boards.greenhouse.io/acme/jobs/12', location: { name: 'Remote' }, departments: [] }] };
    if (url.endsWith('/jobs/11')) return { id: 11, title: 'Data Science Intern', content: escapeHtml(content), absolute_url: 'https://boards.greenhouse.io/acme/jobs/11',
      location: { name: 'New York, NY' }, departments: [{ name: 'Data' }], first_published: '2026-11-01T09:00:00-05:00', application_deadline: null };
    throw new Error(`unexpected ${url}`);
  };
}
const leverJob = { id: 'lever-1', text: 'Design Intern', hostedUrl: 'https://jobs.lever.co/acme/lever-1', applyUrl: 'https://jobs.lever.co/acme/lever-1/apply',
  categories: { location: 'San Francisco, CA', commitment: 'Internship', department: 'Design' }, workplaceType: 'hybrid',
  descriptionPlain: 'We design delightful products.', lists: [{ text: 'What you will do', content: '<li>Prototype flows</li><li>Run user tests</li>' },
    { text: 'Requirements', content: '<li>Portfolio</li><li>Figma</li>' }], additionalPlain: 'Benefits: housing stipend.' };
const ashbyJob = (boardId, id, html) => ({ title: 'Software Engineer Intern', isListed: true, jobUrl: `https://jobs.ashbyhq.com/${boardId}/${id}`,
  applyUrl: `https://jobs.ashbyhq.com/${boardId}/${id}/application`, location: 'Remote', workplaceType: 'Remote', department: 'Engineering',
  employmentType: 'Intern', publishedAt: '2026-11-01T00:00:00.000Z', descriptionHtml: html });

test('Greenhouse, Lever and Ashby return the full description only when asked, and the same IDs and links either way', async () => {
  const gh = { provider: 'greenhouse', boardId: 'acme', company: 'Acme', enabled: true, accessReviewed: true };
  const ghFull = await fetchGreenhouse(gh, { get: greenhouseGet(HOSTILE), sleep });
  const ghMeta = await fetchGreenhouse(gh, { get: greenhouseGet(HOSTILE), sleep, metadataOnly: true });
  const lv = { provider: 'lever', boardId: 'acme', company: 'Acme', enabled: true, accessReviewed: true };
  const leverGet = async () => [leverJob];
  const lvFull = await fetchLever(lv, { get: leverGet, sleep });
  const lvMeta = await fetchLever(lv, { get: leverGet, sleep, metadataOnly: true });
  const ab = { provider: 'ashby', boardId: 'acme', company: 'Acme', enabled: true, accessReviewed: true };
  const ashbyGet = async () => ({ jobs: [ashbyJob('acme', 'a1', HOSTILE)] });
  const abFull = await fetchAshby(ab, { get: ashbyGet });
  const abMeta = await fetchAshby(ab, { get: ashbyGet, metadataOnly: true });

  for (const [name, full, meta, expected] of [['greenhouse', ghFull, ghMeta, ['What you will do', 'Qualifications', 'Benefits']],
    ['lever', lvFull, lvMeta, ['We design delightful products.', 'Prototype flows', 'Requirements', 'Figma', 'Benefits: housing stipend.']],
    ['ashby', abFull, abMeta, ['What you will do', 'Qualifications', 'Benefits']]]) {
    assert.equal(full.rows.length, 1, name);
    for (const text of expected) assert.ok(full.rows[0].description.includes(text), `${name}: ${text}`);
    assertSafe(full.rows[0].description);
    assert.equal(meta.rows[0].description, '', `${name} metadata-only`);
    for (const key of ['external_id', 'source_url', 'application_url', 'title']) assert.equal(full.rows[0][key], meta.rows[0][key], `${name} ${key}`);
  }
  assert.equal(ghFull.rows[0].published_at, '2026-11-01T14:00:00.000Z', 'Greenhouse detail adds the published date');
  assert.match(lvFull.rows[0].description, /Requirements\nPortfolio\nFigma/);
});

test('the worker requests and keeps descriptions only for boards with a grant, even if an adapter ignores metadataOnly', async () => {
  const leaky = { ashby: async () => ({ complete: true, total: 1, rows: [{ external_id: 'x1', title: 'Data Intern', location: null, work_mode: null,
    category: 'data', opportunity_type: 'internship', source_url: 'https://jobs.ashbyhq.com/a/x1', application_url: 'https://jobs.ashbyhq.com/a/x1/apply',
    published_at: null, application_deadline: null, description: 'Employer prose' }] }) };
  const seen = [];
  const spy = { ashby: async (b, options) => { seen.push(options.metadataOnly); return leaky.ashby(); } };
  assert.equal((await collect(board(), { adapters: spy })).rows[0].description, '');
  assert.equal((await collect(board(), { adapters: spy, fullDescriptions: true })).rows[0].description, 'Employer prose');
  assert.deepEqual(seen, [true, false]);

  const granted = board(); const plain = board({ boardId: 'metadata_board', company: 'Metadata Employer' });
  const queue = [granted, plain]; const refreshed = []; const events = [];
  const call = async (_, action, payload) => {
    if (action === 'version') return { version: 6 };
    if (action === 'control_status') return { importsPaused: false };
    if (action === 'claim_sources') return [];
    if (action === 'claim_boards') return queue.length ? [queue.shift()] : [];
    if (action === 'refresh') { refreshed.push(payload); return { refreshed: 1, published: 1, withheld: 0, closed: 0 }; }
    return {};
  };
  const result = await runPipeline({ client: {}, call, descriptionGrants: [grant()], collectBoard: (b, options) => collect(b, { ...options, adapters: leaky }),
    log: line => events.push(JSON.parse(line)) });
  assert.deepEqual(refreshed.map(p => p.snapshot.rows[0].description), ['Employer prose', '']);
  assert.deepEqual([result.descriptionBoards, result.descriptionsStored, result.boards, result.failures], [1, 1, 2, 0]);
  assert.deepEqual(events.filter(e => e.kind === 'board_complete').map(e => [e.content, e.descriptions]), [['full_descriptions', 1], ['metadata_only', 0]]);
  // A test or caller that passes no grants gets metadata-only.
  queue.push(board()); refreshed.length = 0;
  await runPipeline({ client: {}, call, collectBoard: (b, options) => collect(b, { ...options, adapters: leaky }), log: () => {} });
  assert.equal(refreshed[0].snapshot.rows[0].description, '');
});

test('database: authorized descriptions are stored, shown, updated and cleared in place; Stripe, students and bookmarks are untouched', async () => {
  const STUDENT = '11111111-1111-4111-8111-111111111111';
  const file = name => readFile(new URL('supabase/' + name, root), 'utf8');
  const db = new PGlite();
  try {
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
      values ('greenhouse','stripe','7000001','Stripe','Software Engineer, Intern','engineering','internship','About Stripe\nStripe is a financial infrastructure platform.','https://stripe.com/jobs/1','https://stripe.com/jobs/1',now(),true);
      insert into public.saved_internships(user_id, internship_id) select '${STUDENT}', id from public.internships where external_id = '7000001';`);
    await db.exec(await file('migrations/0005_automated_internship_pipeline.sql'));
    await db.exec(await file('migrations/0006_pipeline_operations.sql'));

    const v2 = async (action, payload = {}) => (await db.query('select public.internship_pipeline_v2($1,$2::jsonb) r', [action, JSON.stringify(payload ?? {})])).rows[0].r;
    const rows = async boardId => (await db.query('select id, external_id, description, source_url, application_url from public.internships where board_id = $1 order by external_id', [boardId])).rows;
    const preserved = async () => ({
      profiles: (await db.query('select * from public.profiles')).rows,
      stripe: (await db.query("select * from public.internships where board_id = 'stripe'")).rows,
      bookmarks: (await db.query(`select s.* from public.saved_internships s join public.internships i on i.id = s.internship_id
        where i.board_id = 'stripe' order by s.internship_id`)).rows,
    });
    const before = await preserved();

    await v2('set_control', { importsPaused: false, reason: 'test: imports' });
    await v2('set_control', { publishingPaused: false, confirm: 'enable-automatic-publishing', reason: 'test: publishing' });
    const policy = { status: 'approved', scope: 'all_records', discover: true, apiAccess: true, store: true, publish: true,
      evidence: 'SYNTHETIC CONTRACT', reviewedBy: 'Synthetic operator', expiresAt: '2099-01-01T00:00:00Z' };
    await v2('configure', { config: { version: 1, boards: [], sources: [{ id: 'synthetic_feed', kind: 'json_feed', url: 'https://feeds.example.com/employers.json',
      enabled: true, autoOnboard: true, intervalHours: 24, boardIntervalHours: 24, policy }] } });
    const setupRun = randomUUID();
    await v2('start', { runId: setupRun });
    await v2('claim_sources', { runId: setupRun, limit: 1 });
    await v2('ingest', { runId: setupRun, sourceId: 'synthetic_feed', complete: true, candidates: [
      { company: 'Authorized Employer', careerUrl: 'https://jobs.ashbyhq.com/authorized_board', provider: 'ashby', boardId: 'authorized_board', region: 'global' },
      { company: 'Metadata Employer', careerUrl: 'https://jobs.ashbyhq.com/metadata_board', provider: 'ashby', boardId: 'metadata_board', region: 'global' }] });

    let html = HOSTILE;
    const fakeAshby = async url => {
      const boardId = url.split('/').at(-1);
      return { jobs: [ashbyJob(boardId, `${boardId}-1`, html), ashbyJob(boardId, `${boardId}-2`, html)] };
    };
    const run = descriptionGrants => runPipeline({ client: {}, call: (_, action, payload) => v2(action, payload), sourceLimit: 1, boardLimit: 10,
      descriptionGrants, collectBoard: (b, options) => collect(b, { ...options, get: fakeAshby }), log: () => {} });
    const due = () => db.exec('update public.employer_boards set next_check_at = now(), lease = null, lease_until = null');

    // 1. First import: only the authorized board stores descriptions; both boards get listings.
    const first = await run([grant()]);
    assert.deepEqual([first.boards, first.failures, first.descriptionBoards, first.descriptionsStored], [2, 0, 1, 2]);
    const authorized = await rows('authorized_board');
    assert.equal(authorized.length, 2);
    for (const row of authorized) { assert.match(row.description, /What you will do\nBuild data pipelines/); assertSafe(row.description); }
    assert.deepEqual((await rows('metadata_board')).map(r => r.description), ['', '']);
    // Students see it: anonymous visitors can read the published description.
    await db.exec('set role anon');
    try { assert.match((await db.query("select description from public.internships where board_id = 'authorized_board' limit 1")).rows[0].description, /Qualifications/); }
    finally { await db.exec('reset role'); }

    // A student bookmarks a pipeline listing between refreshes.
    await db.query('insert into public.saved_internships(user_id, internship_id) values ($1, $2)', [STUDENT, authorized[0].id]);

    // 2. The employer edits the posting: the next scheduled refresh updates it in place.
    html = HOSTILE.replace('Ship dashboards', 'Ship dashboards and present findings');
    await due();
    assert.equal((await run([grant()])).failures, 0);
    const updated = await rows('authorized_board');
    assert.deepEqual(updated.map(r => [r.id, r.external_id, r.source_url, r.application_url]), authorized.map(r => [r.id, r.external_id, r.source_url, r.application_url]), 'same IDs and links');
    for (const row of updated) assert.match(row.description, /Ship dashboards and present findings/);
    assert.equal(Number((await db.query("select count(*) n from public.internships where board_id <> 'stripe'")).rows[0].n), 4, 'no duplicates');

    // 3. Grant removed or expired: the next refresh stores metadata only and clears the text in place.
    await due();
    assert.equal((await run([grant({ expiresAt: '2026-01-01T00:00:00Z', reviewedAt: '2025-01-01T00:00:00Z' })])).descriptionBoards, 0);
    const cleared = await rows('authorized_board');
    assert.deepEqual(cleared.map(r => r.id), authorized.map(r => r.id));
    assert.deepEqual(cleared.map(r => r.description), ['', '']);
    assert.equal(Number((await db.query('select count(*) n from public.saved_internships where internship_id = $1', [authorized[0].id])).rows[0].n), 1, 'bookmark kept');

    // Stripe's manually imported description, the student's profile and the existing bookmark never changed.
    assert.deepEqual(await preserved(), before);
  } finally { await db.close(); }
});
