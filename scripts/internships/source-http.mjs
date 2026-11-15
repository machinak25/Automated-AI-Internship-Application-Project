import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ImporterError, fetchJson, pause } from './common.mjs';
import { publicSourceUrl } from './source-policy.mjs';

export function publicAddress(address) {
  // Use only globally routable IPv4. IPv6-only sources require a separately reviewed transport.
  if (isIP(address) !== 4) return false;
  const [a,b] = address.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && [0,168].includes(b)) ||
    (a === 198 && [18,19,51].includes(b)) || (a === 203 && b === 0));
}

/** Pinned DNS, bounded body, no redirects/cookies. Only an explicit feed token, never backend keys. */
export async function sourceFetch(input, { signal, bearerToken, userAgent = 'Applyra-Discovery/1.0' } = {}, { resolver = lookup, requester = request } = {}) {
  const url = publicSourceUrl(String(input));
  const answers = await resolver(url.hostname, { all: true, family: 4 });
  if (!answers.length || answers.some(answer => !publicAddress(answer.address))) throw new ImporterError('Discovery endpoint resolves to a blocked network.');
  const pinned = answers[0];
  return new Promise((resolve, reject) => {
    const req = requester(url, {
      method: 'GET', signal, agent: false,
      lookup: (_host, options, callback) => options?.all
        ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
      headers: { Accept: 'application/json,text/csv,application/xml,text/xml,text/html,text/plain', 'User-Agent': userAgent, 'Accept-Encoding': 'identity',
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}) },
    }, response => {
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 2_000_000) req.destroy(new Error('Body limit'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        if (!response.complete) return reject(new Error('Incomplete body'));
        resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers }));
      });
    });
    req.setTimeout(25000, () => req.destroy(new Error('Timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** All outbound requests within a worker are serialized and paced, including retries. */
export function pacedFetcher(fetcher = fetch, { sleep = pause, intervalMs = 1000, now = Date.now } = {}) {
  let tail = Promise.resolve();
  let next = 0;
  return (url, options) => {
    const job = tail.then(async () => {
      await sleep(Math.max(0, next - now()));
      next = now() + intervalMs;
      return fetcher(url, options);
    });
    tail = job.catch(() => {});
    return job;
  };
}

const sharedApiFetch = pacedFetcher(fetch);

export function apiGetter({ fetcher = sharedApiFetch, sleep = pause, deadline = Date.now() + 300000 } = {}) {
  const transport = pacedFetcher(async (url, options) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ImporterError('Board time budget exceeded.');
    const parsed = new URL(url);
    if (!['boards-api.greenhouse.io','api.lever.co','api.eu.lever.co','api.ashbyhq.com'].includes(parsed.hostname) ||
        parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) throw new ImporterError('Unexpected ATS endpoint.');
    return fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.any([options.signal, AbortSignal.timeout(remaining)]) });
  }, { sleep });
  return url => fetchJson(url, { fetcher: transport, sleep });
}

export async function sourceText(url, { fetcher = sourceFetch, sleep = pause } = {}) {
  // Reuse bounded retries and Retry-After behavior without trying to parse XML/CSV as JSON.
  let text;
  await fetchJson(url, { sleep, fetcher: async (input, options) => {
    const response = await fetcher(input, options);
    if (response.status !== 200 || response.headers.get('content-range')) return response;
    text = await response.text();
    if (Buffer.byteLength(text) > 2_000_000) throw new ImporterError('Discovery payload exceeds limit.');
    return Response.json({ ok: true });
  } });
  return text;
}
