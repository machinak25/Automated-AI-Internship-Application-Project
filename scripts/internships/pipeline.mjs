import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createBackendClient } from './backend.mjs';
import { ImporterError, PROVIDERS, descriptionSnapshot, metadataSnapshot, safeErrorMessage, validateBoard, validateSnapshot } from './common.mjs';
import { DESCRIPTION_PERMISSIONS_FILE, descriptionPermissionSummary, descriptionsAllowed, loadDescriptionPermissions } from './description-permissions.mjs';
import { importers } from './runner.mjs';
import { candidate, discover } from './discovery.mjs';
import { apiGetter } from './source-http.mjs';
import { policyAllows, validateConfig } from './source-policy.mjs';

/** Migration 0006 entry point. It delegates to the 0005 function, keeping all of its safeguards. */
export const PIPELINE_RPC = 'internship_pipeline_v2';
export const LEGACY_PIPELINE_RPC = 'internship_pipeline';
const MIGRATION_0006 = 'Migration 0006 is not installed, or the database could not be reached. Apply supabase/migrations/0006_pipeline_operations.sql (test project first), then retry.';

// Only this exact, confirmed PostgreSQL rejection is a known source safety hold.
// All other SQL/HTTP/network failures remain ambiguous and require attention.
export class PipelineDatabaseError extends ImporterError {
  constructor(action, error) {
    const collapsed = action === 'refresh' && error?.code === 'P0001' &&
      error?.message === 'Source count fell by more than 25 percent; manual investigation required';
    super(collapsed ? 'Source count safety guard rejected this refresh; existing listings and baseline were preserved.'
      : 'Pipeline database operation was not confirmed. Inspect run/board metadata before retrying.');
    this.failureCode = collapsed ? 'source_count_collapsed' : 'database_outcome_unknown';
    this.databaseCode = ['P0001','57014','23505','23514','42501','PGRST202'].includes(error?.code) ? error.code : undefined;
  }
}
export async function rpc(client, action, payload = {}) {
  let response;
  try { response = await client.rpc(PIPELINE_RPC, { p_action: action, p_payload: payload }); }
  catch { throw new PipelineDatabaseError(action); }
  // Never retry a write RPC: a lost response may follow a committed transaction.
  if (response?.error || response?.data === null || response?.data === undefined)
    throw new PipelineDatabaseError(action, response?.error);
  return response.data;
}

/** Read-only status that still works on a database without 0006 (reporting it as such). */
export async function statusRpc(client) {
  const { data, error } = await client.rpc(PIPELINE_RPC, { p_action: 'status', p_payload: {} });
  if (!error && data) return { ...data, migration0006: true };
  if (error?.code === 'PGRST202') {
    const legacy = await client.rpc(LEGACY_PIPELINE_RPC, { p_action: 'status', p_payload: {} });
    if (!legacy.error && legacy.data) return { ...legacy.data, migration0006: false };
  }
  throw new ImporterError('Pipeline status could not be read. Check migrations 0005/0006 and the backend environment.');
}

async function requireOperations(call, client) {
  let version;
  try { version = await call(client, 'version'); } catch { throw new ImporterError(MIGRATION_0006); }
  if (!Number.isInteger(version?.version) || version.version < 6) throw new ImporterError(MIGRATION_0006);
}

/**
 * Same provider adapters and complete-snapshot guards as the existing manual
 * importer. A complete, nonempty feed with no student roles is returned with
 * zero rows so the worker can record the board as verified; it can never
 * refresh, approve or close listings. An empty feed is still rejected.
 * Full descriptions are requested only when the caller has checked a description grant.
 */
export async function collect(board, { adapters = importers, get = apiGetter(), sleep, fullDescriptions = false } = {}) {
  validateBoard(board);
  const adapter = adapters[board.provider];
  if (!adapter) throw new ImporterError('Unsupported pipeline provider.');
  const raw = await adapter(board, { get, metadataOnly: fullDescriptions !== true, ...(sleep ? { sleep } : {}) });
  const snapshot = fullDescriptions === true ? descriptionSnapshot(raw) : metadataSnapshot(raw);
  if (snapshot?.complete === true && Array.isArray(snapshot.rows) && snapshot.rows.length === 0 &&
      Number.isSafeInteger(snapshot.total) && snapshot.total > 0 && snapshot.total <= 100000) {
    return { complete: true, total: snapshot.total, rows: [] };
  }
  validateSnapshot(snapshot);
  return snapshot;
}

