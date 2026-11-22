// Runs the local website against the Applyra TEST project, without touching .env.local (MAIN).
//
//   node scripts/supabase-test/dev-test-frontend.mjs            start on http://localhost:3100
//   node scripts/supabase-test/dev-test-frontend.mjs --check    validate the configuration only
//   node scripts/supabase-test/dev-test-frontend.mjs --verify   start, confirm the page uses TEST (not MAIN), stop
//
// Settings come from the Git-ignored .env.frontend-test.local and are passed as process environment,
// which Next.js reads before .env.local. They exist only for this process: "npm run dev" and
// "npm run build" keep using .env.local. Refuses to start unless everything points at TEST.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readEnvFile, refOf, TEST_REF, PRODUCTION_REF } from './test-db.mjs';

const PORT = 3100;
const mode = process.argv.includes('--check') ? 'check' : process.argv.includes('--verify') ? 'verify' : 'run';
const fail = message => { console.error(`STOPPED: ${message}`); process.exit(1); };

const env = await readEnvFile('.env.frontend-test.local');
if (!env) fail('.env.frontend-test.local was not found.');
// NEXT_PUBLIC_RESUME_PREFILL_ENABLED (optional) shows "Fill from resume" on the TEST website only. Parsing itself
// stays decided by the TEST Edge Function's own settings (RESUME_PARSING_ENABLED, allowed origins, OpenAI key).
const allowed = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_AUTO_APPLY_API_URL', 'NEXT_PUBLIC_AUTO_APPLY_ENABLED', 'NEXT_PUBLIC_RESUME_PREFILL_ENABLED', 'NEXT_PUBLIC_GOOGLE_AUTH_ENABLED', 'NEXT_PUBLIC_ONE_CLICK_APPLY_ENABLED', 'NEXT_PUBLIC_VOICE_ONBOARDING_ENABLED', 'NEXT_PUBLIC_VOICE_ALLOWED_USER_IDS'];
if (Object.keys(env).some(k => !allowed.includes(k))) fail('the TEST website file may only contain the allowed public settings.');
if (env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED !== undefined && !['true', 'false'].includes(env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED)) fail('NEXT_PUBLIC_RESUME_PREFILL_ENABLED must be "true" or "false".');
if (refOf(env.NEXT_PUBLIC_SUPABASE_URL) !== TEST_REF) fail('NEXT_PUBLIC_SUPABASE_URL is not the Applyra TEST project.');
if (Object.values(env).some(v => v.includes(PRODUCTION_REF))) fail('a setting references the MAIN project.');
const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
let publicKey = key.startsWith('sb_publishable_');
if (!publicKey) { try { const c = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()); publicKey = c.role === 'anon' && c.ref === TEST_REF; } catch { /* not a JWT */ } }
if (!publicKey) fail('the key is not a public (publishable/anon) TEST key.');
if (!/^http:\/\/localhost:\d+$/.test(env.NEXT_PUBLIC_AUTO_APPLY_API_URL ?? '')) fail('the auto-apply backend URL must be the local backend (http://localhost:<port>).');
if (env.NEXT_PUBLIC_AUTO_APPLY_ENABLED !== 'true') fail('NEXT_PUBLIC_AUTO_APPLY_ENABLED must be "true" for the local TEST website.');
const main = await readEnvFile('.env.local');
console.log(`TEST website configuration is valid: Supabase ${TEST_REF}, backend ${env.NEXT_PUBLIC_AUTO_APPLY_API_URL}, beta enabled for this process only` +
  `; Fill from resume ${env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED === 'true' ? 'shown' : 'hidden'}.`);
console.log(`.env.local is untouched and points at ${refOf(main?.NEXT_PUBLIC_SUPABASE_URL) === PRODUCTION_REF ? 'MAIN' : 'another project'}; it has ${Object.keys(main ?? {}).some(k => /AUTO_APPLY/.test(k)) ? 'AUTO-APPLY SETTINGS (unexpected)' : 'no auto-apply settings'}.`);
if (mode === 'check') process.exit(0);

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, 'dev', '-p', String(PORT)], { cwd: fileURLToPath(new URL('../../', import.meta.url)),
  env: { ...process.env, ...env }, stdio: mode === 'verify' ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
if (mode === 'run') { child.on('exit', code => process.exit(code ?? 0)); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s)); }

if (mode === 'verify') {
  let output = ''; child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
  const stop = code => { child.kill('SIGTERM'); setTimeout(() => process.exit(code), 500); };
  const base = `http://localhost:${PORT}`;
  try {
    let html = null;
    for (let i = 0; i < 90 && html === null; i++) {
      await new Promise(r => setTimeout(r, 1000));
      if (child.exitCode !== null) { console.error('The dev server exited early. Another "next dev" may be running in this folder.\n' + output.split('\n').slice(-6).join('\n')); process.exit(1); }
      html = await fetch(`${base}/login`, { signal: AbortSignal.timeout(20000) }).then(r => (r.ok ? r.text() : null)).catch(() => null);
    }
    if (html === null) { console.error('The dev server did not answer in time.'); stop(1); }
    const scripts = [...new Set([...html.matchAll(/src="(\/_next\/[^"]+\.js[^"]*)"/g)].map(m => m[1]))];
    let seenTest = html.includes(TEST_REF), seenMain = html.includes(PRODUCTION_REF), flag = false;
    for (const src of scripts) {
      const js = await fetch(base + src, { signal: AbortSignal.timeout(30000) }).then(r => r.text()).catch(() => '');
      seenTest ||= js.includes(TEST_REF); seenMain ||= js.includes(PRODUCTION_REF);
      flag ||= /NEXT_PUBLIC_AUTO_APPLY_ENABLED["']?\s*[:,]\s*["']true["']/.test(js);
    }
    console.log(`Checked the login page and ${scripts.length} scripts served by the TEST dev server:`);
    console.log(`  TEST project present: ${seenTest}`);
    console.log(`  MAIN project present: ${seenMain}`);
    console.log(`  beta flag set to true in the served code: ${flag}`);
    stop(seenTest && !seenMain ? 0 : 1);
  } catch (e) { console.error(`Verification failed: ${e.message}`); stop(1); }
}
