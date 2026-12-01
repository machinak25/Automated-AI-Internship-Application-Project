// Renders saved JSON reports as a short Markdown run summary (for GitHub's job
// summary page). Reads local report files only: no network or credentials.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const LABELS = {
  importsPaused: 'Imports paused', publishingPaused: 'Publishing paused', companies: 'Companies', boards: 'Boards',
  batches: 'Sequential batches completed', batchLimit: 'Maximum batches', boardsPerBatch: 'Maximum boards per batch', budgetMinutes: 'Shared time budget (minutes)', elapsedSeconds: 'Worker elapsed seconds',
  timeBudgetReached: 'Time budget reached', queueDrained: 'No further work returned', stoppedForAttention: 'Stopped for operator attention',
  verifiedBoards: 'Verified boards', authorizedBoards: 'Authorized boards', publishingBoards: 'Boards publishing',
  pendingPermissionReviews: 'Pending permission reviews', failedBoards: 'Failed boards', staleBoards: 'Stale boards (7+ days)',
  activePublishedInternships: 'Internships visible to students', newInternships24h: 'New internships (24h)',
  newInternships7d: 'New internships (7 days)', boardsHoldingListingsWithoutMatches: 'Boards holding listings with no current matches',
  policiesExpiringSoon: 'Permissions expiring within 14 days', lastSuccessfulRunAt: 'Last fully successful run',
  lastBoardVerifiedAt: 'Last board verified',
  sources: 'Sources checked', discovered: 'Boards discovered', refreshed: 'Listings refreshed', published: 'Published', withheld: 'Withheld',
  closed: 'Closed', descriptionBoards: 'Boards with full descriptions', descriptionsStored: 'Full descriptions stored',
  verifiedNoMatches: 'Boards verified with no student roles', failures: 'Failures',
  stoppedForPause: 'Stopped early because imports were paused', controlRowPresent: 'Control row present',
  boardsWithClosureEvidence: 'Boards with mature zero-match evidence',
  checked: 'Boards checked', verifiedCompanies: 'Verified companies', remaining: 'Directory boards not yet checked',
  eligibleForRegistration: 'Ready to register (disabled)', duplicateNameGroupsNeedingReview: 'Duplicate names needing review',
};
const SCALARS = value => ['number', 'boolean', 'string'].includes(typeof value) || value === null;

export function renderSummary(reports) {
  const lines = ['## Applyra internship pipeline', ''];
  for (const [title, data] of reports) {
    if (!data) continue;
    lines.push(`### ${title}`, '', '| Item | Value |', '|---|---|');
    if (data.paused) lines.push('| Result | Skipped: imports are paused in the database |');
    for (const [key, label] of Object.entries(LABELS)) if (key in data && SCALARS(data[key])) lines.push(`| ${label} | ${data[key] ?? '—'} |`);
    const reasons = data.failuresByCode || data.failuresByReason;
    if (reasons && Object.keys(reasons).length) lines.push(`| Failure reasons | ${Object.entries(reasons).map(([k, v]) => `${k}: ${v}`).join(', ')} |`);
    lines.push('');
  }
  lines.push('Counts only. Employer permissions are never granted by a workflow run.');
  return lines.join('\n') + '\n';
}

export async function main(files = process.argv.slice(2)) {
  const reports = [];
  for (const file of files) {
    const [title, path] = file.includes('=') ? file.split('=') : [file, file];
    try { reports.push([title, JSON.parse(await readFile(resolve(path), 'utf8'))]); } catch { reports.push([title, null]); }
  }
  process.stdout.write(renderSummary(reports));
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
