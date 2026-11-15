// Backend utilities. Never import these modules into src/ or a browser bundle.
export class ImporterError extends Error {}

// Only messages created by this code are safe for CLI logs. Never echo SDK errors.
export function safeErrorMessage(error) {
  return error instanceof ImporterError
    ? error.message
    : 'Import failed. Raw diagnostics were suppressed to protect credentials; inspect configuration and retry.';
}

export const PROVIDERS = ['greenhouse', 'lever', 'ashby'];
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function validateBoard(board) {
  if (!PROVIDERS.includes(board.provider) || !/^[A-Za-z0-9_-]+$/.test(board.boardId || '') ||
      typeof board.company !== 'string' || !board.company.trim()) {
    throw new ImporterError('Each board needs a valid provider, boardId slug, and company name.');
  }
  if (board.region && !['global', 'eu'].includes(board.region)) throw new ImporterError('Lever region must be global or eu.');
  if (board.enabled !== true || board.accessReviewed !== true) {
    throw new ImporterError('Enable the board only after reviewing access and republication rights (accessReviewed: true).');
  }
}

export async function fetchJson(url, { fetcher = fetch, sleep = pause, attempts = 4 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    let response;
    try {
      response = await fetcher(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Applyra-Internship-Importer/1.0' },
        signal: AbortSignal.timeout(25000), redirect: 'error',
      });
    } catch {
      if (attempt === attempts - 1) throw new ImporterError('Source request failed or timed out; board was not refreshed.');
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      if (attempt === attempts - 1) throw new ImporterError(`Source HTTP ${response.status}; board was not refreshed.`);
      const header = response.headers.get('retry-after');
      const retryAfter = header ? (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()) : 0;
      // Defer the whole board rather than retrying earlier than the provider permits.
      if (retryAfter > 60000) throw new ImporterError('Source requests a long Retry-After; retry this board later.');
      await sleep(Math.max(1000 * 2 ** attempt, Number.isFinite(retryAfter) ? retryAfter : 0));
      continue;
    }
    if (!response.ok) throw new ImporterError(`Source HTTP ${response.status}; check board ID and permitted access. Board was not refreshed.`);
    if (response.status !== 200 || response.headers.get('content-range')) {
      throw new ImporterError('Partial or unexpected source response; board was not refreshed.');
    }
    const text = await response.text();
    if (text.length > 20_000_000) throw new ImporterError('Source payload exceeds safety limit.');
    let data;
    try { data = JSON.parse(text); } catch { throw new ImporterError('Source returned invalid JSON; board was not refreshed.'); }
    if (data && !Array.isArray(data) && (data.success === false || data.error || (Array.isArray(data.errors) && data.errors.length))) {
      throw new ImporterError('Source reported an error inside its JSON response; board was not refreshed.');
    }
    return data;
  }
  throw new ImporterError('Source retry limit reached.');
}

export function requiredText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new ImporterError(`Source is missing ${name}; refresh cancelled.`);
  return value.trim();
}

export function safeUrl(value) {
  const url = new URL(requiredText(value, 'URL'));
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') ||
      url.hostname === 'localhost' || /^\d+(\.\d+){3}$/.test(url.hostname)) {
    throw new ImporterError('Source URL must be a public HTTPS address without credentials.');
  }
  return url.href;
}

export function dateOrNull(value) {
  if (value == null || value === '') return null;
  // Do not reinterpret numbers, ambiguous dates, or free-text deadlines.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new ImporterError('Source contains an invalid structured date; refresh cancelled.');
  }
  return new Date(value).toISOString();
}

export function plainText(value) {
  let text = typeof value === 'string' ? value : '';
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', bull: '•' };
  for (let i = 0; i < 3; i++) {
    text = text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, entity) => {
      if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? all;
      const number = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : '';
    });
  }
  // Output is plain text only: every tag and attribute (event handlers, javascript: links,
  // embedded frames) is removed, and the website renders it as text, never as HTML.
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|noscript|template|iframe|object|embed|svg|math|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>|<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, '')
    .replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export const MAX_DESCRIPTION_LENGTH = 100_000;

export function opportunityType(title, commitment = '') {
  const text = `${title} ${commitment}`;
  if (/\bco[ -]?op(?:erative education)?\b/i.test(text)) return 'co-op';
  if (/\bintern(?:ship)?s?\b/i.test(text)) return 'internship';
  if (/\b(?:working student|student (?:assistant|researcher|trainee)|undergraduate (?:research )?assistant|summer associate)\b/i.test(text)) return 'student';
  return null;
}