const SUMMARY_KEYS = ['sources', 'discovered', 'unresolved', 'conflicts', 'boards', 'refreshed', 'published', 'withheld',
  'closed', 'verifiedNoMatches', 'listingsHeld', 'failures', 'descriptionBoards', 'descriptionsStored'];

/** After any failed write, ask the database whether imports were paused meanwhile. */
async function pausedNow(call, client) {
  try { return (await call(client, 'control_status'))?.importsPaused !== false; } catch { return false; }
}

export async function runPipeline({ client, sourceLimit = 5, boardLimit = 50, budgetMs = 1200000,
  discoverSource = discover, collectBoard = collect, call = rpc, log = console.log, now = Date.now, descriptionGrants = [] } = {}) {
  const runId = randomUUID(); const until = now() + budgetMs;
  const summary = Object.fromEntries(SUMMARY_KEYS.map(key => [key, 0]));
  const failuresByCode = {};
  const event = (kind, fields = {}) => log(JSON.stringify({ kind, runId, ...fields }));
  await requireOperations(call, client);
  // Fail closed: anything other than an explicit "not paused" means no work.
  const control = await call(client, 'control_status');
  if (control?.importsPaused !== false) {
    event('run_skipped', { reason: 'imports_paused' });
    return { runId: null, paused: true, ...summary, failuresByCode };
  }
  const fail = code => { summary.failures++; failuresByCode[code] = (failuresByCode[code] || 0) + 1; };
  let stoppedForPause = false;
  await call(client, 'start', { runId });
  try {
    // Claim one item at a time so timeouts do not strand the remainder of a batch.
    for (let i = 0; i < sourceLimit && now() < until; i++) {
      const sources = await call(client, 'claim_sources', { runId, limit: 1 });
      if (!Array.isArray(sources) || sources.length > 1) throw new ImporterError('Invalid source queue response.');
      if (!sources.length) break;
      const source = sources[0];
      try {
        const found = await discoverSource(source);
        const result = await call(client, 'ingest', { runId, sourceId: source.id, ...found });
        summary.sources++;
        for (const key of ['discovered', 'unresolved', 'conflicts']) summary[key] += count(result[key]);
        event('discovery_complete', { sourceId: source.id, discovered: count(result.discovered), unresolved: count(result.unresolved), conflicts: count(result.conflicts) });
      } catch (error) {
        if (await pausedNow(call, client)) {
          // A pause committed while this source was in flight: give it back, no penalty.
          await call(client, 'release_source', { runId, sourceId: source.id });
          stoppedForPause = true; event('run_stopped', { reason: 'imports_paused' }); break;
        }
        const errorCode = failureCode(error); fail(errorCode);
        await call(client, 'fail_source', { runId, sourceId: source.id, errorCode });
        event('discovery_failed', { sourceId: source.id, errorCode });
      }
    }
    for (let i = 0; i < boardLimit && now() < until && !stoppedForPause; i++) {
      const boards = await call(client, 'claim_boards', { runId, limit: 1 });
      if (!Array.isArray(boards) || boards.length > 1) throw new ImporterError('Invalid board queue response.');
      if (!boards.length) break;
      const board = boards[0];
      try {
        const startedAt = new Date(now()).toISOString();
        // Checked per board, at claim time, so an expired or removed grant takes effect immediately.
        const fullDescriptions = descriptionsAllowed(descriptionGrants, board, now());
        // Defense in depth: without a grant, even an adapter ignoring metadataOnly cannot persist prose.
        const collected = await collectBoard(board, { fullDescriptions });
        const snapshot = fullDescriptions ? descriptionSnapshot(collected) : metadataSnapshot(collected);
        if (snapshot.rows.length) validateSnapshot(snapshot);
        summary.boards++;
        if (snapshot.rows.length === 0) {
          const result = await call(client, 'record_no_matches', { runId, boardId: board.id, snapshot });
          if (result.sourceCountCollapsed === true) {
            // The database recorded the board as failed; it is not a verification.
            fail('source_count_collapsed');
            event('board_source_collapsed', { boardId: board.id, provider: board.provider, sourceTotal: count(result.sourceTotal) });
            continue;
          }
          summary.verifiedNoMatches++; summary.listingsHeld += count(result.activeListingsHeld);
          event('board_verified_no_matches', { boardId: board.id, provider: board.provider, sourceTotal: count(result.sourceTotal), activeListingsHeld: count(result.activeListingsHeld) });
          continue;
        }
        const result = await call(client, 'refresh', { runId, boardId: board.id, startedAt, snapshot });
        for (const key of ['refreshed', 'published', 'withheld', 'closed']) summary[key] += count(result[key]);
        const descriptions = snapshot.rows.filter(row => row.description).length;
        if (fullDescriptions) { summary.descriptionBoards++; summary.descriptionsStored += descriptions; }
        event('board_complete', { boardId: board.id, provider: board.provider, refreshed: count(result.refreshed), published: count(result.published), closed: count(result.closed),
          content: fullDescriptions ? 'full_descriptions' : 'metadata_only', descriptions });
      } catch (error) {
        if (await pausedNow(call, client)) {
          await call(client, 'release_board', { runId, boardId: board.id });
          stoppedForPause = true; event('run_stopped', { reason: 'imports_paused' }); break;
        }
        const errorCode = failureCode(error); fail(errorCode);
        // 0005's board-error allowlist predates source_count_collapsed. Use its
        // existing validation category; the run summary/log retain the exact hold reason.
        const storedCode = errorCode === 'source_count_collapsed' ? 'validation_failed' : errorCode;
        await call(client, 'fail_board', { runId, boardId: board.id, errorCode: storedCode });
        event(errorCode === 'source_count_collapsed' ? 'board_source_collapsed' : 'board_failed_or_outcome_unknown',
          { boardId: board.id, provider: board.provider, errorCode,
            ...(error instanceof PipelineDatabaseError && error.databaseCode ? { databaseCode: error.databaseCode } : {}) });
      }
    }
  } finally {
    await call(client, 'finish', { runId, summary: { ...summary, failuresByCode, stoppedForPause } });
  }
  event('run_complete', { ...summary, failuresByCode, stoppedForPause });
  return { runId, ...summary, failuresByCode, stoppedForPause };
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000000) throw new ImporterError('Invalid pipeline result counts.');
  return value;
}

