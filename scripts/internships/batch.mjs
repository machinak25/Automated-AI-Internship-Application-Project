// Local preparation only: no environment files, backend client or database access.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { ImporterError, PROVIDERS, safeErrorMessage } from './common.mjs';
import { directoryRows, DIRECTORY_ATTRIBUTION } from './directory.mjs';
import { displayNameOf, eligibleBoards, nameKey } from './directory-verify.mjs';
import { policyAllows, validateConfig, validatePolicy } from './source-policy.mjs';

/** provider:boardid (lowercase) for every board in an existing batch config's allowlists. */
export function batchBoardKeys(config) {
  return new Set((config?.sources || []).flatMap(s => (s.boardAllowlist || []).map(b => `${b.provider}:${String(b.boardId).toLowerCase()}`)));
}

export function prepareBatch({ state, csv, sourceManifest, permissions, resolutions = { version: 1, resolutions: [] },
  perProvider = 1000, maxAgeDays = 14, now = Date.now(), maxNew = null, current = new Set() }) {
  if (maxNew !== null && (!Number.isInteger(maxNew) || maxNew < 0 || maxNew > 3000)) throw new ImporterError('--max-new must be 0..3000.');
  const csvFile = sourceManifest?.files?.find(f => f.file.endsWith('.csv'));
  const digest = createHash('sha256').update(csv).digest('hex');
  if (state?.version !== 1 || sourceManifest?.version !== 1 || !csvFile ||
      state.directory?.commit !== sourceManifest.commit || digest !== csvFile.sha256 ||
      state.directory.csvSha256 !== digest || !Number.isInteger(perProvider) || perProvider < 1 || perProvider > 1000 ||
      !Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 30 ||
      permissions?.version !== 1 || resolutions.version !== 1 || !Array.isArray(resolutions.resolutions)) {
    throw new ImporterError('Batch needs the matching pinned directory/checkpoint, permissions and valid limits.');
  }
  const directoryPolicy = permissions.directory;
  validatePolicy(directoryPolicy);
  if (directoryPolicy.scope !== 'discovery_only' || ['apiAccess', 'store', 'publish'].some(k => directoryPolicy[k] !== false)) {
    throw new ImporterError('Directory review can cover discovery metadata only.');
  }
  const index = new Map(directoryRows(csv).map(b => [`${b.provider}:${b.boardId.toLowerCase()}`, b]));
  const { eligible, duplicateGroups } = eligibleBoards(state, resolutions);
  const report = { generatedAt: new Date(now).toISOString(), dryRun: true, verifiedInCheckpoint: Object.values(state.boards).filter(b => b.status === 'verified').length,
    selected: 0, byProvider: {}, held: [], duplicateGroups: duplicateGroups.map(g => g.map(b => b.key)), permissionsGranted: false };
  const selected = [];
  const seen = new Set();
  for (const key of eligible) {
    const b = state.boards[key]; const identity = `${b.provider}:${b.boardId.toLowerCase()}`;
    const row = index.get(identity);
    let reason;
    if (!row || nameKey(row.company) !== nameKey(b.company)) reason = 'directory_identity_conflict';
    else if (identity === 'greenhouse:stripe' || nameKey(b.company) === 'stripe') reason = 'preserve_existing_stripe';
    else if (!row.compatibleWithCurrentImporter) reason = 'unsupported_identifier';
    else if (['official_mismatch', 'lowercase_unverified'].includes(b.nameCheck)) reason = b.nameCheck;
    else if (!Number.isFinite(Date.parse(b.checkedAt)) || Date.parse(b.checkedAt) > now ||
      now - Date.parse(b.checkedAt) > maxAgeDays * 86400000) reason = 'verification_stale';
    else if (seen.has(identity)) reason = 'duplicate_board';
    if (reason) { report.held.push({ key, reason }); continue; }
    seen.add(identity); selected.push({ ...b, key, identity });
  }
  if (maxNew !== null) {
    // Boards already in the live batch always stay. New boards are added best-first:
    // most current internship/co-op/student matches, then the largest boards.
    const kept = selected.filter(b => current.has(b.identity));
    const slots = Object.fromEntries(PROVIDERS.map(provider => {
      const remaining = perProvider - kept.filter(b => b.provider === provider).length;
      if (remaining < 0) throw new ImporterError('Provider cap would drop existing boards; increase the cap or prepare a separate incremental cohort.');
      return [provider, remaining];
    }));
    const fresh = selected.filter(b => !current.has(b.identity))
      .sort((a, b) => (b.opportunityMatches || 0) - (a.opportunityMatches || 0) || (b.publishedJobs || 0) - (a.publishedJobs || 0) || a.key.localeCompare(b.key));
    // Apply provider capacity before the global new-board cap. Otherwise a full
    // provider can consume the cap and silently displace existing boards or starve
    // additions from the other providers.
    const added = [];
    for (const board of fresh) {
      const excluded = permissions.providers?.[board.provider]?.excludeBoards || [];
      if (added.length >= maxNew) break;
      if (slots[board.provider] <= 0 || excluded.some(id => id.toLowerCase() === board.boardId.toLowerCase())) continue;
      added.push(board); slots[board.provider]--;
    }
    report.currentBoards = kept.length; report.newBoards = added.length;
    report.newBoardsWithMatches = added.filter(b => b.opportunityMatches > 0).length;
    report.newBoardTitleMatches = added.reduce((n, b) => n + (b.opportunityMatches || 0), 0);
    report.notSelectedForBatchCap = fresh.length - added.length;
    report.newBoardKeys = added.map(b => b.key);
    selected.splice(0, selected.length, ...kept, ...added);
  }
  const sources = [];
  for (const provider of PROVIDERS) {
    const grant = permissions.providers?.[provider];
    validatePolicy(grant);
    if (grant.provider !== provider || grant.contentMode !== 'metadata_only' || grant.coverage !== 'verified_directory' ||
        grant.scope !== 'all_records' || grant.discover !== false || !Array.isArray(grant.excludeBoards) ||
        grant.excludeBoards.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(id))) {
      throw new ImporterError('Each provider needs an explicit metadata-only batch review, including exclusions.');
    }
    const exclusions = new Set(grant.excludeBoards.map(id => id.toLowerCase()));
    const available = selected.filter(b => b.provider === provider && !exclusions.has(b.boardId.toLowerCase()));
    for (const b of selected.filter(b => b.provider === provider && exclusions.has(b.boardId.toLowerCase()))) {
      report.held.push({ key: b.key, reason: 'permission_exclusion' });
    }
    const boards = available.sort((a, b) => (b.opportunityMatches || 0) - (a.opportunityMatches || 0) || a.key.localeCompare(b.key)).slice(0, perProvider);
    const discoveryAllowed = policyAllows(directoryPolicy, 'discover', now);
    const collectionAllowed = discoveryAllowed && policyAllows(grant, 'apiAccess', now) && policyAllows(grant, 'store', now);
    const policy = collectionAllowed ? { ...grant, discover: true,
      evidence: `Directory discovery: ${directoryPolicy.evidence}\nMetadata listing use: ${grant.evidence}`,
      expiresAt: new Date(Math.min(Date.parse(grant.expiresAt), Date.parse(directoryPolicy.expiresAt))).toISOString() } : { ...directoryPolicy };
    if (boards.length) sources.push({ id: `lastround-metadata-${provider}`, kind: 'csv_feed', adapter: 'lastround-ats-directory',
      url: csvFile.url, enabled: discoveryAllowed, autoOnboard: collectionAllowed, intervalHours: 168, boardIntervalHours: 24,
      policy, directoryPolicy: { ...directoryPolicy }, listingPolicy: { ...grant },
      attribution: { ...DIRECTORY_ATTRIBUTION, changes: 'Selected API-verified directory boards, held ambiguous/stale identities, normalized company names. Employer descriptions omitted. No endorsement implied.' },
      boardAllowlist: boards.map(b => ({ provider, boardId: b.boardId, displayName: displayNameOf(b) })) });
    report.selected += boards.length;
    report.byProvider[provider] = { available: available.length, selected: boards.length, metadataCollectionAuthorized: collectionAllowed,
      metadataPublicationAuthorized: collectionAllowed && policyAllows(grant, 'publish', now),
      providerMatchedNames: boards.filter(b => b.nameCheck === 'official_match').length,
      directoryAttributedNames: boards.filter(b => b.nameCheck !== 'official_match').length };
  }
  const config = { version: 1, sources, boards: [] };
  validateConfig(config);
  return { config, report };
}

