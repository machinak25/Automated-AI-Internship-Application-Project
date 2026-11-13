// Incremental, read-only verification of the full LastRound AI ATS directory.
//
// Each run checks a small, time-boxed batch of directory boards against the
// providers' documented public job-board APIs, records the outcome in a local
// checkpoint, and regenerates disabled/pending pipeline configuration from
// everything verified so far. Re-running continues where the last run stopped.
//
// No credentials, environment files, Supabase client or database writes exist
// in this module. Directory metadata is CC BY 4.0; that licence does NOT grant
// permission to store or republish any employer's job listings.
import { readFile, writeFile, mkdir, rename, open, stat, unlink } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { ImporterError, PROVIDERS, opportunityType, requiredText, safeErrorMessage } from './common.mjs';
import { DIRECTORY_ATTRIBUTION, directoryRows } from './directory.mjs';
import { apiGetter, pacedFetcher } from './source-http.mjs';
import { validateConfig } from './source-policy.mjs';

export const CSV_FILE = 'lastroundai-ats-company-directory-2026-08.csv';
export const SHARD_COUNT = 12;
export const MAX_ALLOWLIST = 1000;
const DAY = 86_400_000;
const TYPES = ['internship', 'co-op', 'student'];
/** Boards that already have reviewed Applyra data and must not be re-registered from the directory. */
export const EXISTING_BOARDS = new Set(['greenhouse:stripe']);

export const keyOf = (provider, boardId) => `${provider}:${boardId}`;
/** Comparison form of a company name: ignores case, spacing and punctuation only. */
export const nameKey = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const stableRank = key => createHash('sha256').update(key).digest('hex');
export const shardOf = key => Number.parseInt(stableRank(key).slice(0, 8), 16) % SHARD_COUNT;

export const pendingPolicy = () => ({
  status: 'pending', scope: 'discovery_only', discover: false, apiAccess: false, store: false, publish: false,
  evidence: 'Directory metadata is CC BY 4.0. Employer listing storage/republication must be reviewed separately.',
  reviewedBy: '', expiresAt: null,
});

/** Outcome of one provider error, without leaking raw messages. */
export function classifyFailure(error) {
  const message = error instanceof ImporterError ? error.message : '';
  if (/HTTP 404/.test(message)) return 'not_found';
  if (/HTTP 429|Retry-After|rate/i.test(message)) return 'rate_limited';
  if (/HTTP 5\d\d|timed out|request failed|time budget|retry limit/i.test(message)) return 'unavailable';
  return 'invalid_response';
}

const countTypes = titles => {
  const types = Object.fromEntries(TYPES.map(type => [type, 0]));
  for (const [title, commitment] of titles) {
    const type = opportunityType(title, commitment);
    if (type) types[type]++;
  }
  return types;
};

/**
 * One lightweight check per board: is the documented public board live, how
 * many jobs are published, and how many titles carry an explicit internship,
 * co-op or student signal (the same title rule the importer applies first).
 * Job descriptions are not requested or stored.
 */
