import { ImporterError, fetchJson, normalized, requiredText, safeUrl, uniqueRows } from './common.mjs';

// https://developers.ashbyhq.com/docs/public-job-posting-api
export async function fetchAshby(board, { get = fetchJson, metadataOnly = false } = {}) {
  const response = await get(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.boardId)}`);
  if (!Array.isArray(response.jobs) || response.more || response.hasMore || response.nextCursor) {
    throw new ImporterError('Invalid or incomplete Ashby board; refresh cancelled.');
  }
  const rows = [];
  for (const job of response.jobs) {
    // Unlisted jobs may be accessible by direct link, but must not be aggregated.
    if (typeof job.isListed !== 'boolean') throw new ImporterError('Ashby listing visibility is missing.');
    if (!job.isListed) continue;
    const source = new URL(safeUrl(job.jobUrl));
    const parts = source.pathname.split('/').filter(Boolean);
    if (source.hostname !== 'jobs.ashbyhq.com' || parts.length !== 2 ||
        decodeURIComponent(parts[0]).toLowerCase() !== board.boardId.toLowerCase()) {
      throw new ImporterError('Unexpected Ashby posting URL; cannot determine a stable external ID.');
    }
    // The documented jobUrl contains the provider's stable posting ID.
    const id = decodeURIComponent(parts[1]);
    const row = normalized({
      externalId: id, title: requiredText(job.title, 'Ashby title'),
      location: [job.location, ...(job.secondaryLocations || []).map(x => x.location)].filter(Boolean).join(', '),
      mode: job.workplaceType || (job.isRemote === true ? 'remote' : null),
      department: `${job.department || ''} ${job.team || ''}`, commitment: job.employmentType,
      description: metadataOnly ? '' : job.descriptionPlain || job.descriptionHtml,
      sourceUrl: job.jobUrl, applicationUrl: job.applyUrl, publishedAt: job.publishedAt,
    });
    if (row) rows.push(row);
  }
  return { complete: true, rows: uniqueRows(rows), total: response.jobs.filter(job => job.isListed).length };
}
