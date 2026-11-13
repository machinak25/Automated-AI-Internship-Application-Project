import { ImporterError, PROVIDERS } from './common.mjs';
import { policyAllows, publicSourceUrl, SLUG, validateSource } from './source-policy.mjs';
import { pacedFetcher, sourceFetch, sourceText } from './source-http.mjs';

/** No slug guessing: identifiers come only from recognized ATS URLs or supplied records. */
export function boardFromUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let board;
  if (['boards.greenhouse.io','job-boards.greenhouse.io'].includes(url.hostname)) {
    board = { provider: 'greenhouse', boardId: parts[0] === 'embed' ? url.searchParams.get('for') : parts[0] };
  } else if (['jobs.lever.co','jobs.eu.lever.co'].includes(url.hostname)) {
    board = { provider: 'lever', boardId: parts[0], region: url.hostname === 'jobs.eu.lever.co' ? 'eu' : 'global' };
  } else if (url.hostname === 'jobs.ashbyhq.com') board = { provider: 'ashby', boardId: parts[0] };
  return board && SLUG.test(board.boardId || '') ? board : null;
}

export function candidate(record) {
  if (typeof record?.company !== 'string' || !record.company.trim() || record.company.length > 300 ||
      typeof record.careerUrl !== 'string') throw new ImporterError('Discovery record needs company and careerUrl.');
  const inferred = boardFromUrl(record.careerUrl);
  // Tracking/query parameters are never stored. Greenhouse embed IDs are explicit, not guessed.
  const canonical = inferred ? new URL(record.careerUrl) : null;
  if (canonical) { canonical.pathname=`/${inferred.boardId}`; canonical.search=''; canonical.hash=''; }
  const career = publicSourceUrl(canonical?.href || record.careerUrl);
  const explicit = record.provider || record.boardId ? { provider: record.provider, boardId: record.boardId, region: record.region || 'global' } : null;
  if (explicit && (!PROVIDERS.includes(explicit.provider) || !SLUG.test(explicit.boardId || '') ||
      !['global','eu'].includes(explicit.region) || (explicit.provider !== 'lever' && explicit.region !== 'global'))) {
    throw new ImporterError('Invalid supplied ATS identifier.');
  }
  if (inferred && explicit && (inferred.provider !== explicit.provider || inferred.boardId.toLowerCase() !== explicit.boardId.toLowerCase() ||
      (inferred.region || 'global') !== explicit.region)) throw new ImporterError('Career URL conflicts with supplied ATS identifier.');
  const board = explicit || inferred;
  if (!board) return null;
  if (record.country && !/^[A-Z]{2}$/.test(record.country)) throw new ImporterError('Country must be a supplied ISO two-letter code.');
  return { company: record.company.normalize('NFKC').trim().replace(/\s+/g,' '), careerUrl: career.href,
    ...board, region: board.region || 'global', country: record.country || null };
}

