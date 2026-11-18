// Server-side safety net for one-click apply: every 30 seconds Postgres (pg_cron + pg_net) calls the backend's
// /apply/tick, which restarts stalled or waiting applications and closes idle browsers, even if no student has
// Aplyvio open. The worker secret is read from a 600-permission file and stored in Supabase Vault; it is never printed.
//
//   node scripts/production/one-click-cron.mjs --target test|main --secret-file <path> [--remove]
import { readFileSync, statSync } from 'node:fs';
import pg from 'pg';
import { readEnvFile, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';

const TARGET = process.argv[process.argv.indexOf('--target') + 1];
if (!['test', 'main'].includes(TARGET)) { console.error('Use --target test|main'); process.exit(1); }
const REF = TARGET === 'main' ? PRODUCTION_REF : TEST_REF;
const raw = (await readEnvFile(TARGET === 'main' ? '.env.supabase-main-admin.local' : '.env.supabase-test-admin.local'))?.[TARGET === 'main' ? 'MAIN_DATABASE_URL' : 'TEST_DATABASE_URL'];
let targetOk=false;
try{const u=new URL(raw),name=decodeURIComponent(u.username);targetOk=(u.hostname===`db.${REF}.supabase.co`||(/\.pooler\.supabase\.com$/.test(u.hostname)&&name===`postgres.${REF}`))&&!raw.includes(TARGET==='main'?TEST_REF:PRODUCTION_REF);}catch{}
if (!targetOk) { console.error('Database URL missing or not the expected project.'); process.exit(1); }
const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, application_name: 'aplyvio-one-click-cron' });
await client.connect();
const q = async (sql, params) => (await client.query(sql, params)).rows;
try {
  if (process.argv.includes('--remove')) {
    await q(`select cron.unschedule('aplyvio-apply-tick') where exists (select 1 from cron.job where jobname = 'aplyvio-apply-tick')`);
    console.log('tick schedule removed'); process.exit(0);
  }
  const file = process.argv[process.argv.indexOf('--secret-file') + 1];
  if ((statSync(file).mode & 0o077) !== 0) { console.error('secret file must be chmod 600'); process.exit(1); }
  const secret = readFileSync(file, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) { console.error('unexpected secret format'); process.exit(1); }
  await q('create extension if not exists pg_cron');
  await q('create extension if not exists pg_net');
  const existing = await q(`select id from vault.secrets where name = 'apply_worker_secret'`);
  if (existing.length) await q('select vault.update_secret($1, $2)', [existing[0].id, secret]);
  else await q(`select vault.create_secret($1, 'apply_worker_secret', 'One-click apply: backend worker secret for /apply/tick')`, [secret]);
  const url = `https://${REF}.supabase.co/functions/v1/apply/tick`;
  await q(`select cron.unschedule('aplyvio-apply-tick') where exists (select 1 from cron.job where jobname = 'aplyvio-apply-tick')`);
  await q(`select cron.schedule('aplyvio-apply-tick', '30 seconds', $$
    select net.http_post(url := '${url}',
      headers := jsonb_build_object('content-type', 'application/json', 'x-apply-worker',
        (select decrypted_secret from vault.decrypted_secrets where name = 'apply_worker_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 10000) $$)`);
  const [job] = await q(`select schedule, active from cron.job where jobname = 'aplyvio-apply-tick'`);
  console.log(`tick scheduled on ${TARGET.toUpperCase()}: every ${job.schedule}, active=${job.active}`);
} finally { await client.end(); }