export async function probeBoard(board, { get, needOfficialName = false }) {
  const id = encodeURIComponent(board.boardId);
  if (board.provider === 'greenhouse') {
    const data = await get(`https://boards-api.greenhouse.io/v1/boards/${id}/jobs`);
    if (!Array.isArray(data?.jobs) || data.meta?.total !== data.jobs.length) throw new ImporterError('Incomplete Greenhouse board list.');
    const types = countTypes(data.jobs.map(job => [requiredText(job.title, 'Greenhouse title'), '']));
    let officialName = null;
    if (needOfficialName && data.jobs.length) {
      const about = await get(`https://boards-api.greenhouse.io/v1/boards/${id}`);
      officialName = typeof about?.name === 'string' && about.name.trim() && about.name.length <= 300 ? about.name.trim() : null;
    }
    return { publishedJobs: data.jobs.length, types, officialName };
  }
  if (board.provider === 'lever') {
    const jobs = []; const ids = new Set();
    for (let page = 0; page < 100; page++) {
      const data = await get(`https://api.lever.co/v0/postings/${id}?mode=json&skip=${page * 100}&limit=100`);
      if (!Array.isArray(data) || data.length > 100) throw new ImporterError('Invalid Lever pagination response.');
      for (const job of data) {
        const jobId = requiredText(job?.id, 'Lever ID');
        if (ids.has(jobId)) throw new ImporterError('Lever pagination repeated a posting.');
        ids.add(jobId); jobs.push([requiredText(job.text, 'Lever title'), job.categories?.commitment || '']);
      }
      if (data.length < 100) return { publishedJobs: jobs.length, types: countTypes(jobs), officialName: null };
    }
    throw new ImporterError('Lever pagination safety limit reached.');
  }
  if (board.provider === 'ashby') {
    const data = await get(`https://api.ashbyhq.com/posting-api/job-board/${id}`);
    if (!Array.isArray(data?.jobs) || data.more || data.hasMore || data.nextCursor) throw new ImporterError('Invalid or incomplete Ashby board.');
    if (data.jobs.some(job => typeof job?.isListed !== 'boolean')) throw new ImporterError('Ashby listing visibility is missing.');
    const listed = data.jobs.filter(job => job.isListed);
    return { publishedJobs: listed.length, types: countTypes(listed.map(job => [requiredText(job.title, 'Ashby title'), job.employmentType || ''])), officialName: null };
  }
  throw new ImporterError('Unsupported directory provider.');
}

/** Applies one check result to a board record and schedules its next check. */
export function recordResult(record, outcome, { now, recheckDays = 14 }) {
  const checkedAt = new Date(now).toISOString();
  const history = [...(record.history || []), ...(record.checkedAt ? [{ status: record.status, checkedAt: record.checkedAt }] : [])].slice(-3);
  const next = { ...record, checkedAt, history, reason: null };
  if (outcome.error) {
    const kind = outcome.error;
    next.failures = (record.failures || 0) + 1;
    next.reason = kind;
    next.publishedJobs = null; next.opportunityMatches = null; next.types = null;
    if (kind === 'not_found') {
      next.consecutiveNotFound = (record.consecutiveNotFound || 0) + 1;
      next.status = next.consecutiveNotFound >= 3 ? 'gone' : 'not_found';
      next.nextCheckAt = next.status === 'gone' ? null : new Date(now + 30 * DAY).toISOString();
    } else {
      next.status = kind === 'rate_limited' ? 'rate_limited' : 'failed';
      const days = kind === 'rate_limited' ? 1 : Math.min(2 ** (next.failures - 1), 14);
      next.nextCheckAt = new Date(now + days * DAY).toISOString();
    }
    return next;
  }
  next.failures = 0; next.consecutiveNotFound = 0;
  next.publishedJobs = outcome.publishedJobs;
  next.types = outcome.types;
  next.opportunityMatches = TYPES.reduce((sum, type) => sum + outcome.types[type], 0);
  next.status = outcome.publishedJobs > 0 ? 'verified' : 'empty_unconfirmed';
  next.nextCheckAt = new Date(now + (next.status === 'verified' ? recheckDays : 7) * DAY).toISOString();
  if (outcome.officialName) {
    next.officialName = outcome.officialName;
    next.nameCheck = nameKey(outcome.officialName) === nameKey(record.company) ? 'official_match' : 'official_mismatch';
  } else if (!next.officialName) {
    next.nameCheck = /\p{Lu}/u.test(record.company) ? 'directory_name' : 'lowercase_unverified';
  }
  return next;
}

/** The name shown to students: the provider's own name when it only differs in case/spacing. */
export function displayNameOf(record) {
  return record.nameCheck === 'official_match' && record.officialName ? record.officialName : record.company;
}

