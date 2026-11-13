// Downloads the pinned directory files and refuses any file whose SHA-256 differs
// from config/internship-directory-source.json. Public GET only; no credentials.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, basename, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { ImporterError, safeErrorMessage } from './common.mjs';

const HOST = 'raw.githubusercontent.com';

export function validateSourceConfig(config) {
  if (config?.version !== 1 || !/^[0-9a-f]{40}$/.test(config.commit || '') || !Array.isArray(config.files) || !config.files.length) {
    throw new ImporterError('Directory source config needs version 1, a pinned commit and files.');
  }
  for (const f of config.files) {
    const url = new URL(f.url);
    if (url.protocol !== 'https:' || url.hostname !== HOST || !url.pathname.includes(`/${config.commit}/`) || url.search ||
        !/^[0-9a-f]{64}$/.test(f.sha256 || '') || !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || f.bytes > 2_000_000) {
      throw new ImporterError('Every directory file must be a pinned raw.githubusercontent.com URL with size and SHA-256.');
    }
  }
  return config;
}

export async function downloadDirectory({ configFile = 'config/internship-directory-source.json', outDir = 'reports/ats-directory-source',
  fetcher = fetch, now = () => new Date() } = {}) {
  const config = validateSourceConfig(JSON.parse(await readFile(resolve(configFile), 'utf8')));
  const target = resolve(outDir);
  if (!target.startsWith(resolve('reports') + sep)) throw new ImporterError('Directory files must be saved inside reports/.');
  await mkdir(target, { recursive: true, mode: 0o700 });
  const files = [];
  for (const f of config.files) {
    const response = await fetcher(f.url, { redirect: 'error', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Applyra-Directory-Source/1.0' } });
    if (response.status !== 200) throw new ImporterError(`Directory download failed (HTTP ${response.status}).`);
    const body = Buffer.from(await response.arrayBuffer());
    const digest = createHash('sha256').update(body).digest('hex');
    if (body.length !== f.bytes || digest !== f.sha256) throw new ImporterError(`${basename(f.file)} does not match its pinned SHA-256; nothing was used.`);
    files.push({ file: f.file, url: f.url, bytes: f.bytes, body });
  }
  for (const f of files) await writeFile(resolve(target, basename(f.file)), f.body, { mode: 0o600 });
  const provenance = { repository: config.repository, commit: config.commit, retrievedAt: now().toISOString(),
    files: files.map(({ file, url, bytes }) => ({ file, url, bytes })) };
  await writeFile(resolve(target, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n', { mode: 0o600 });
  return { files: files.length, commit: config.commit };
}

export async function main() {
  try { console.log(JSON.stringify(await downloadDirectory())); return 0; }
  catch (error) { console.error(safeErrorMessage(error)); return 1; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
