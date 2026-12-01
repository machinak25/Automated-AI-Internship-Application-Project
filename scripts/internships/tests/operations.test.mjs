// Offline tests for scheduled-operation helpers. Synthetic data; no network or credentials.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { downloadDirectory, validateSourceConfig } from '../directory-source.mjs';
import { renderSummary } from '../pipeline-summary.mjs';
import { validateConfig } from '../source-policy.mjs';
import { main as pipelineMain } from '../pipeline.mjs';

const root = new URL('../../../', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));

test('committed directory source is pinned to one commit with sizes and SHA-256 hashes', async () => {
  const config = validateSourceConfig(await json('config/internship-directory-source.json'));
  assert.ok(config.files.some(f => f.file.endsWith('.csv')));
  for (const bad of [{ ...config, commit: 'main' }, { ...config, files: [{ ...config.files[0], url: 'https://example.com/x.csv' }] },
    { ...config, files: [{ ...config.files[0], sha256: undefined }] }]) assert.throws(() => validateSourceConfig(bad));
});

test('a download whose content differs from the pinned hash is rejected and nothing is written', async () => {
  const outDir = `reports/test-download-${randomUUID()}`;
  try {
    const config = await json('config/internship-directory-source.json');
    await assert.rejects(downloadDirectory({ outDir, fetcher: async () => new Response('tampered') }), /SHA-256/);
    await assert.rejects(stat(new URL(outDir + '/provenance.json', root)));
    const bodies = new Map(config.files.map(f => [f.url, Buffer.alloc(f.bytes, 1)]));
    // Correct sizes but wrong bytes still fail the hash.
    await assert.rejects(downloadDirectory({ outDir, fetcher: async url => new Response(bodies.get(url)) }), /SHA-256/);
    assert.equal(createHash('sha256').update('x').digest('hex').length, 64);
    await assert.rejects(downloadDirectory({ outDir: '../outside' }));
  } finally { await rm(new URL(outDir, root), { recursive: true, force: true }); }
});

test('run summaries show whitelisted counts only', () => {
  const md = renderSummary([['Run', { paused: true, failures: 0, failuresByCode: { source_unavailable: 2 }, password: 'PRIVATE SECRET' }],
    ['Status', { activePublishedInternships: 21, importsPaused: true, latestRun: { summary: {} } }], ['Missing', null]]);
  assert.match(md, /imports are paused/); assert.match(md, /Internships visible to students \| 21/); assert.match(md, /source_unavailable: 2/);
  assert.doesNotMatch(md, /PRIVATE SECRET|Missing/);
});

function assertScheduleGates(text, file) {
  if (file === 'automated-internships.yml') {
    assert.match(text, /vars\.APPLYRA_PIPELINE_ENABLED == 'true'/, 'cloud runs need explicit opt-in');
    assert.match(text, /vars\.APPLYRA_PIPELINE_PAUSED != 'true'/, 'cloud runs retain the repository pause');
    assert.match(text, /PIPELINE_WRITE:.*github\.event_name == 'schedule' \|\| inputs\.write/);
    assert.match(text, /needs_write\s*\n\s*npm run internships:pipeline -- run --write/);
    if (/^\s*schedule\s*:/m.test(text)) {
      assert.match(text, /^\s*- cron: '23 \* \* \* \*'\s*$/m, 'only the reviewed hourly cadence is supported');
      assert.equal((text.match(/^\s*- cron:/gm) || []).length, 1);
    }
  } else assert.doesNotMatch(text, /^\s*schedule\s*:/m, `${file} remains outside this activation`);
}

test('cloud workflows require explicit write/activation gates and read-only repository access', async () => {
  const dir = new URL('.github/workflows/', root);
  for (const file of await readdir(dir)) {
    const text = await readFile(new URL(file, dir), 'utf8');
    assertScheduleGates(text, file);
    assert.match(text, /permissions:\s*\n\s*contents: read/, `${file} must only read repository contents`);
    assert.doesNotMatch(text, /\$\{\{\s*(inputs|github\.event\.inputs)\.[a-z_]+\s*\}\}[^\n]*\b(run|npm|node)\b/i, `${file} interpolates inputs into a shell line`);
  }
});

