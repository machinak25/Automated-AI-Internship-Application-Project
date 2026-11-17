// READ-ONLY comparison of the public internship catalogs in MAIN and TEST.
//
//   node scripts/supabase-test/compare-catalogs.mjs
//
// Uses only each website's PUBLIC settings (.env.local for MAIN, .env.frontend-test.local for TEST): exactly what any
// visitor's browser can read. Compares listing identities (provider:board:external id) and links. Nothing is written,
// copied or stored; no student data is read. Prints counts and a few example differences only.
import { readEnvFile, refOf, PRODUCTION_REF, TEST_REF } from './test-db.mjs';

async function catalog(file, ref) {
  const env = await readEnvFile(file);
  if (refOf(env?.NEXT_PUBLIC_SUPABASE_URL) !== ref) throw new Error(`${file} does not point at the expected project`);
  const rows = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/internships?select=provider,board_id,external_id,company,title,application_url,opportunity_type&is_active=eq.true&is_approved=eq.true&order=id&offset=${offset}&limit=1000`,
      { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(30000) });
    const page = await r.json();
    if (!Array.isArray(page)) throw new Error(`${file}: listing read failed (HTTP ${r.status})`);
    rows.push(...page); if (page.length < 1000) break;
  }
  return new Map(rows.map(x => [`${x.provider}:${x.board_id.toLowerCase()}:${x.external_id}`, x]));
}
const [main, test] = await Promise.all([catalog('.env.local', PRODUCTION_REF), catalog('.env.frontend-test.local', TEST_REF)]);
const onlyMain = [...main.keys()].filter(k => !test.has(k)), onlyTest = [...test.keys()].filter(k => !main.has(k));
const both = [...main.keys()].filter(k => test.has(k));
const linkDiffers = both.filter(k => main.get(k).application_url !== test.get(k).application_url);
const boards = m => new Set([...m.keys()].map(k => k.split(':').slice(0, 2).join(':')));
const byBoard = keys => Object.entries(keys.reduce((a, k) => { const b = k.split(':').slice(0, 2).join(':'); a[b] = (a[b] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log(JSON.stringify({
  main: { listings: main.size, boards: boards(main).size }, test: { listings: test.size, boards: boards(test).size },
  inBoth: both.length, onlyInMain: onlyMain.length, onlyInTest: onlyTest.length, sameIdentityDifferentLink: linkDiffers.length,
  match: onlyMain.length === 0 && onlyTest.length === 0 && linkDiffers.length === 0,
  topBoardsOnlyInMain: byBoard(onlyMain), topBoardsOnlyInTest: byBoard(onlyTest),
}, null, 1));