function countsOnly(data, keys) {
  return Object.fromEntries(keys.filter(key => data?.[key] !== undefined && data[key] !== null).map(key => [key, count(data[key])]));
}

const stamp = value => {
  if (value == null) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new ImporterError('Invalid status timestamp.');
  return new Date(value).toISOString();
};

export const FAILURE_CODES = ['unexpected_failure', 'database_outcome_unknown', 'source_rate_limited', 'empty_snapshot',
  'incomplete_snapshot', 'authorization_or_robots_blocked', 'source_unavailable', 'validation_failed', 'source_count_collapsed'];
const STATUS_COUNTS = ['companies', 'sources', 'boards', 'verifiedBoards', 'reviewQueue', 'staleBoards', 'failedBoards',
  'failedSources', 'activePublishedInternships', 'authorizedBoards', 'publishingBoards', 'pendingPermissionReviews',
  'blockedBoards', 'boardsWithMatches', 'boardsVerifiedNoMatches', 'boardsHoldingListingsWithoutMatches', 'boardsWithClosureEvidence',
  'pipelineManagedActiveInternships', 'newInternships24h', 'newInternships7d', 'policiesExpiringSoon'];

/** Whitelists status fields so unexpected database values can never reach logs or reports. */
export function statusReport(data) {
  const result = countsOnly(data, STATUS_COUNTS);
  for (const key of ['importsPaused', 'publishingPaused', 'controlRowPresent', 'migration0006']) if (typeof data?.[key] === 'boolean') result[key] = data[key];
  for (const key of ['lastSuccessfulRunAt', 'lastBoardVerifiedAt']) if (key in (data || {})) result[key] = stamp(data[key]);
  if (data?.failuresByReason && typeof data.failuresByReason === 'object') {
    result.failuresByReason = countsOnly(data.failuresByReason, FAILURE_CODES);
  }
  result.latestRun = data?.latestRun ? { startedAt: stamp(data.latestRun.startedAt), finishedAt: stamp(data.latestRun.finishedAt),
    summary: countsOnly(data.latestRun.summary, SUMMARY_KEYS) } : null;
  return result;
}