export function categoryFor(title, department = '') {
  const text = `${title} ${department}`;
  if (/\b(research|laboratory|lab assistant)\b/i.test(text)) return 'research';
  if (/\b(data|analytics|machine learning|statistic)\b/i.test(text)) return 'data';
  if (/\b(design|ux|ui)\b/i.test(text)) return 'design';
  if (/\b(finance|financial|accounting|investment|audit)\b/i.test(text)) return 'finance';
  if (/\b(marketing|communications|social media)\b/i.test(text)) return 'marketing';
  if (/\b(engineer(?:ing)?|software|developer|robotics|cybersecurity|it)\b/i.test(text)) return 'engineering';
  if (/\b(business|operations|sales|consulting|product|human resources)\b/i.test(text)) return 'business';
  return 'other';
}

export function workMode(value) {
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  if (text === 'remote') return 'remote';
  if (text === 'hybrid') return 'hybrid';
  if (['on-site', 'onsite', 'on site'].includes(text)) return 'on-site';
  return null;
}

export function normalized({ externalId, title, location, mode, department, commitment, description, sourceUrl, applicationUrl, publishedAt, deadline }) {
  const type = opportunityType(title, commitment);
  if (!type) return null;
  return {
    external_id: requiredText(String(externalId ?? ''), 'external posting ID'),
    title: requiredText(title, 'title'),
    location: typeof location === 'string' && location.trim() ? location.trim() : null,
    work_mode: workMode(mode), category: categoryFor(title, department), opportunity_type: type,
    description: plainText(description), source_url: safeUrl(sourceUrl), application_url: safeUrl(applicationUrl),
    published_at: dateOrNull(publishedAt), application_deadline: dateOrNull(deadline),
  };
}

const LISTING_FIELDS = ['external_id', 'title', 'location', 'work_mode', 'category', 'opportunity_type',
  'source_url', 'application_url', 'published_at', 'application_deadline'];

// By default the automatic pipeline publishes facts and employer links, never employer prose.
// Explicitly select fields so adapter-only content cannot reach RPC payloads/audits.
export function metadataSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.rows)) throw new ImporterError('Malformed metadata snapshot.');
  return { complete: snapshot.complete, total: snapshot.total, rows: snapshot.rows.map(row => ({
    ...Object.fromEntries(LISTING_FIELDS.map(field => [field, row[field]])), description: '',
  })) };
}

/**
 * The same explicit field selection, keeping the employer's description as plain text.
 * Use ONLY for a board with a current description grant (description-permissions.mjs).
 */
export function descriptionSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.rows)) throw new ImporterError('Malformed description snapshot.');
  return { complete: snapshot.complete, total: snapshot.total, rows: snapshot.rows.map(row => {
    let description = typeof row?.description === 'string' ? row.description : '';
    // Adapters already return plain text; anything that still looks like markup is stripped again.
    if (/<[a-z!/?]/i.test(description)) description = plainText(description);
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw new ImporterError('An employer description exceeds the safety limit; board was not refreshed.');
    }
    return { ...Object.fromEntries(LISTING_FIELDS.map(field => [field, row?.[field]])), description };
  }) };
}

export function uniqueRows(rows) {
  const ids = new Set();
  for (const row of rows) {
    if (ids.has(row.external_id)) throw new ImporterError('Duplicate external posting ID in source; refresh cancelled.');
    ids.add(row.external_id);
  }
  return rows;
}

export function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.complete !== true || !Array.isArray(snapshot.rows) ||
      !Number.isSafeInteger(snapshot.total) || snapshot.total < 0 ||
      snapshot.rows.length > snapshot.total || snapshot.rows.length > 10000) {
    throw new ImporterError('Invalid or incomplete snapshot; no database write is allowed.');
  }
  // Even a valid HTTP 200 empty feed may be an upstream outage or classifier regression.
  // There is deliberately no command-line override for empty snapshots.
  if (snapshot.total === 0 || snapshot.rows.length === 0) {
    throw new ImporterError('Empty source or zero internship matches; no database write or deactivation is allowed.');
  }
  for (const row of snapshot.rows) {
    if (!row || typeof row !== 'object') throw new ImporterError('Malformed normalized listing.');
    for (const field of ['external_id', 'title', 'source_url', 'application_url']) requiredText(row[field], field);
    safeUrl(row.source_url);
    safeUrl(row.application_url);
    if (typeof row.description !== 'string' ||
        !['engineering', 'data', 'business', 'finance', 'marketing', 'design', 'research', 'other'].includes(row.category) ||
        !['internship', 'co-op', 'student'].includes(row.opportunity_type) ||
        (row.location !== null && typeof row.location !== 'string') ||
        (row.work_mode !== null && !['remote', 'hybrid', 'on-site'].includes(row.work_mode))) {
      throw new ImporterError('Malformed normalized listing; refresh cancelled.');
    }
    dateOrNull(row.published_at);
    dateOrNull(row.application_deadline);
  }
  uniqueRows(snapshot.rows);
}
