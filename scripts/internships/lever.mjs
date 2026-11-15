import { ImporterError, fetchJson, normalized, pause, requiredText, uniqueRows } from './common.mjs';

// https://github.com/lever/postings-api (not the authenticated Lever Data API)
export async function fetchLever(board, { get = fetchJson, sleep = pause, pageSize = 100, maxPages = 100, metadataOnly = false } = {}) {
  const host = board.region === 'eu' ? 'api.eu.lever.co' : 'api.lever.co';
  const base = `https://${host}/v0/postings/${encodeURIComponent(board.boardId)}`;
  async function snapshot() {
    const jobs = [];
    const ids = new Set();
    for (let page = 0; page < maxPages; page++) {
      await sleep(300);
      const data = await get(`${base}?mode=json&skip=${page * pageSize}&limit=${pageSize}`);
      if (!Array.isArray(data) || data.length > pageSize) throw new ImporterError('Invalid Lever pagination response.');
      for (const job of data) {
        requiredText(job.text, 'Lever title');
        const id = requiredText(job.id, 'Lever ID');
        if (ids.has(id)) throw new ImporterError('Lever pagination repeated a posting; refresh cancelled.');
        ids.add(id);
        jobs.push(job);
      }
      if (data.length < pageSize) return jobs;
    }
    throw new ImporterError('Lever pagination safety limit reached; refresh cancelled.');
  }
  const first = await snapshot();
  const second = await snapshot();
  const ids = new Set(first.map(job => job.id));
  if (second.length !== first.length || second.some(job => !ids.has(job.id))) {
    throw new ImporterError('Lever board changed during pagination; retry later without deactivating listings.');
  }
  const rows = second.map(job => normalized({
    externalId: job.id, title: job.text, location: job.categories?.allLocations?.join(', ') || job.categories?.location,
    mode: job.workplaceType, department: `${job.categories?.department || ''} ${job.categories?.team || ''}`,
    commitment: job.categories?.commitment,
    description: metadataOnly ? '' : [job.descriptionPlain || job.description, ...(job.lists || []).map(list => `${list.text || ''}\n${list.content || ''}`), job.additionalPlain || job.additional].filter(Boolean).join('\n\n'),
    sourceUrl: job.hostedUrl, applicationUrl: job.applyUrl,
    // The public Postings API does not document publication/deadline fields.
  })).filter(Boolean);
  return { complete: true, rows: uniqueRows(rows), total: second.length };
}
