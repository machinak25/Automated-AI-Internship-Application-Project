import { ImporterError, fetchJson, normalized, opportunityType, pause, requiredText, uniqueRows } from './common.mjs';

// https://developers.greenhouse.io/job-board.html (public GET endpoints only)
export async function fetchGreenhouse(board, { get = fetchJson, sleep = pause, metadataOnly = false } = {}) {
  const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.boardId)}/jobs`;
  // The list only needs IDs/titles. Pulling every full-time description here can
  // exceed the payload cap on large boards. Matching roles still get full details.
  const response = await get(base);
  if (!Array.isArray(response.jobs) || !Number.isSafeInteger(response.meta?.total) ||
      response.meta.total !== response.jobs.length) throw new ImporterError('Incomplete Greenhouse board; refresh cancelled.');
  const sourceIds = new Set();
  const rows = [];
  for (const job of response.jobs) {
    const title = requiredText(job.title, 'Greenhouse title');
    const id = requiredText(String(job.id ?? ''), 'Greenhouse ID');
    if (sourceIds.has(id)) throw new ImporterError('Duplicate Greenhouse source ID.');
    sourceIds.add(id);
    if (!opportunityType(title)) continue;
    if (metadataOnly) {
      rows.push(normalized({ externalId: id, title, location: job.location?.name,
        mode: job.location?.name, department: (job.departments || []).map(x => x.name).join(' '),
        sourceUrl: job.absolute_url, applicationUrl: job.absolute_url }));
      continue;
    }
    // Publication dates and deadlines are documented on the job-detail endpoint.
    await sleep(300);
    const detail = await get(`${base}/${encodeURIComponent(id)}`);
    if (String(detail.id) !== id) throw new ImporterError('Greenhouse detail ID mismatch.');
    rows.push(normalized({
      externalId: id, title: requiredText(detail.title, 'Greenhouse detail title'),
      location: detail.location?.name, mode: detail.location?.name,
      department: (detail.departments || job.departments || []).map(x => x.name).join(' '),
      description: detail.content ?? job.content, sourceUrl: detail.absolute_url, applicationUrl: detail.absolute_url,
      publishedAt: detail.first_published, deadline: detail.application_deadline,
    }));
    if (!rows.at(-1)) throw new ImporterError('Greenhouse listing changed type during refresh; retry later.');
  }
  return { complete: true, rows: uniqueRows(rows), total: response.jobs.length };
}
