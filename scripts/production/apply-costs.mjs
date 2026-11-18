// Founder-only cost and timing report for one-click applications (read-only). No student names, answers or résumé data.
//
//   node scripts/production/apply-costs.mjs [--target main|test] [--since 2026-11-18] [--run <id-prefix>]
//
// Sources: application_runs + backend-only telemetry (migration 0013) from the database, and Browser Use's own session
// records (billing), matched by the application id each browser carries. Browser Use figures are the provider's charges;
// AI figures are token counts × published Luna prices (calculated, not invoiced); Supabase usage within the plan has no
// per-application charge and is reported as counts only.
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TARGET = arg('--target', 'main'), SINCE = arg('--since', '2026-11-17'), ONLY = arg('--run');
const REF = TARGET === 'main' ? PRODUCTION_REF : TEST_REF;
const raw = (await readEnvFile(TARGET === 'main' ? '.env.supabase-main-admin.local' : '.env.supabase-test-admin.local'))?.[TARGET === 'main' ? 'MAIN_DATABASE_URL' : 'TEST_DATABASE_URL'];
if (!raw?.includes(REF)) { console.error('Database URL missing or not the expected project.'); process.exit(1); }
const c = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-apply-costs' });
await c.connect(); await c.query('begin read only');
const hasTelemetry = (await c.query(`select count(*)::int n from information_schema.columns where table_name='application_run_workers' and column_name='telemetry'`)).rows[0].n === 1;
const runs = (await c.query(`select r.id, r.kind, r.provider, r.company, r.title, r.status, r.stage, r.browser_sessions, r.browser_cost_usd::float db_usd, r.submit_clicks,
  r.created_at, r.updated_at, r.finished_at, (r.progress->>'retries')::int retries, ${hasTelemetry ? 'w.telemetry' : `'{}'::jsonb telemetry`}
  from public.application_runs r left join public.application_run_workers w on w.run_id = r.id
  where r.created_at >= $1 ${ONLY ? 'and r.id::text like $2' : ''} order by r.created_at`, ONLY ? [SINCE, `${ONLY}%`] : [SINCE])).rows;
await c.query('rollback'); await c.end();

// Provider billing: every Browser Use session started since the date, matched to its application.
const bu = await browserUse({ quiet: true });
const sessions = [];
for (let p = 1; p <= 20; p++) {
  const l = await bu.api('GET', `/browsers?pageSize=100&pageNumber=${p}`); const items = l.items ?? l.data ?? l;
  sessions.push(...items.filter(s => s.startedAt >= SINCE)); if (items.length < 100 || items.every(s => s.startedAt < SINCE)) break;
}
const byRun = new Map();
for (const s of sessions) { const id = s.metadata?.aplyvioRun; if (!id) continue; (byRun.get(id) ?? byRun.set(id, []).get(id)).push(s); }
const min = s => s.finishedAt ? (Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000 : null;
const usd = s => Number(s.browserCost ?? 0) + Number(s.proxyCost ?? 0);

const rows = runs.map(r => {
  const ss = byRun.get(r.id) ?? []; const t = r.telemetry ?? {};
  const browserUsd = ss.reduce((a, s) => a + usd(s), 0), aiUsd = Number(t.ai?.usd ?? 0);
  return { app: r.id.slice(0, 8), ats: r.provider, kind: r.kind === 'controlled_test' ? 'practice' : 'employer', company: r.company.slice(0, 24), status: r.status,
    sessions: ss.length, browserMin: Number(ss.reduce((a, s) => a + (min(s) ?? 0), 0).toFixed(2)), browserUsd: Number(browserUsd.toFixed(4)),
    aiCalls: t.ai?.calls ?? 0, aiTokens: (t.ai?.inputTokens ?? 0) + (t.ai?.outputTokens ?? 0), aiUsd: Number(aiUsd.toFixed(5)),
    retries: (t.retries ?? r.retries ?? 0), humanWaitS: Math.round((t.humanWaitMs ?? 0) / 1000),
    wallS: Math.round((Date.parse(r.finished_at ?? r.updated_at) - Date.parse(r.created_at)) / 1000), totalUsd: Number((browserUsd + aiUsd).toFixed(4)),
    stages: Object.entries(t.stagesMs ?? {}).map(([k, v]) => `${k}:${Math.round(v / 1000)}s`).join(' ') };
});
console.log(`One-click application costs (${TARGET.toUpperCase()}, since ${SINCE}; telemetry ${hasTelemetry ? 'on' : 'not installed yet'})`);
console.table(rows.map(({ stages, ...x }) => x));
for (const r of rows.filter(x => x.stages)) console.log(`  ${r.app} stages: ${r.stages}`);
const groups = {};
for (const r of rows) { const g = groups[`${r.ats} (${r.kind})`] ??= { apps: 0, browserUsd: 0, aiUsd: 0, browserMin: 0 }; g.apps++; g.browserUsd += r.browserUsd; g.aiUsd += r.aiUsd; g.browserMin += r.browserMin; }
console.log('\nBy ATS:'); console.table(Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, { apps: g.apps, browserMin: g.browserMin.toFixed(2), browserUsd: g.browserUsd.toFixed(4),
  aiUsd: g.aiUsd.toFixed(5), avgPerApp: ((g.browserUsd + g.aiUsd) / g.apps).toFixed(4) }])));
const unmatched = sessions.filter(s => !s.metadata?.aplyvioRun);
console.log(`\nBrowser Use sessions since ${SINCE} without an application id (tests/probes, excluded): ${unmatched.length}, $${unmatched.reduce((a, s) => a + usd(s), 0).toFixed(4)}`);
