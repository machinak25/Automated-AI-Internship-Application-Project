// Deploy and configure the resume-prefill Edge Function on MAIN. Nothing changes without --owner-approved.
//
//   node scripts/production/activate-resume-prefill-main.mjs                    PREFLIGHT (read-only)
//   node scripts/production/activate-resume-prefill-main.mjs --owner-approved    deploy + settings + probes
//
// Preflight (read-only): migrations 0007/0008/0011 visible in MAIN; OPENAI_API_KEY present in MAIN's Edge Function
// secrets (checked by NAME only; the value is never read or printed); function source unmodified since the last commit.
// Then, with approval: deploy with --project-ref MAIN (never the linked project, which is TEST), set the non-secret
// settings, and probe without signing in (401 from aplyvio.com, 403 from a foreign site). No AI call can happen.
import { execFileSync, spawnSync } from 'node:child_process';
import { readEnvFile, refOf, PRODUCTION_REF } from '../supabase-test/test-db.mjs';

const MAIN = PRODUCTION_REF, CLI = ['-y', 'supabase@3.2.0'];
const ORIGINS = 'https://aplyvio.com,https://www.aplyvio.com,https://applyra-8a15d.web.app,https://applyra-8a15d.firebaseapp.com';
const results = []; const check = (ok, label, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const stop = m => { console.error(`\nSTOPPED (nothing changed): ${m}`); process.exit(1); };
const env = await readEnvFile('.env.local');
if (refOf(env?.NEXT_PUBLIC_SUPABASE_URL) !== MAIN) stop('.env.local must point at MAIN.');
const api = env.NEXT_PUBLIC_SUPABASE_URL, headers = { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };

for (const t of ['resume_parse_jobs', 'resume_answer_sources', 'application_preferences']) {
  const r = await fetch(`${api}/rest/v1/${t}?select=*&limit=0`, { headers, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  check(j.code !== 'PGRST205', `MAIN has public.${t}`, j.code === 'PGRST205' ? 'missing: run scripts/production/main-migrations.mjs first' : `HTTP ${r.status}`);
}
const listed = spawnSync('npx', [...CLI, 'secrets', 'list', `--remote=${MAIN}`, '-o', 'json'], { encoding: 'utf8' });
let names = null; try { const j = JSON.parse(listed.stdout); names = (Array.isArray(j) ? j : j.secrets ?? []).map(s => s.name); } catch { /* unreadable */ }
check(names?.includes('OPENAI_API_KEY'), 'OPENAI_API_KEY is set in MAIN (name only)', names === null ? 'could not list secrets; run npx -y supabase@3.2.0 login'
  : names.includes('OPENAI_API_KEY') ? '' : 'not set yet: add it at https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/functions/secrets');
let clean = true; try { execFileSync('git', ['diff', '--quiet', 'HEAD', '--', 'supabase/functions']); } catch { clean = false; }
check(clean, 'function source is the committed, tested version');
if (!results.every(Boolean)) stop('a preflight check failed.');
if (!process.argv.includes('--owner-approved')) { console.log('\nPreflight passed. Deploy only after owner approval: --owner-approved'); process.exit(0); }

const run = (args, label) => {
  const r = spawnSync('npx', [...CLI, ...args, '--yes'], { encoding: 'utf8' });
  const out = (r.stdout + r.stderr).replace(/sk-[A-Za-z0-9_-]+/g, 'sk-…');
  if (r.status !== 0 || !out.includes(MAIN)) stop(`${label} failed or did not target MAIN: ${out.split('\n').slice(-3).join(' ')}`);
  check(true, label);
};
run(['functions', 'deploy', 'resume-prefill', '--project-ref', MAIN, '--no-verify-jwt', '--use-api', '--workdir', process.cwd()], 'deployed resume-prefill to MAIN');
run(['secrets', 'set', '--project-ref', MAIN, 'RESUME_PARSING_ENABLED=true', 'OPENAI_MODEL=gpt-6-luna', `RESUME_ALLOWED_ORIGINS=${ORIGINS}`], 'set RESUME_PARSING_ENABLED, OPENAI_MODEL, RESUME_ALLOWED_ORIGINS');
await new Promise(r => setTimeout(r, 15000)); // settings propagate to new function instances
const probe = async origin => (await fetch(`${api}/functions/v1/resume-prefill`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(20000),
  headers: { ...headers, 'Content-Type': 'application/json', Origin: origin } })).status;
for (const o of ['https://aplyvio.com', 'https://applyra-8a15d.web.app']) check(await probe(o) === 401, `function configured and reachable from ${o} (asks for sign-in)`);
check(await probe('https://example.invalid') === 403, 'function refuses other websites');
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
