// Builds the public Aplyvio website for MAIN with the launch feature flags, and checks the result.
//
//   node scripts/production/build-site.mjs                 → out/                (what `firebase deploy` uploads)
//   node scripts/production/build-site.mjs out-production  → out-production/     (verification only, never deployed)
//   add --google only after Google is enabled in MAIN's Supabase Auth providers (shows "Continue with Google" with an
//     early-access note while the Google app is in Testing); use --google-public once the Google app is published
//   add --without-resume-prefill while MAIN lacks migration 0007 + the resume-prefill function (Fill from Resume hidden)
//
// Reads a separate ignored PUBLIC settings file, never .env.local. Stages env-free source before Turbopack runs.
// --target test --public-env <file> selects TEST; --one-click-apply enables the owner-gated feature.
// Flags: Fill from Resume ON; "Apply with Aplyvio" ON with NO Auto-Apply backend URL, so every listing gets the honest
// employer hand-off + saved-answer kit and no cloud browser can be reached from the public site.
// Prints no keys. Does not deploy.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCTION_REF, TEST_REF } from '../supabase-test/test-db.mjs';
import { publicBuildSettings, stageBuild } from './build-isolation.mjs';

const args = process.argv.slice(2);
const valueAfter = flag => args.includes(flag) ? args[args.indexOf(flag)+1] : undefined;
const target=valueAfter('--target')??'main';
if(!['main','test'].includes(target))throw Error('Use --target main|test.');
const oneClick=args.includes('--one-click-apply');
const voice=args.includes('--voice-onboarding');
const voiceUsers=(valueAfter('--voice-users')??'').split(',').map(v=>v.trim().toLowerCase()).filter(v=>/^[0-9a-f-]{36}$/.test(v)).join(',');
const publicFile=valueAfter('--public-env')??(target==='test'?'.env.frontend-test.local':'.env.production-public.local');
const withoutResume = args.includes('--without-resume-prefill'), googlePublic = args.includes('--google-public'), google = googlePublic || args.includes('--google');
const dir = args.find((a,i) => !a.startsWith('--')&&!['--target','--public-env','--voice-users'].includes(args[i-1])) ?? 'out';
if (!/^out(-[a-z0-9-]+)?$/.test(dir)) { console.error('Output folder must be out or out-<name>.'); process.exit(1); }
const fail = message => { console.error(`STOPPED: ${message}`); process.exit(1); };
if(target==='test'&&dir==='out')fail('TEST builds must use a separate out-<name> output.');

// Never publish reviewed legal pages that still contain "[...]" placeholders.
const legal = readFileSync('src/lib/legal.ts', 'utf8');
if(oneClick&&target==='main'&&!/^\s*oneClickReviewed:\s*true,/m.test(legal))fail('One-click policy wording needs separate owner approval.');
if(oneClick&&target==='main'&&!/^\s*oneClickGoogleProfileReviewed:\s*true,/m.test(legal))fail('The Google-derived profile disclosure clarification needs owner approval.');
if (/^\s*reviewed:\s*true,/m.test(legal) && /:\s*"\[[^\]]+\]"/.test(legal)) fail('src/lib/legal.ts is marked reviewed but still has "[...]" placeholders.');
const env=await publicBuildSettings(publicFile,target);
console.log(`Legal pages: ${/^\s*reviewed:\s*true,/m.test(legal) ? 'reviewed (linked in footer and sign-up)' : 'draft (not linked, hidden from search engines)'}.`);
const buildEnv = { ...process.env,...env, NEXT_PUBLIC_VOICE_ONBOARDING_ENABLED:voice?'true':'false', NEXT_PUBLIC_VOICE_ALLOWED_USER_IDS:voiceUsers, NEXT_PUBLIC_ONE_CLICK_APPLY_ENABLED:oneClick?'true':'false',NEXT_PUBLIC_RESUME_PREFILL_ENABLED: withoutResume ? 'false' : 'true', NEXT_PUBLIC_AUTO_APPLY_ENABLED: 'true', NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: google ? 'true' : 'false', NEXT_PUBLIC_GOOGLE_AUTH_LIMITED: google && !googlePublic ? 'true' : 'false' };
for(const key of Object.keys(buildEnv))if(/SECRET|TOKEN|PASSWORD|DATABASE_URL|SERVICE_ROLE|OPENAI_API_KEY|BROWSER_USE_API_KEY/.test(key))delete buildEnv[key];
delete buildEnv.NEXT_PUBLIC_AUTO_APPLY_API_URL;
if (dir === 'out') delete buildEnv.APLYVIO_BUILD_DIR; else buildEnv.APLYVIO_BUILD_DIR = dir;
console.log(`Building ${target.toUpperCase()} into ${dir}/ (Fill from Resume ${withoutResume ? 'OFF' : 'on'}; Google sign-in ${google ? (googlePublic ? 'on (public)' : 'on (early-access note)') : 'off'})…`);
console.log(`Target: ${target.toUpperCase()}; one-click ${oneClick?'ON (backend checks access)':'off'}; isolated build does not load production env files.`);
const staged=stageBuild();
try{
staged.pinFixture(target==='test'?TEST_REF:PRODUCTION_REF);
const build = spawnSync(process.execPath, [join(process.cwd(),'node_modules/next/dist/bin/next'), 'build'], { cwd:staged.stage,env: buildEnv, stdio: 'inherit' });
if (build.status !== 0) throw Error('next build failed.');

const check = spawnSync('node', ['scripts/check-export.mjs', dir], { cwd:staged.stage,stdio: 'inherit' });
if (check.status !== 0) throw Error('static export check failed.');
verifyProject(join(staged.stage,dir));
staged.copyOutput(dir);
}finally{staged.close();}
console.log(`OK: ${dir}/ uses ${target.toUpperCase()} public settings and the launch flags, with no wrong-project app references.`);
function verifyProject(dir){
const files = []; const walk = d => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else files.push(f); } }; walk(dir);
const containing = needle => files.filter(f => /\.(html|js|txt)$/.test(f) && readFileSync(f, 'utf8').includes(needle)).length;
const problems = [];
if (!containing(target==='test'?TEST_REF:PRODUCTION_REF)) problems.push('the build does not reference the selected project');
if (containing(target==='test'?PRODUCTION_REF:TEST_REF)) problems.push('the build references the wrong project');
if(target==='main')for (const local of ['localhost:8788', 'localhost:3100', '127.0.0.1:8788']) if (containing(local)) problems.push(`the build references ${local}`);
if (problems.length) throw Error(problems.join('; '));
}