/** Brings the checkpoint in line with a (possibly newer) directory snapshot. */
export function mergeDirectory(state, rows, directory) {
  const boards = { ...(state?.boards || {}) };
  const present = new Set();
  let added = 0;
  for (const row of rows) {
    const key = keyOf(row.provider, row.boardId);
    present.add(key);
    const old = boards[key];
    const base = { provider: row.provider, boardId: row.boardId, company: row.company, lastCrawled: row.lastCrawled, inDirectory: true };
    if (!old) {
      added++;
      boards[key] = { ...base, status: !row.compatibleWithCurrentImporter ? 'unsupported_identifier' : EXISTING_BOARDS.has(key) ? 'existing_applyra_board' : 'pending',
        checkedAt: null, nextCheckAt: null, failures: 0 };
    } else {
      const revived = old.status === 'gone' && row.lastCrawled > (old.lastCrawled || '');
      boards[key] = { ...old, ...base, ...(revived ? { status: 'pending', consecutiveNotFound: 0, nextCheckAt: null } : {}) };
    }
  }
  let removed = 0;
  for (const [key, record] of Object.entries(boards)) {
    if (!present.has(key) && record.inDirectory) { boards[key] = { ...record, inDirectory: false }; removed++; }
  }
  return { version: 1, attribution: DIRECTORY_ATTRIBUTION, directory, runs: state?.runs || [], boards, lastMerge: { added, removed } };
}

/** Copies results from the original 50-company pilot so those boards are not requested again. */
export function seedFromPilot(state, pilot) {
  if (pilot?.realData !== true || !Array.isArray(pilot.boards)) throw new ImporterError('Pilot seed must be the real pilot report.');
  let seeded = 0;
  for (const result of pilot.boards) {
    const key = keyOf(result.provider, result.boardId);
    const record = state.boards[key];
    if (!record || record.checkedAt || !result.checkedAt) continue;
    const now = Date.parse(result.checkedAt);
    const outcome = result.status === 'failed'
      ? { error: /HTTP 404/.test(result.reason || '') ? 'not_found' : 'invalid_response' }
      : { publishedJobs: result.publishedListings, types: result.types };
    state.boards[key] = { ...recordResult(record, outcome, { now }), mode: 'pilot_full' };
    seeded++;
  }
  return seeded;
}

const STATUS_ORDER = { pending: 0, rate_limited: 1, failed: 2, empty_unconfirmed: 3, not_found: 4, verified: 5, gone: 6 };
const NEVER_REQUESTED = new Set(['unsupported_identifier', 'existing_applyra_board']);

/** Due boards in check order: never-checked first (in a stable shuffled order), then the oldest due. */
export function dueBoards(state, { now, provider, priority = [] }) {
  const first = new Set(priority);
  return Object.entries(state.boards)
    .filter(([key, b]) => b.inDirectory && (!provider || b.provider === provider) &&
      !NEVER_REQUESTED.has(b.status) &&
      (first.has(key) || b.status === 'pending' || (b.status !== 'gone' && b.nextCheckAt && Date.parse(b.nextCheckAt) <= now)))
    .sort(([ka, a], [kb, b]) => (first.has(kb) - first.has(ka)) || (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) ||
      (Date.parse(a.nextCheckAt || 0) - Date.parse(b.nextCheckAt || 0)) || stableRank(ka).localeCompare(stableRank(kb)))
    .map(([key]) => key);
}

/** Boards that may be registered (disabled) in the pipeline, plus everything that needs a human. */
export function eligibleBoards(state, resolutions = { version: 1, resolutions: [] }) {
  const verified = Object.entries(state.boards).filter(([, b]) => b.inDirectory && b.status === 'verified');
  const keep = new Set(); const drop = new Set();
  for (const r of resolutions.resolutions || []) {
    for (const k of r.keep || []) keep.add(k);
    for (const k of r.exclude || []) drop.add(k);
  }
  const groups = new Map();
  for (const [key, b] of verified) {
    if (drop.has(key)) continue;
    const name = nameKey(displayNameOf(b));
    (groups.get(name) || groups.set(name, []).get(name)).push(key);
  }
  const eligible = []; const duplicateGroups = [];
  for (const keys of groups.values()) {
    const resolved = keys.filter(k => keep.has(k));
    if (keys.length === 1) eligible.push(keys[0]);
    else if (resolved.length) eligible.push(...resolved);
    else duplicateGroups.push(keys.map(k => ({ key: k, company: state.boards[k].company, publishedJobs: state.boards[k].publishedJobs })));
  }
  return { eligible: eligible.sort(), duplicateGroups };
}

