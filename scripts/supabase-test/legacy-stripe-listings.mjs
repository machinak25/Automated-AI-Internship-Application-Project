// MAIN's 21 legacy Stripe listings (imported before the pipeline existed; the 2,000-board config excludes Stripe and
// 0006 retired the old single-board importer). This keeps TEST's catalog identical to MAIN's for those rows.
//
//   node scripts/supabase-test/legacy-stripe-listings.mjs export        READ-ONLY: MAIN public rows → reports/, validated
//   node scripts/supabase-test/legacy-stripe-listings.mjs import-test --dry-run   TEST: insert inside a transaction, then roll back
//   node scripts/supabase-test/legacy-stripe-listings.mjs import-test   TEST ONLY: insert the validated export (needs owner OK)
//
// Export uses MAIN's PUBLIC website key (what any visitor can read) and writes only public employer metadata.
// Validation: every posting must still be open on Stripe's public Greenhouse board, use an https link and be unique.
// Import writes ONLY to TEST through connectTest() (TEST marker, MAIN refused), adds missing rows, never updates or
// deletes, and skips identities TEST already has. MAIN is never written.
import { readFile, writeFile } from 'node:fs/promises';
import { readEnvFile, refOf, PRODUCTION_REF, connectTest } from './test-db.mjs';

const FILE = 'reports/main-legacy-stripe-export.json';
const COLUMNS = ['provider', 'board_id', 'external_id', 'company', 'title', 'location', 'work_mode', 'category', 'opportunity_type',
  'source_url', 'application_url', 'published_at', 'application_deadline'];
const mode = process.argv[2];

if (mode === 'export') {
  const env = await readEnvFile('.env.local');
  if (refOf(env?.NEXT_PUBLIC_SUPABASE_URL) !== PRODUCTION_REF) throw new Error('.env.local is not MAIN');
  const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/internships?select=${COLUMNS.join(',')}&provider=eq.greenhouse&board_id=eq.stripe&order=external_id`,
    { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(30000) });
  const rows = await r.json(); if (!Array.isArray(rows)) throw new Error(`read failed (HTTP ${r.status})`);
  const board = await (await fetch('https://boards-api.greenhouse.io/v1/boards/stripe/jobs', { signal: AbortSignal.timeout(30000) })).json();
  const open = new Set(board.jobs.map(j => String(j.id)));
  const problems = rows.flatMap(x => [
    !open.has(String(x.external_id)) && `${x.external_id} is no longer open on Stripe's board`,
    !/^https:\/\//.test(x.application_url) && `${x.external_id} has a non-https application link`,
  ].filter(Boolean));
  if (new Set(rows.map(x => x.external_id)).size !== rows.length) problems.push('duplicate external ids');
  await writeFile(FILE, JSON.stringify({ exportedAt: new Date().toISOString(), source: 'MAIN public API (anonymous)', rows, problems }, null, 1), { mode: 0o600 });
  console.log(JSON.stringify({ exported: rows.length, stillOpenOnStripe: rows.filter(x => open.has(String(x.external_id))).length, problems, file: FILE }));
  process.exit(problems.length ? 1 : 0);
}
if (mode === 'import-test') {
  const data = JSON.parse(await readFile(FILE, 'utf8'));
  if (data.problems?.length || !Array.isArray(data.rows) || !data.rows.length) throw new Error('export missing or not validated; run export first');
  const db = await connectTest();
  try {
    await db.client.query('begin');
    let added = 0;
    for (const x of data.rows) {
      if (x.provider !== 'greenhouse' || x.board_id !== 'stripe') throw new Error('unexpected row in export');
      const res = await db.q(`insert into public.internships (${COLUMNS.join(',')}, description, last_verified_at, is_active, is_approved)
        select ${COLUMNS.map((_, i) => `$${i + 1}`).join(',')}, '', now(), true, true
        where not exists (select 1 from public.internships where provider=$1 and board_id=$2 and external_id=$3) returning id`, COLUMNS.map(c => x[c] ?? null));
      added += res.length;
    }
    const dry = process.argv.includes('--dry-run');
    await db.client.query(dry ? 'rollback' : 'commit');
    console.log(JSON.stringify({ [dry ? 'wouldAddToTest' : 'addedToTest']: added, alreadyPresent: data.rows.length - added, dryRun: dry }));
  } catch (e) { await db.client.query('rollback'); throw e; } finally { await db.end(); }
  process.exit(0);
}
console.error('Usage: export | import-test'); process.exit(1);
