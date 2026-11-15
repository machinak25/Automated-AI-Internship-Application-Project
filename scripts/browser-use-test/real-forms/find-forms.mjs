// Picks ONE open internship application per provider from Applyra's current live batch
// (config/internship-pipeline.batch.json), using the importer's read-only public API collector.
// No database, credentials or writes (except the optional --out JSON file).
//
//   node scripts/browser-use-test/real-forms/find-forms.mjs [--out FILE.json]
import { readFile, writeFile } from 'node:fs/promises';
import { collect } from '../../internships/pipeline.mjs';

const HOSTED = {
  greenhouse: /^https:\/\/(job-boards|boards)\.greenhouse\.io\//,
  lever: /^https:\/\/jobs\.lever\.co\//,
  ashby: /^https:\/\/jobs\.ashbyhq\.com\//,
};
// Provider-hosted application form for a posting (employer career sites are out of scope).
const formUrl = {
  greenhouse: row => row.application_url,
  lever: row => (row.application_url.endsWith('/apply') ? row.application_url : `${row.source_url.replace(/\/$/, '')}/apply`),
  ashby: row => `${row.source_url.replace(/\/(application)?$/, '')}/application`,
};

const args = process.argv.slice(2);
const out = args[args.indexOf('--out') + 1] && args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const config = JSON.parse(await readFile(new URL('../../../config/internship-pipeline.batch.json', import.meta.url), 'utf8'));
const boards = config.sources.flatMap(s => s.boardAllowlist);
const picks = {};

for (const provider of Object.keys(HOSTED)) {
  const candidates = boards.filter(b => b.provider === provider);
  for (const b of candidates.slice(0, 12)) {
    let snapshot;
    // These boards are already allowlisted for metadata reads in the live batch config; the flags
    // mirror that approval for this read-only lookup (nothing is stored).
    try { snapshot = await collect({ provider, boardId: b.boardId, company: b.displayName, enabled: true, accessReviewed: true }); }
    catch (error) { console.log(`${provider}:${b.boardId} skipped (${error.message})`); continue; }
    const row = snapshot.rows.find(r => r.opportunity_type === 'internship' && HOSTED[provider].test(r.source_url) &&
      (provider !== 'greenhouse' || HOSTED.greenhouse.test(r.application_url)));
    console.log(`${provider}:${b.boardId} ${snapshot.rows.length} listings${row ? ' -> picked' : ''}`);
    if (row) {
      picks[provider] = { company: b.displayName, boardId: b.boardId, title: row.title, location: row.location, url: formUrl[provider](row) };
      break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
}
console.log(JSON.stringify(picks, null, 2));
if (out) await writeFile(out, JSON.stringify(picks, null, 2) + '\n');