/** Disabled, discovery-only pipeline sources (stable shards) and pending board policies. */
export function preparePipelineConfig(state, eligible) {
  const csv = state.directory.files.find(file => file.file.endsWith('.csv'));
  const shards = Array.from({ length: SHARD_COUNT }, () => []);
  for (const key of eligible) {
    const b = state.boards[key];
    const entry = { provider: b.provider, boardId: b.boardId };
    if (displayNameOf(b) !== b.company) entry.displayName = displayNameOf(b);
    shards[shardOf(key)].push(entry);
  }
  const sources = shards.map((allowlist, i) => ({ allowlist, id: `lastround-directory-${String(i + 1).padStart(2, '0')}` }))
    .filter(shard => shard.allowlist.length)
    .map(({ id, allowlist }) => {
      if (allowlist.length > MAX_ALLOWLIST) throw new ImporterError('Directory shard exceeds the reviewed allowlist limit.');
      return { id, kind: 'csv_feed', adapter: 'lastround-ats-directory', url: csv.url, enabled: false, autoOnboard: false,
        intervalHours: 168, boardIntervalHours: 24, policy: pendingPolicy(), attribution: DIRECTORY_ATTRIBUTION, boardAllowlist: allowlist };
    });
  const sourceConfig = { version: 1, sources, boards: [] };
  const boardPolicies = { version: 1, sources: [], boards: eligible.map(key => {
    const b = state.boards[key];
    return { provider: b.provider, boardId: b.boardId, enabled: false, blocked: false, policy: pendingPolicy() };
  }) };
  validateConfig(sourceConfig); validateConfig(boardPolicies);
  return { sourceConfig, boardPolicies };
}

/**
 * Records the OWNER's review of the directory licence on every shard. It can
 * only approve discovering directory metadata: store/publish stay false and the
 * this function grants nothing else. Separate metadata-only batch listing rights
 * are reviewed through internship-metadata-permissions.json, never inferred here.
 */
export function approveDirectoryDiscovery(sourceConfig, { reviewedBy, expires, now = Date.now() }) {
  const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expires || '') ? new Date(`${expires}T00:00:00Z`) : null;
  if (typeof reviewedBy !== 'string' || !reviewedBy.trim() || reviewedBy.length > 120) throw new ImporterError('Discovery approval needs the reviewer\'s name.');
  if (!expiresAt || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now || expiresAt.getTime() > now + 366 * DAY) {
    throw new ImporterError('Discovery approval needs a future expiry date (YYYY-MM-DD) within one year.');
  }
  const approved = { version: 1, boards: [], sources: sourceConfig.sources.map(source => ({ ...source, enabled: true, policy: {
    status: 'approved', scope: 'discovery_only', discover: true, apiAccess: false, store: false, publish: false,
    evidence: 'LastRound AI ATS company directory, CC BY 4.0 (company/board metadata only), attribution retained. Reviewed by the owner. Does not cover employer job listings.',
    reviewedBy: reviewedBy.trim(), expiresAt: expiresAt.toISOString() } })) };
  validateConfig(approved);
  return approved;
}