export function failureCode(error) {
  if (error instanceof PipelineDatabaseError) return error.failureCode;
  if (!(error instanceof ImporterError)) return 'unexpected_failure';
  if (/database operation|Outcome is unknown|Database refresh/i.test(error.message)) return 'database_outcome_unknown';
  if (/429|Retry-After|rate limit/i.test(error.message)) return 'source_rate_limited';
  if (/Empty source|zero internship|empty snapshot/i.test(error.message)) return 'empty_snapshot';
  if (/incomplete|partial|pagination|changed during/i.test(error.message)) return 'incomplete_snapshot';
  if (/authorization|unauthorized|disabled|permission|Robots/i.test(error.message)) return 'authorization_or_robots_blocked';
  if (/HTTP|timed out|time budget|request failed/i.test(error.message)) return 'source_unavailable';
  return 'validation_failed';
}

/**
 * A run with a few unavailable boards is normal and is recorded in the
 * database. Only problems that need a person exit non-zero: an unknown
 * database outcome, or more than half of the attempted work failing.
 */
export function needsAttention(result) {
  if (!result || typeof result.failures !== 'number') return false;
  const attempted = (result.sources || 0) + (result.boards || 0) + result.failures;
  return (result.failuresByCode?.database_outcome_unknown || 0) > 0 || (result.failures > 0 && result.failures * 2 > attempted);
}

/** Reuse bounded runs to catch up overdue work; never parallelize or retry a batch. */
export async function runPipelineBatches({ batchCount = 1, boardLimit = 50, sourceLimit = 5, budgetMs = 1200000,
  run = runPipeline, checkpoint = async () => {}, now = Date.now, ...args } = {}) {
  if (!Number.isInteger(batchCount) || batchCount < 1 || batchCount > 10 ||
      !Number.isInteger(boardLimit) || boardLimit < 1 || boardLimit > 100 ||
      !Number.isInteger(sourceLimit) || sourceLimit < 1 || sourceLimit > 20 ||
      !Number.isFinite(budgetMs) || budgetMs < 60000 || budgetMs > 1200000)
    throw new ImporterError('Invalid bounded pipeline batch limits.');
  const started = now(), until = started + budgetMs;
  const total = { runId: null, runIds: [], ...Object.fromEntries(SUMMARY_KEYS.map(k => [k, 0])), failuresByCode: {},
    batches: 0, batchLimit: batchCount, boardsPerBatch: boardLimit, budgetMinutes: budgetMs / 60000,
    stoppedForPause: false, stoppedForAttention: false, timeBudgetReached: false, queueDrained: false };
  for (let index = 0; index < batchCount && now() < until; index++) {
    const remaining = until - now();
    if (remaining <= 0) break;
    const result = await run({ ...args, now, boardLimit, sourceLimit: index === 0 ? sourceLimit : 0, budgetMs: remaining });
    total.batches++;
    if (result.runId) { total.runId = result.runId; total.runIds.push(result.runId); }
    for (const k of SUMMARY_KEYS) total[k] += count(result[k] ?? 0);
    for (const [code, n] of Object.entries(result.failuresByCode ?? {})) {
      if (!FAILURE_CODES.includes(code)) throw new ImporterError('Unexpected pipeline failure category.');
      total.failuresByCode[code] = (total.failuresByCode[code] || 0) + count(n);
    }
    total.stoppedForPause = Boolean(result.paused || result.stoppedForPause);
    if (result.paused && total.runIds.length === 0) total.paused = true;
    total.stoppedForAttention = needsAttention(result);
    total.queueDrained = !total.stoppedForPause && !total.stoppedForAttention && now() < until &&
      (result.boards || 0) + (result.failures || 0) === 0;
    total.timeBudgetReached = now() >= until;
    total.elapsedSeconds = Math.max(0, (now() - started) / 1000);
    // Persist each completed batch, so a later interruption cannot erase its progress.
    await checkpoint(structuredClone(total));
    if (total.stoppedForPause || total.stoppedForAttention || total.queueDrained || total.timeBudgetReached) break;
  }
  total.timeBudgetReached = now() >= until;
  total.elapsedSeconds = Math.max(0, (now() - started) / 1000);
  return total;
}