export async function main(args = process.argv.slice(2)) {
  const options = { state: 'reports/directory-verification/state.json', csv: 'reports/ats-directory-source/lastroundai-ats-company-directory-2026-08.csv',
    manifest: 'config/internship-directory-source.json', permissions: 'config/internship-metadata-permissions.json',
    resolutions: 'config/internship-directory-resolutions.json', out: 'config/internship-pipeline.batch.json',
    report: 'reports/internship-batch-preparation.json', perProvider: 1000, maxAgeDays: 14,
    maxNew: '', current: 'config/internship-pipeline.batch.json' };
  try {
    for (let i = 0; i < args.length; i++) {
      const key = args[i].slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (!args[i].startsWith('--') || !Object.hasOwn(options, key) || !args[i + 1] || args[i + 1].startsWith('--')) {
        throw new ImporterError('Use internships:batch [--per-provider N] [--max-age-days N] [--max-new N [--current FILE]] [--permissions FILE] [--out FILE] [--report FILE]. No writes to Supabase are supported.');
      }
      options[key] = args[++i];
    }
    if (!resolve(options.out).startsWith(resolve('config') + sep) || !options.out.endsWith('.json') ||
        !resolve(options.report).startsWith(resolve('reports') + sep) || !options.report.endsWith('.json')) {
      throw new ImporterError('Write batch JSON only under config/ and reports/; credential/source files cannot be output targets.');
    }
    const json = async file => JSON.parse(await readFile(resolve(file), 'utf8'));
    const [state, csv, sourceManifest, permissions, resolutions] = await Promise.all([
      json(options.state), readFile(resolve(options.csv), 'utf8'), json(options.manifest), json(options.permissions), json(options.resolutions)]);
    const maxNew = options.maxNew === '' ? null : Number(options.maxNew);
    const current = maxNew === null ? new Set() : batchBoardKeys(await json(options.current));
    const result = prepareBatch({ state, csv, sourceManifest, permissions, resolutions,
      perProvider: Number(options.perProvider), maxAgeDays: Number(options.maxAgeDays), maxNew, current });
    await writeFile(resolve(options.out), JSON.stringify(result.config, null, 2) + '\n');
    await writeFile(resolve(options.report), JSON.stringify(result.report, null, 2) + '\n', { mode: 0o600 });
    console.log(JSON.stringify(result.report));
    return 0;
  } catch (error) { console.error(safeErrorMessage(error)); return 1; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