export function verificationSummary(state, { eligible, duplicateGroups }) {
  const boards = Object.values(state.boards).filter(b => b.inDirectory);
  const byStatus = {}; const byProvider = {};
  for (const b of boards) {
    byStatus[b.status] = (byStatus[b.status] || 0) + 1;
    const p = byProvider[b.provider] ||= { directoryRows: 0, checked: 0, verified: 0, withMatches: 0, matches: 0 };
    p.directoryRows++;
    if (b.checkedAt) p.checked++;
    if (b.status === 'verified') { p.verified++; p.matches += b.opportunityMatches; if (b.opportunityMatches) p.withMatches++; }
  }
  const verified = boards.filter(b => b.status === 'verified');
  const sum = type => verified.reduce((n, b) => n + (b.types?.[type] || 0), 0);
  return {
    directoryRows: boards.length, checked: boards.filter(b => b.checkedAt).length,
    remaining: boards.filter(b => b.status === 'pending').length,
    verifiedBoards: verified.length, verifiedCompanies: new Set(verified.map(b => nameKey(displayNameOf(b)))).size,
    boardsWithOpportunities: verified.filter(b => b.opportunityMatches > 0).length,
    opportunityTitleMatches: { internship: sum('internship'), 'co-op': sum('co-op'), student: sum('student') },
    publishedJobsOnVerifiedBoards: verified.reduce((n, b) => n + b.publishedJobs, 0),
    eligibleForRegistration: eligible.length, duplicateNameGroupsNeedingReview: duplicateGroups.length,
    nameCorrections: verified.filter(b => displayNameOf(b) !== b.company).length,
    nameMismatchesNeedingReview: verified.filter(b => b.nameCheck === 'official_mismatch').length,
    lowercaseNamesUnverified: verified.filter(b => b.nameCheck === 'lowercase_unverified').length,
    byStatus, byProvider, removedFromDirectory: Object.values(state.boards).filter(b => !b.inDirectory).length,
    databaseWrites: 0, permissionsGranted: 0,
  };
}

const cell = value => String(value ?? '—').replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
export function verificationMarkdown(state, summary, { duplicateGroups }) {
  const boards = Object.entries(state.boards).filter(([, b]) => b.inDirectory);
  const lines = ['# LastRound AI directory: live verification progress', '',
    `Directory commit: ${state.directory.commit} · Updated: ${state.updatedAt}`, '',
    `Directory credit: [LastRound AI](${DIRECTORY_ATTRIBUTION.study}), [CC BY 4.0](${DIRECTORY_ATTRIBUTION.licenseUrl}). Changes: live API verification status added. No endorsement implied.`, '',
    'Read-only public API checks. Opportunity counts are title matches using the importer\'s rule; the importer re-checks each role before storing it. Failed boards have unknown counts, not zero vacancies. Nothing here grants permission to store or republish listings.', '',
    '## Totals', '', ...Object.entries(summary).filter(([, v]) => typeof v === 'number').map(([k, v]) => `- ${k}: ${v}`),
    `- opportunity title matches: ${Object.entries(summary.opportunityTitleMatches).map(([k, v]) => `${k} ${v}`).join(', ')}`, '',
    '| Provider | Directory rows | Checked | Verified | With opportunities | Title matches |', '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(summary.byProvider).map(([p, c]) => `| ${p} | ${c.directoryRows} | ${c.checked} | ${c.verified} | ${c.withMatches} | ${c.matches} |`), '',
    '| Status | Boards |', '|---|---:|', ...Object.entries(summary.byStatus).map(([s, n]) => `| ${s} | ${n} |`), '',
    '## Recent runs', '', '| Started | Finished | Mode | Checked | Stopped because |', '|---|---|---|---:|---|',
    ...state.runs.slice(-10).map(r => `| ${r.startedAt} | ${r.finishedAt || '—'} | ${r.mode} | ${r.checked} | ${r.stoppedReason} |`), '',
    '## Same company name on several live boards (excluded until reviewed)', '',
    duplicateGroups.length ? 'Add a decision to `config/internship-directory-resolutions.json` for each group: keep the board(s) that belong to that employer.' : 'None.', '',
    ...duplicateGroups.map(group => `- ${group.map(b => `${cell(b.company)} \`${b.key}\` (${b.publishedJobs} jobs)`).join(' · ')}`), '',
    '## Names that need review', '', '| Board | Directory name | Provider-reported name | Check |', '|---|---|---|---|',
    ...boards.filter(([, b]) => b.status === 'verified' && ['official_mismatch', 'lowercase_unverified'].includes(b.nameCheck))
      .map(([k, b]) => `| \`${k}\` | ${cell(b.company)} | ${cell(b.officialName)} | ${b.nameCheck} |`), '',
    '## Failed or unavailable boards', '', '| Board | Company | Status | Reason | Next check |', '|---|---|---|---|---|',
    ...boards.filter(([, b]) => ['failed', 'rate_limited', 'not_found', 'gone', 'empty_unconfirmed'].includes(b.status))
      .map(([k, b]) => `| \`${k}\` | ${cell(b.company)} | ${b.status} | ${b.reason || 'no published jobs (unconfirmed)'} | ${b.nextCheckAt || 'not scheduled'} |`), '',
    '## Verified boards', '', '| Board | Company shown | Published jobs | Internships | Co-ops | Student | Checked |', '|---|---|---:|---:|---:|---:|---|',
    ...boards.filter(([, b]) => b.status === 'verified').sort(([, a], [, b]) => b.opportunityMatches - a.opportunityMatches)
      .map(([k, b]) => `| \`${k}\` | ${cell(displayNameOf(b))} | ${b.publishedJobs} | ${b.types.internship} | ${b.types['co-op']} | ${b.types.student} | ${b.checkedAt} |`)];
  return lines.join('\n') + '\n';
}