const COMMANDS = ['validate-config', 'preview', 'configure', 'bootstrap', 'discover', 'run', 'status', 'control', 'pause', 'resume', 'close-held'];
const WRITES = ['configure', 'bootstrap', 'discover', 'run', 'pause', 'resume', 'close-held'];
const HELP = `Usage: npm run internships:pipeline -- COMMAND [options]
Read-only:  validate-config | preview [--feed FILE] | status | control
Writes (each needs --write):
  configure                         install source/board policies from --config
  bootstrap                         register existing employers disabled (never touches listings)
  discover                          register discovered boards only; never imports listings
  run                               claim due authorized boards and import (respects the pause switch)
  pause  [--imports] [--publishing] --reason TEXT       (default: pause both)
  resume (--imports | --publishing) --reason TEXT       (choose explicitly; publishing is off until you resume it)
  close-held --board provider:boardId --expected N --reason TEXT
Options: --batch-count 1..10 --budget-minutes 1..20 (run only; default 1 batch, shared 20-minute budget)
  --config FILE  --descriptions FILE (default ${DESCRIPTION_PERMISSIONS_FILE})  --source-limit 1..20  --board-limit 1..100  --report reports/FILE.json
No migrations, deployments, permission grants or schedules are performed or inferred.`;

export async function main({ args = process.argv.slice(2), env = process.env, createClient = createBackendClient,
  loadConfig = async file => JSON.parse(await readFile(resolve(file), 'utf8')), discoverSource = discover,
  run = runPipeline, log = console.log, logError = console.error, save = writeFile, loadDescriptions = loadDescriptionPermissions } = {}) {
  try {
    let command = 'preview';
    const options = { config: 'config/internship-pipeline.json', descriptions: DESCRIPTION_PERMISSIONS_FILE, write: false, sourceLimit: 5, boardLimit: 50, batchCount: 1, budgetMinutes: 20, imports: false, publishing: false };
    if (args[0] && !args[0].startsWith('--')) command = args[0];
    for (let i = command === args[0] ? 1 : 0; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--help') { log(HELP); return 0; }
      if (flag === '--write') options.write = true;
      else if (flag === '--imports') options.imports = true;
      else if (flag === '--publishing') options.publishing = true;
      else if (['--config', '--descriptions', '--feed', '--report', '--source-limit', '--board-limit', '--batch-count', '--budget-minutes', '--reason', '--board', '--expected'].includes(flag) && args[i + 1] && !args[i + 1].startsWith('--')) options[flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = args[++i];
      else throw new ImporterError('Unknown/incomplete pipeline argument. Use --help.');
    }
    if (!COMMANDS.includes(command)) throw new ImporterError('Unknown pipeline command.');
    for (const [key, max] of [['sourceLimit', 20], ['boardLimit', 100], ['batchCount', 10], ['budgetMinutes', 20]]) {
      options[key] = Number(options[key]);
      if (!Number.isInteger(options[key]) || options[key] < 1 || options[key] > max) throw new ImporterError('Invalid pipeline batch size.');
    }
    if (command !== 'run' && (args.includes('--batch-count') || args.includes('--budget-minutes'))) throw new ImporterError('Batch/time options are supported only by run.');
    if (WRITES.includes(command) && !options.write) throw new ImporterError(`${command} changes the database and requires explicit --write. Use preview/status first.`);
    if (!WRITES.includes(command) && options.write) throw new ImporterError('--write is only valid for commands that change the database.');
    if (options.feed && command !== 'preview') throw new ImporterError('--feed is only supported for read-only preview; it cannot write or grant source permissions.');
    if (['pause', 'resume', 'close-held'].includes(command) && !(typeof options.reason === 'string' && options.reason.trim() && options.reason.length <= 500)) {
      throw new ImporterError(`${command} needs --reason "why" (recorded in the database).`);
    }
    if (command === 'resume' && !options.imports && !options.publishing) throw new ImporterError('resume needs --imports and/or --publishing; nothing is resumed implicitly.');
    let closure;
    if (command === 'close-held') {
      const [provider, boardId] = String(options.board || '').split(':');
      if (!PROVIDERS.includes(provider) || !/^[A-Za-z0-9_-]{1,120}$/.test(boardId || '') || !/^\d{1,5}$/.test(options.expected || '') || Number(options.expected) < 1) {
        throw new ImporterError('close-held needs --board provider:boardId and --expected N (the exact number of held listings, from status/Table Editor).');
      }
      closure = { provider, boardId, expectedClosures: Number(options.expected), reason: options.reason.trim() };
    }
    const reportFile = options.report ? resolve(options.report) : null;
    if (reportFile && (!reportFile.startsWith(resolve('reports') + sep) || !reportFile.endsWith('.json'))) throw new ImporterError('Reports must be JSON files inside the Git-ignored reports directory.');
    const checkpoint = async result => { if (reportFile) { await mkdir(dirname(reportFile), { recursive: true, mode: 0o700 }); await save(reportFile, JSON.stringify(result, null, 2) + '\n', { mode: 0o600 }); } };
    const operator = env.GITHUB_ACTOR ? `github:${String(env.GITHUB_ACTOR).slice(0, 100)}` : 'local operator';
    let result;
    if (options.feed) {
      const feed = await loadConfig(options.feed);
      if (feed?.version !== 1 || !Array.isArray(feed.companies) || feed.next !== null || feed.companies.length > 5000) throw new ImporterError('Local preview needs a complete version-1 feed with companies and next:null.');
      const seen = new Map(); let unresolved = 0;
      for (const record of feed.companies) {
        const found = candidate(record); if (!found) { unresolved++; continue; }
        const key = `${found.provider}:${found.boardId.toLowerCase()}`; const old = seen.get(key);
        if (old && (old.company.toLowerCase() !== found.company.toLowerCase() || old.region !== found.region)) throw new ImporterError('Conflicting company/region in local feed.');
        seen.set(key, found);
      }
      result = { dryRun: true, records: feed.companies.length, candidates: seen.size, unresolved, permissionsGranted: false };
    } else if (['validate-config', 'preview', 'configure'].includes(command)) {
      const config = validateConfig(await loadConfig(options.config));
      if (command === 'validate-config') result = { valid: true, sources: config.sources.length, boardOverrides: config.boards.length,
        allowlistedBoards: config.sources.reduce((n, s) => n + (s.boardAllowlist?.length || 0), 0),
        ...descriptionPermissionSummary(await loadDescriptions(options.descriptions)) };
      else if (command === 'preview') {
        result = { dryRun: true, sources: 0, candidates: 0, unresolved: 0 };
        for (const source of config.sources.filter(s => s.enabled && policyAllows(s.policy, 'discover')).slice(0, options.sourceLimit)) {
          const found = await discoverSource(source);
          result.sources++; result.candidates += found.candidates.length; result.unresolved += found.unresolved;
        }
      } else {
        const client = await createClient(env);
        await requireOperations(rpc, client);
        result = { configured: count((await rpc(client, 'configure', { config })).configured) };
      }
    } else {
      const client = await createClient(env);
      if (command === 'status') result = statusReport(await statusRpc(client));
      else {
        await requireOperations(rpc, client);
        if (command === 'control') result = statusReport(await rpc(client, 'control_status'));
        else if (command === 'pause' || command === 'resume') {
          const paused = command === 'pause'; const both = paused && !options.imports && !options.publishing;
          const change = { reason: options.reason.trim(), updatedBy: operator };
          if (both || options.imports) change.importsPaused = paused;
          if (both || options.publishing) change.publishingPaused = paused;
          // The database refuses to enable automatic publishing without this exact phrase.
          if (!paused && options.publishing) change.confirm = 'enable-automatic-publishing';
          result = statusReport(await rpc(client, 'set_control', change));
        } else if (command === 'close-held') result = { closed: count((await rpc(client, 'close_held', closure)).closed) };
        else if (command === 'bootstrap') result = { registered: count((await rpc(client, 'bootstrap')).registered) };
        else {
          // An unreadable or invalid permission file stops the run; a missing one means metadata only.
          const descriptionGrants = command === 'run' ? await loadDescriptions(options.descriptions) : [];
          result = command === 'discover' ? await run({ client, sourceLimit: options.sourceLimit, boardLimit: 0, discoverSource, log, descriptionGrants })
            : await runPipelineBatches({ client, run, sourceLimit: options.sourceLimit, boardLimit: options.boardLimit, batchCount: options.batchCount, budgetMs: options.budgetMinutes * 60000, discoverSource, log, descriptionGrants, checkpoint });
        }
      }
    }
    await checkpoint(result);
    log(JSON.stringify(result));
    return (result.stoppedForAttention || needsAttention(result)) ? 1 : 0;
  } catch (error) {
    logError(safeErrorMessage(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
