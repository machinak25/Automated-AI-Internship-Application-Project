// Free, READ-ONLY production health check (no browser, no paid service, no writes).
//
//   node scripts/production/health-check.mjs                 # checks https://aplyvio.com
//   node scripts/production/health-check.mjs https://applyra-8a15d.web.app
//
// Exit code 1 when something needs attention, so it can run from cron / a scheduled job. Checks:
//   1. the website answers and shows the Aplyvio brand;
//   2. the public catalog is non-empty and not collapsing (alert below MIN_LISTINGS);
//   3. imports are fresh: the newest listing check is under 30 h old (the pipeline refreshes boards about daily);
//   4. the résumé function is deployed and refuses unsigned requests (401), and refuses foreign sites (403).
// For sign-up, extraction and OpenAI-spend signals, see the log commands at the end of the output.
import { readEnvFile, refOf, PRODUCTION_REF } from '../supabase-test/test-db.mjs';

const SITE = (process.argv[2] ?? 'https://aplyvio.com').replace(/\/$/, '');
const MIN_LISTINGS = Number(process.env.APLYVIO_MIN_LISTINGS ?? 1000);
const env = await readEnvFile('.env.local');
if (refOf(env?.NEXT_PUBLIC_SUPABASE_URL) !== PRODUCTION_REF) { console.error('.env.local must point at MAIN.'); process.exit(1); }
const api = env.NEXT_PUBLIC_SUPABASE_URL, headers = { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'}  ${name} — ${detail}`); };
const timed = async (url, init = {}) => { const t = Date.now(); try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) }); return { r, ms: Date.now() - t }; } catch (e) { return { r: null, ms: Date.now() - t, e }; } };

const home = await timed(`${SITE}/`);
const html = home.r ? await home.r.text() : '';
check('website', home.r?.status === 200 && /Aplyvio/.test(html), home.r ? `HTTP ${home.r.status} in ${home.ms} ms` : `unreachable (${home.e?.name})`);
const count = await timed(`${api}/rest/v1/internships?select=id&is_active=eq.true&is_approved=eq.true&limit=1`, { headers: { ...headers, Prefer: 'count=exact' } });
const total = Number(count.r?.headers.get('content-range')?.split('/')[1] ?? NaN);
check('public listings', total >= MIN_LISTINGS, Number.isFinite(total) ? `${total} visible (alert below ${MIN_LISTINGS})` : 'could not read');
const fresh = await timed(`${api}/rest/v1/internships?select=last_verified_at&is_active=eq.true&is_approved=eq.true&order=last_verified_at.desc&limit=1`, { headers });
const newest = fresh.r ? (await fresh.r.json())?.[0]?.last_verified_at : null;
const ageH = newest ? (Date.now() - Date.parse(newest)) / 3.6e6 : Infinity;
check('import freshness', ageH < 30, newest ? `newest check ${ageH.toFixed(1)} h ago` : 'no data');
const probe = async origin => (await timed(`${api}/functions/v1/resume-prefill`, { method: 'POST', body: '{}', headers: { ...headers, 'Content-Type': 'application/json', Origin: origin } })).r?.status;
const own = await probe(new URL(SITE).origin), foreign = await probe('https://example.invalid');
check('résumé function', own === 401 && foreign === 403, `site origin → ${own}, foreign origin → ${foreign} (expected 401 / 403)`);

console.log(`\n${results.filter(Boolean).length}/${results.length} healthy.
Logs (free, read-only):
  sign-up/login errors:   npx -y supabase@3.2.0 logs --remote=${PRODUCTION_REF} --service auth --level error --since 24h
  extraction failures:    npx -y supabase@3.2.0 logs --remote=${PRODUCTION_REF} --search openai_request_failed --since 24h
  OpenAI usage and cost:  npx -y supabase@3.2.0 logs --remote=${PRODUCTION_REF} --search openai_usage --since 24h --output-format json
  import runs:            GitHub → Actions → automated-internships (hourly)`);
process.exit(results.every(Boolean) ? 0 : 1);