async function atomicWrite(file, text) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file + '.tmp', text, { mode: 0o600 });
  await rename(file + '.tmp', file);
}

async function acquireLock(file, now) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  try {
    const handle = await open(file, 'wx', 0o600);
    await handle.writeFile(String(now)); await handle.close();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const info = await stat(file);
    if (now - info.mtimeMs < 3 * 3_600_000) throw new ImporterError('Another directory verification run is in progress (lock file present). Wait for it to finish.');
    await unlink(file); return acquireLock(file, now);
  }
  return () => unlink(file).catch(() => {});
}

/**
 * Checks up to `batch` due boards within `maxMinutes`, saving progress after
 * every board. Stops early when a provider repeatedly rate-limits or the
 * network appears to be down, leaving the remaining boards due.
 */
export async function runVerification({ sourceDir = 'reports/ats-directory-source', outDir = 'reports/directory-verification',
  resolutionsFile = 'config/internship-directory-resolutions.json', batch = 25, maxMinutes = 20, recheckDays = 14,
  provider, priority = [], seedPilot, exportConfig, approveDiscoveryBy, discoveryExpires, prepareOnly = false, fetcher = fetch, intervalMs = 1200, sleep,
  probe = probeBoard, now = Date.now, log = console.log, loadText = file => readFile(file, 'utf8') } = {}) {
  const stateFile = resolve(outDir, 'state.json');
  const release = await acquireLock(stateFile + '.lock', now());
  try {
    const [csv, license, provenanceText] = await Promise.all([loadText(resolve(sourceDir, CSV_FILE)), loadText(resolve(sourceDir, 'LICENSE')), loadText(resolve(sourceDir, 'provenance.json'))]);
    if (!/Creative Commons Attribution 4\.0/.test(license) || !license.includes(DIRECTORY_ATTRIBUTION.study)) throw new ImporterError('Directory license/attribution does not match the reviewed source.');
    const provenance = JSON.parse(provenanceText);
    if (!/^[0-9a-f]{40}$/.test(provenance.commit || '')) throw new ImporterError('Directory provenance must pin a source commit.');
    const directory = { ...provenance, csvSha256: createHash('sha256').update(csv).digest('hex') };
    let previous = null;
    try { previous = JSON.parse(await loadText(stateFile)); } catch (error) { if (error.code !== 'ENOENT') throw new ImporterError('Verification checkpoint is unreadable; restore it from backup before continuing.'); }
    const state = mergeDirectory(previous, directoryRows(csv), directory);
    if (seedPilot) log(JSON.stringify({ seededFromPilot: seedFromPilot(state, JSON.parse(await loadText(resolve(seedPilot)))) }));
    let resolutions = { version: 1, resolutions: [] };
    try { resolutions = JSON.parse(await loadText(resolve(resolutionsFile))); } catch (error) { if (error.code !== 'ENOENT') throw new ImporterError('Invalid resolutions file.'); }
    if (resolutions.version !== 1 || !Array.isArray(resolutions.resolutions)) throw new ImporterError('Resolutions file needs version 1 and a resolutions array.');

    const run = { startedAt: new Date(now()).toISOString(), finishedAt: null, mode: prepareOnly ? 'prepare_only' : 'probe', checked: 0, stoppedReason: 'batch_complete' };
    state.runs = [...state.runs, run].slice(-50);
    const save = async () => { state.updatedAt = new Date(now()).toISOString(); await atomicWrite(stateFile, JSON.stringify(state) + '\n'); };
    await save();

    if (!prepareOnly) {
      const until = now() + maxMinutes * 60_000;
      const transport = pacedFetcher(fetcher, { intervalMs, ...(sleep ? { sleep } : {}) });
      const queue = dueBoards(state, { now: now(), provider, priority });
      const blockedProviders = new Set(); const rateLimits = {}; let networkFailures = 0;
      for (const key of queue) {
        if (run.checked >= batch) break;
        if (now() >= until) { run.stoppedReason = 'time_budget'; break; }
        const record = state.boards[key];
        if (blockedProviders.has(record.provider)) continue;
        const get = apiGetter({ fetcher: transport, deadline: Math.min(until, now() + 180_000), ...(sleep ? { sleep } : {}) });
        let outcome;
        try {
          outcome = await probe(record, { get, needOfficialName: record.provider === 'greenhouse' && !/\p{Lu}/u.test(record.company) && !record.officialName });
        } catch (error) { outcome = { error: classifyFailure(error) }; }
        state.boards[key] = { ...recordResult(record, outcome, { now: now(), recheckDays }), mode: 'probe' };
        run.checked++;
        const b = state.boards[key];
        log(JSON.stringify({ n: run.checked, of: Math.min(batch, queue.length), board: key, status: b.status, publishedJobs: b.publishedJobs, matches: b.opportunityMatches, reason: b.reason }));
        if (outcome.error === 'rate_limited') {
          rateLimits[record.provider] = (rateLimits[record.provider] || 0) + 1;
          if (rateLimits[record.provider] >= 2) blockedProviders.add(record.provider);
        } else rateLimits[record.provider] = 0;
        networkFailures = outcome.error === 'unavailable' ? networkFailures + 1 : 0;
        await save();
        if (networkFailures >= 5) { run.stoppedReason = 'consecutive_unavailable_boards'; break; }
      }
      if (blockedProviders.size && run.stoppedReason === 'batch_complete') run.stoppedReason = `rate_limited:${[...blockedProviders].join(',')}`;
      if (run.checked < batch && run.stoppedReason === 'batch_complete') run.stoppedReason = 'no_more_due_boards';
    }

    const { eligible, duplicateGroups } = eligibleBoards(state, resolutions);
    const { sourceConfig, boardPolicies } = preparePipelineConfig(state, eligible);
    const summary = verificationSummary(state, { eligible, duplicateGroups });
    run.finishedAt = new Date(now()).toISOString();
    await save();
    await atomicWrite(resolve(outDir, 'summary.json'), JSON.stringify({ ...summary, duplicateGroups, lastRun: run }, null, 2) + '\n');
    await atomicWrite(resolve(outDir, 'summary.md'), verificationMarkdown(state, summary, { duplicateGroups }));
    await atomicWrite(resolve(outDir, 'pipeline-sources.json'), JSON.stringify(sourceConfig, null, 2) + '\n');
    await atomicWrite(resolve(outDir, 'board-policies.json'), JSON.stringify(boardPolicies, null, 2) + '\n');
    if (exportConfig) {
      const exported = approveDiscoveryBy ? approveDirectoryDiscovery(sourceConfig, { reviewedBy: approveDiscoveryBy, expires: discoveryExpires, now: now() }) : sourceConfig;
      await atomicWrite(resolve(exportConfig), JSON.stringify(exported, null, 2) + '\n');
    }
    log(JSON.stringify({ run, summary: { ...summary, byProvider: undefined, byStatus: undefined } }));
    return { state, summary, sourceConfig, boardPolicies, run };
  } finally {
    await release();
  }
}