test('deliberately enabling the prepared hourly cron retains opt-in gates; removing either gate fails', async () => {
  const shipped = await readFile(new URL('.github/workflows/automated-internships.yml', root), 'utf8');
  const activated = shipped.replace('  # schedule:', '  schedule:').replace("  #   - cron: '23 * * * *'", "    - cron: '23 * * * *'");
  assert.match(activated, /^\s*schedule:/m);
  assertScheduleGates(activated, 'automated-internships.yml');
  for (const gate of ["vars.APPLYRA_PIPELINE_ENABLED == 'true'", "vars.APPLYRA_PIPELINE_PAUSED != 'true'"]) {
    assert.throws(() => assertScheduleGates(activated.replace(gate, 'true'), 'automated-internships.yml'));
  }
});

test('the prepared hourly worker can cover 2,000 boards daily without overlapping workers', async () => {
  const text = await readFile(new URL('.github/workflows/automated-internships.yml', root), 'utf8');
  const limit = Number(text.match(/BOARD_LIMIT:.*\|\| '(\d+)'/)?.[1]);
  assert.equal(limit, 100, 'the prepared repair uses the existing 100-board batch limit');
  assert.match(text, new RegExp(`board_limit:[\\s\\S]*?default: '${limit}'`));
  for (const [value, expected] of [['1', 0], ['100', 0], ['0', 1], ['101', 1]]) {
    assert.equal(await pipelineMain({ args: ['validate-config', '--board-limit', value], env: {},
      loadConfig: async () => ({ version: 1, sources: [], boards: [] }), loadDescriptions: async () => [],
      createClient: () => { throw new Error('Validation must never connect to a database.'); },
      log: () => {}, logError: () => {} }), expected, `explicit board limit ${value}`);
  }
  assert.match(text, /group: applyra-internship-pipeline\s*\n\s*cancel-in-progress: false/);
  assert.match(text, /timeout-minutes: 30/);
  assertScheduleGates(text, 'automated-internships.yml');
});

test('prepared directory pipeline config (if present) is valid, disabled and discovery-only', async () => {
  let config;
  try { config = await json('config/internship-pipeline.directory.json'); } catch { return; }
  validateConfig(config);
  for (const source of config.sources) {
    assert.equal(source.enabled, false); assert.equal(source.autoOnboard, false);
    assert.equal(source.policy.status, 'pending'); assert.equal(source.policy.scope, 'discovery_only');
    assert.equal(source.policy.store || source.policy.publish || source.policy.apiAccess, false);
    assert.ok(!source.boardAllowlist.some(b => `${b.provider}:${b.boardId}` === 'greenhouse:stripe'), 'Stripe stays on its existing data');
  }
  const keys = config.sources.flatMap(s => s.boardAllowlist.map(b => `${b.provider}:${b.boardId.toLowerCase()}`));
  assert.equal(new Set(keys).size, keys.length, 'no board appears twice across shards');
});

test('catch-up uses the existing schedule, single worker, bounded chunks and manual one-batch default', async () => {
  const text = await readFile(new URL('.github/workflows/automated-internships.yml', root), 'utf8');
  assert.match(text, /batch_count:[\s\S]*?default: '1'/);
  assert.match(text, /BATCH_COUNT:.*github\.event_name == 'schedule' && '10' \|\| inputs\.batch_count \|\| '1'/);
  assert.match(text, /--board-limit "\$BOARD_LIMIT" --batch-count "\$BATCH_COUNT" --budget-minutes 20/);
  assert.match(text, /group: applyra-internship-pipeline\s*\n\s*cancel-in-progress: false/);
  assert.equal((text.match(/^\s*- cron:/gm) || []).length, 1);
  assertScheduleGates(text, 'automated-internships.yml');
});