export function parseCsv(text, { requiredHeaders=['company','careerUrl'] }={}) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else if (!quoted && cell !== '') throw new ImporterError('Invalid CSV quoting.');
      else quoted = !quoted;
    } else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (c === '\n' && !quoted) { row.push(cell.replace(/\r$/,'')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new ImporterError('Incomplete CSV.');
  if (cell || row.length) { row.push(cell.replace(/\r$/,'')); rows.push(row); }
  const header = rows.shift();
  if (!header || requiredHeaders.some(key=>!header.includes(key)) || new Set(header).size !== header.length) throw new ImporterError('CSV needs the required unique headers.');
  return rows.filter(r => r.some(Boolean)).map(r => {
    if (r.length !== header.length) throw new ImporterError('Incomplete CSV row.');
    return Object.fromEntries(header.map((key,i) => [key,r[i]]));
  });
}

function xmlLocations(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || !/<(?:urlset|sitemapindex)\b/.test(text)) throw new ImporterError('Unsupported sitemap XML.');
  const root = /<sitemapindex\b/.test(text) ? 'sitemapindex' : 'urlset';
  if (!text.includes(`</${root}>`)) throw new ImporterError('Incomplete sitemap XML.');
  const decode = value => value.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
  const values = [...text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(match => decode(match[1]));
  if (!values.length || values.length > 5000) throw new ImporterError('Empty or oversized sitemap.');
  return { index: root === 'sitemapindex', values };
}

// Conservative robots check: refuse any applicable Disallow, Crawl-delay or unknown directive.
// Explicit permission/robots review is also required. No bypass, no script execution.
export function robotsPermit(text) {
  if (/^\s*(?:disallow\s*:\s*\S|crawl-delay\s*:)/im.test(text)) return false;
  return !/^\s*(?:user-agent\s*:\s*Applyra[^\r\n]*\r?\n\s*disallow)/im.test(text);
}

export async function discover(source, { fetcher = sourceFetch, sleep, deadline = Date.now()+300000, env=process.env } = {}) {
  validateSource(source);
  if (!source.enabled || !policyAllows(source.policy, 'discover')) throw new ImporterError('Discovery source is disabled or unauthorized.');
  const bearerToken=source.bearerEnv?env[source.bearerEnv]:undefined;
  if(source.bearerEnv && (typeof bearerToken!=='string' || !bearerToken || bearerToken.length>4096 || /[\r\n]/.test(bearerToken))) {
    throw new ImporterError('Missing or invalid dedicated discovery feed credential.');
  }
  if(bearerToken) {
    let databaseJwt=false;
    try { databaseJwt=JSON.parse(Buffer.from(bearerToken.split('.')[1] || '', 'base64url').toString()).role==='service_role'; } catch { /* Opaque feed tokens are supported. */ }
    if(bearerToken===env.SUPABASE_SERVICE_ROLE_KEY || /^sb_(?:secret|publishable)_/.test(bearerToken) || databaseJwt) {
      throw new ImporterError('A Supabase credential cannot be used as a discovery feed token.');
    }
  }
  const transport = pacedFetcher((url,options) => {
    const remaining=deadline-Date.now();
    if(remaining<=0) throw new ImporterError('Discovery time budget exceeded.');
    return fetcher(url,{...options,bearerToken,signal:AbortSignal.any([options.signal,AbortSignal.timeout(remaining)])});
  }, { ...(sleep ? {sleep} : {}) });
  const get = url => sourceText(url, { fetcher: transport, ...(sleep ? {sleep} : {}) });
  const base = publicSourceUrl(source.url);
  const withinScope = value => {
    const url = publicSourceUrl(value);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname.slice(0,base.pathname.lastIndexOf('/')+1))) throw new ImporterError('Discovery pagination escaped its reviewed origin/path.');
    return url.href;
  };
  if (['sitemap','employer_page'].includes(source.kind)) {
    const robots = await get(`${base.origin}/robots.txt`);
    if (!robotsPermit(robots)) throw new ImporterError('Robots rules require manual source review; discovery skipped.');
  }
  const pending = [source.url]; const visited = new Set(); const records = [];
  while (pending.length) {
    const url = withinScope(pending.shift());
    if (visited.has(url) || visited.size >= 20) throw new ImporterError('Discovery page loop or page budget exceeded; nothing onboarded.');
    visited.add(url);
    const text = await get(url);
    if (source.kind === 'json_feed') {
      let data; try { data = JSON.parse(text); } catch { throw new ImporterError('Invalid discovery JSON.'); }
      if (data.version !== 1 || !Array.isArray(data.companies) || !Object.hasOwn(data,'next') ||
          (data.next !== null && typeof data.next !== 'string') || data.error || data.complete === false) throw new ImporterError('Incomplete discovery feed envelope.');
      records.push(...data.companies);
      if (data.next) pending.push(withinScope(new URL(data.next,url).href));
    } else if (source.kind === 'csv_feed') {
      if(source.adapter==='lastround-ats-directory') {
        const {directoryFeedRows}=await import('./directory.mjs');
        records.push(...directoryFeedRows(text,source.boardAllowlist));
      } else records.push(...parseCsv(text));
    }
    else if (source.kind === 'sitemap') {
      const parsed = xmlLocations(text);
      if (parsed.index) pending.push(...parsed.values.map(withinScope));
      else records.push(...parsed.values.map(careerUrl => ({company: source.company,careerUrl})));
    } else {
      // Only explicit ATS links in employer-authorized HTML. Never follow arbitrary sites.
      if (!/<html\b/i.test(text) || !/<\/html>/i.test(text)) throw new ImporterError('Incomplete employer page.');
      records.push(...[...text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)]
        .map(match => { try { return new URL(match[1].replace(/&amp;/g,'&'),url).href; } catch { return ''; } })
        .filter(value => boardFromUrl(value)).map(careerUrl => ({company: source.company,careerUrl})));
    }
    if (records.length > 5000) throw new ImporterError('Discovery batch exceeds 5000 records; split the authorized feed.');
  }
  const boards = new Map(); let unresolved = 0;
  for (const record of records) {
    const found = candidate(record);
    if (!found) { unresolved++; continue; }
    const key = `${found.provider}:${found.boardId.toLowerCase()}`;
    const old = boards.get(key);
    if (old && (old.company.toLowerCase() !== found.company.toLowerCase() || old.region !== found.region)) throw new ImporterError('Conflicting employer/region for one board; review feed.');
    boards.set(key, found);
  }
  return { complete: true, records: records.length, unresolved, candidates: [...boards.values()] };
}
