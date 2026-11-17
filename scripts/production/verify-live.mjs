// READ-ONLY check of a deployed (or locally served) MAIN website, as an anonymous visitor.
//
//   node scripts/production/verify-live.mjs https://applyra-8a15d.web.app
//   node scripts/production/verify-live.mjs http://localhost:3200          (a served out-production/ build)
//
// Every request to Supabase other than GET/HEAD/OPTIONS is blocked in the browser, so this cannot create accounts,
// save listings or write anything. It also probes the resume-prefill function WITHOUT signing in (no AI call is
// possible: the function refuses before reading any file). Exit code 1 if any check fails.
import { chromium } from 'playwright-core';
import { readEnvFile, refOf, PRODUCTION_REF } from '../supabase-test/test-db.mjs';

const BASE = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('Usage: node scripts/production/verify-live.mjs <site URL>'); process.exit(1); }
const env = await readEnvFile('.env.local');
if (refOf(env?.NEXT_PUBLIC_SUPABASE_URL) !== PRODUCTION_REF) { console.error('.env.local must point at MAIN for the function probe.'); process.exit(1); }
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` — ${detail}` : ''}`); };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const projects = new Set(); let blocked = 0;
await page.context().route('**/*', route => {
  const u = new URL(route.request().url());
  if (u.host.endsWith('.supabase.co')) { projects.add(u.host.split('.')[0]); if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) { blocked++; return route.abort(); } }
  return route.continue();
});
const text = () => page.locator('body').innerText();
const total = async () => Number(((await text()).match(/([\d,]+)\s+opportunit/i)?.[1] ?? '0').replace(/,/g, ''));
try {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  check('landing page shows the Aplyvio brand', /Aplyvio/.test(await text()) && !/Applyra/.test(await text()));
  await page.goto(`${BASE}/internships`, { waitUntil: 'networkidle' }); await page.waitForTimeout(2000);
  const all = await total();
  check('Explore lists the real catalog', all > 1000, `${all} opportunities`);
  check('cards show "Apply with Aplyvio"', await page.getByRole('link', { name: 'Apply with Aplyvio', exact: true }).count() > 0);
  await page.goto(`${BASE}/internships?type=co-op`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
  const coops = await total(); check('internship/co-op filter works', coops > 0 && coops < all, `${coops} co-ops`);
  await page.goto(`${BASE}/internships?q=software`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
  const search = await total(); check('keyword search works', search > 0 && search < all, `${search} for "software"`);
  await page.goto(`${BASE}/login?mode=signup`, { waitUntil: 'networkidle' });
  check('account creation page renders', /Create your account/.test(await text()));
  check('website talks only to MAIN', [...projects].every(p => p === PRODUCTION_REF), [...projects].map(p => p.slice(0, 4) + '…').join(', '));
  check('no write was attempted', blocked === 0, `${blocked} blocked`);
} catch (e) { check('walkthrough completed', false, String(e.message).slice(0, 200)); }
finally { await browser.close(); }

const origin = new URL(BASE).origin;
const probe = async from => fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/resume-prefill`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(20000),
  headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', Origin: from } });
const own = await probe(origin);
check('resume-prefill is deployed and configured for this site', own.status === 401, `HTTP ${own.status} from ${origin} (401 = configured, asks for sign-in)`);
const foreign = await probe('https://example.invalid');
check('resume-prefill refuses other websites', foreign.status === 403, `HTTP ${foreign.status}`);
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
