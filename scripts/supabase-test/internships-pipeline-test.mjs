// Runs the EXISTING internship pipeline (scripts/internships/pipeline.mjs) against the Aplyvio TEST project ONLY.
//
//   node scripts/supabase-test/internships-pipeline-test.mjs status
//   node scripts/supabase-test/internships-pipeline-test.mjs configure --write --config config/internship-pipeline.json
//   node scripts/supabase-test/internships-pipeline-test.mjs resume --write --imports --publishing --reason "TEST demo data"
//   node scripts/supabase-test/internships-pipeline-test.mjs run --write --source-limit 1 --board-limit 40
//
// Same commands, policies and SQL entry point as the scheduled MAIN worker; only the transport differs: instead of a
// service-role HTTP key (TEST has none locally) it uses the guarded TEST database connection (connectTest: TEST host,
// MAIN ref refused, private TEST marker required) and calls ONLY public.internship_pipeline_v2 / internship_pipeline
// as service_role. Listings come straight from employers' public Greenhouse / Lever / Ashby boards; nothing is copied
// from MAIN, and MAIN is never contacted. Never prints credentials.
import { connectTest } from './test-db.mjs';
import { main, PIPELINE_RPC, LEGACY_PIPELINE_RPC } from '../internships/pipeline.mjs';

const ALLOWED = new Set([PIPELINE_RPC, LEGACY_PIPELINE_RPC]);
let db;
const createClient = async () => {
  db ??= await connectTest();
  await db.client.query("set statement_timeout = '120s'");
  return {
    async rpc(name, args) {
      if (!ALLOWED.has(name)) return { data: null, error: { message: 'rpc not allowed by the TEST adapter' } };
      try {
        await db.client.query('set role service_role');
        const { rows } = await db.client.query(`select public.${name}($1, $2::jsonb) as r`, [args?.p_action, JSON.stringify(args?.p_payload ?? {})]);
        return { data: rows[0].r, error: null };
      } catch (e) {
        return { data: null, error: { message: String(e.message).slice(0, 300), code: e.code } };
      } finally { await db.client.query('reset role').catch(() => {}); }
    },
  };
};
let code = 1;
try { code = await main({ args: process.argv.slice(2), env: {}, createClient }); }
finally { if (db) await db.end(); }
process.exit(code ?? 0);
