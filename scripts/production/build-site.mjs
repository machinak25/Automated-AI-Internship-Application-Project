// Builds the public Aplyvio website for MAIN with the launch feature flags, and checks the result.
//
//   node scripts/production/build-site.mjs                 → out/                (what `firebase deploy` uploads)
//   node scripts/production/build-site.mjs out-production  → out-production/     (verification only, never deployed)
//   add --google only after Google is enabled in MAIN's Supabase Auth providers (shows "Continue with Google" with an
//     early-access note while the Google app is in Testing); use --google-public once the Google app is published
//   add --without-resume-prefill while MAIN lacks migration 0007 + the resume-prefill function (Fill from Resume hidden)
//
// Reads ONLY the public NEXT_PUBLIC_* settings in .env.local (MAIN) and refuses anything that is not MAIN.
// Flags: Fill from Resume ON; "Apply with Aplyvio" ON with NO Auto-Apply backend URL, so every listing gets the honest
// employer hand-off + saved-answer kit and no cloud browser can be reached from the public site.
// Prints no keys. Does not deploy.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readEnvFile, refOf, PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';

const args = process.argv.slice(2);
const withoutResume = args.includes('--without-resume-prefill'), googlePublic = args.includes('--google-public'), google = googlePublic || args.includes('--google');
const dir = args.find(a => !a.startsWith('--')) ?? 'out';
if (!/^out(-[a-z0-9-]+)?$/.test(dir)) { console.error('Output folder must be out or out-<name>.'); process.exit(1); }
const env = await readEnvFile('.env.local');
const fail = message => { console.error(`STOPPED: ${message}`); process.exit(1); };
if (!env) fail('.env.local is missing.');
if (refOf(env.NEXT_PUBLIC_SUPABASE_URL) !== PRODUCTION_REF) fail('.env.local does not point at the MAIN project.');
if (!env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) fail('.env.local has no public Supabase key.');
const extra = Object.keys(env).filter(k => !k.startsWith('NEXT_PUBLIC_'));
if (extra.length) fail(`.env.local contains non-public settings (${extra.join(', ')}); a static site must only use NEXT_PUBLIC_* values.`);

// Never publish reviewed legal pages that still contain "[...]" placeholders.
const legal = readFileSync('src/lib/legal.ts', 'utf8');
if (/^\s*reviewed:\s*true,/m.test(legal) && /:\s*"\[[^\]]+\]"/.test(legal)) fail('src/lib/legal.ts is marked reviewed but still has "[...]" placeholders.');
console.log(`Legal pages: ${/^\s*reviewed:\s*true,/m.test(legal) ? 'reviewed (linked in footer and sign-up)' : 'draft (not linked, hidden from search engines)'}.`);
const buildEnv = { ...process.env, NEXT_PUBLIC_RESUME_PREFILL_ENABLED: withoutResume ? 'false' : 'true', NEXT_PUBLIC_AUTO_APPLY_ENABLED: 'true', NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: google ? 'true' : 'false', NEXT_PUBLIC_GOOGLE_AUTH_LIMITED: google && !googlePublic ? 'true' : 'false' };
delete buildEnv.NEXT_PUBLIC_AUTO_APPLY_API_URL;
if (dir === 'out') delete buildEnv.APLYVIO_BUILD_DIR; else buildEnv.APLYVIO_BUILD_DIR = dir;
console.log(`Building the MAIN website into ${dir}/ (Fill from Resume ${withoutResume ? 'OFF' : 'on'}; Google sign-in ${google ? (googlePublic ? 'on (public)' : 'on (early-access note)') : 'off'}; Apply with Aplyvio hand-off; no Auto-Apply backend)…`);
const build = spawnSync('npx', ['next', 'build'], { env: buildEnv, stdio: 'inherit' });
if (build.status !== 0) fail('next build failed.');

const check = spawnSync('node', ['scripts/check-export.mjs', dir], { stdio: 'inherit' });
if (check.status !== 0) fail('static export check failed.');
const files = []; const walk = d => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else files.push(f); } }; walk(dir);
const containing = needle => files.filter(f => /\.(html|js|txt)$/.test(f) && readFileSync(f, 'utf8').includes(needle)).length;
const problems = [];
if (!containing(PRODUCTION_REF)) problems.push('the build does not reference MAIN');
if (containing(TEST_REF)) problems.push('the build references the TEST project');
for (const local of ['localhost:8788', 'localhost:3100', '127.0.0.1:8788']) if (containing(local)) problems.push(`the build references ${local}`);
if (problems.length) fail(problems.join('; '));
console.log(`OK: ${dir}/ is a MAIN build with the launch flags; no TEST or local backend references.`);