const NUMBER_FLAGS = { '--batch': ['batch', 1, 500], '--max-minutes': ['maxMinutes', 1, 55], '--recheck-days': ['recheckDays', 1, 90] };
const TEXT_FLAGS = { '--provider': 'provider', '--priority': 'priority', '--seed-pilot': 'seedPilot', '--source-dir': 'sourceDir',
  '--out-dir': 'outDir', '--resolutions': 'resolutionsFile', '--export-config': 'exportConfig',
  '--approve-discovery-by': 'approveDiscoveryBy', '--discovery-expires': 'discoveryExpires' };

export function parseArgs(args, cwd = process.cwd()) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--help') return { help: true };
    if (flag === '--prepare-only') { options.prepareOnly = true; continue; }
    const value = args[i + 1];
    if (NUMBER_FLAGS[flag] && /^\d+$/.test(value || '')) {
      const [key, min, max] = NUMBER_FLAGS[flag]; const n = Number(value);
      if (n < min || n > max) throw new ImporterError(`${flag} must be between ${min} and ${max}.`);
      options[key] = n; i++;
    } else if (TEXT_FLAGS[flag] && value && !value.startsWith('--')) { options[TEXT_FLAGS[flag]] = value; i++; }
    else throw new ImporterError('Unknown or incomplete argument; there is no database or publish option. Use --help.');
  }
  if (options.provider && !PROVIDERS.includes(options.provider)) throw new ImporterError('Unknown provider.');
  if (options.priority) options.priority = options.priority.split(',').map(s => s.trim()).filter(Boolean);
  const reports = resolve(cwd, 'reports') + sep;
  if (options.outDir && !resolve(cwd, options.outDir).startsWith(reports)) throw new ImporterError('--out-dir must be inside the Git-ignored reports directory.');
  if (options.exportConfig && !/^config\/[a-z0-9.-]+\.json$/.test(options.exportConfig)) throw new ImporterError('--export-config must be a JSON file directly inside config/.');
  if ((options.approveDiscoveryBy || options.discoveryExpires) && !(options.exportConfig && options.approveDiscoveryBy && options.discoveryExpires)) {
    throw new ImporterError('--approve-discovery-by needs --discovery-expires and --export-config.');
  }
  return options;
}

export async function main(args = process.argv.slice(2)) {
  try {
    const options = parseArgs(args);
    if (options.help) {
      console.log(`Usage: npm run internships:directory:verify -- [--batch 1..500] [--max-minutes 1..55] [--provider greenhouse|lever|ashby]
  [--priority provider:id,...] [--seed-pilot reports/ats-directory-pilot.json] [--recheck-days N] [--prepare-only] [--export-config config/FILE.json]
  [--approve-discovery-by "Your Name" --discovery-expires YYYY-MM-DD]   (owner only: records your review of the directory licence;
                                                                          discovery of metadata only, never listing storage/publication)
Read-only. Checks a bounded batch of due directory boards with one public API request each (two for some Greenhouse names),
paced >=1.2s apart, saving progress after every board in reports/directory-verification/. Re-run to continue.
Writes disabled/pending pipeline config only. No credentials, database access, approvals or publication.`);
      return 0;
    }
    await runVerification(options);
    return 0;
  } catch (error) {
    console.error(error?.code === 'ENOENT' ? 'Directory source files are missing. See docs/ats-directory-pilot.md to download them with provenance.' : safeErrorMessage(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
