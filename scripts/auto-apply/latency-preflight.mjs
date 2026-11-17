// FREE only: no browser-create method, paid execution path, application writes or MAIN access.
import { readFile, stat, chmod, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TEST = 'fuhcepacsnnqfovlhkof', MAIN = 'hkwrkcaktrfwistwdclo';
const studentId = 'd0000000-0000-4000-8000-00000000000d';
const checks = [], fingerprints = {};
const report = { checkedAt: new Date().toISOString(), scope: 'FREE preflight; TEST auth and read-only beta RPC; read-only provider account check',
  browserCreateRequests: 0, paidCalls: 0, applicationWrites: 0, mainRequests: 0, checks, fingerprints };
const check = (ok, name) => { checks.push({ name, passed: Boolean(ok) }); if (!ok) throw Error(name); };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function env(name) {
  const text = await readFile(root + name, 'utf8');
  return Object.fromEntries(text.split(/\r?\n/).flatMap(line => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    return m ? [[m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]] : [];
  }));
}
async function request(url, init = {}) {
  const u = new URL(url);
  check(u.origin === `https://${TEST}.supabase.co` || url === 'https://api.browser-use.com/api/v2/billing/account', 'outbound request is on preflight allowlist');
  const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20000) });
  check(response.ok, `preflight endpoint returned HTTP success (${u.pathname})`);
  return response.json(); // Never print raw responses or exception bodies.
}
async function scan(dir) {
  let test = false, main = false, count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) { const s = await scan(path); test ||= s.test; main ||= s.main; count += s.count; }
    else if (/\.(js|html|json|txt)$/.test(entry.name)) {
      const bytes = await readFile(path); test ||= bytes.includes(TEST); main ||= bytes.includes(MAIN); count++;
    }
  }
  return { test, main, count };
}

try {
  const files = ['.env.browser.local', '.env.frontend-test.local', '.env.auto-apply.local', '.env.supabase-test-synthetic.local'];
  for (const file of files) {
    check(execFileSync('git', ['check-ignore', '--', file], { cwd: root, encoding: 'utf8' }).trim() === file, `${file} is Git-ignored`);
    check(execFileSync('git', ['ls-files', '--', file], { cwd: root, encoding: 'utf8' }).trim() === '', `${file} is not tracked`);
    // Harden the cloud-key file without changing its contents.
    if (file === '.env.browser.local') await chmod(root + file, 0o600);
    check(((await stat(root + file)).mode & 0o077) === 0, `${file} has owner-only permissions`);
  }
  const originalMainHash = hash(await readFile(root + '.env.local')); // Hash only: never parse MAIN credentials.
  const frontend = await env('.env.frontend-test.local'), backend = await env('.env.auto-apply.local');
  const synthetic = await env('.env.supabase-test-synthetic.local'), cloud = await env('.env.browser.local');
  const origin = `https://${TEST}.supabase.co`;
  check(frontend.NEXT_PUBLIC_SUPABASE_URL === origin && backend.SUPABASE_URL === origin, 'frontend and backend pinned to TEST');
  check(Object.keys(frontend).every(k => ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_AUTO_APPLY_API_URL', 'NEXT_PUBLIC_AUTO_APPLY_ENABLED'].includes(k)), 'frontend config contains only expected public settings');
  check(!JSON.stringify(frontend).includes(MAIN), 'frontend has no MAIN reference');
  check(backend.AUTO_APPLY_SUPABASE_PROJECT_REF === TEST && backend.AUTO_APPLY_FORBIDDEN_PROJECT_REFS?.includes(MAIN), 'backend TEST pin and MAIN denylist present');
  check(backend.AUTO_APPLY_ALLOW_LIVE === 'false', 'normal TEST backend live access remains disabled');
  const placeholder = v => !v || /^(disabled|test|placeholder|not-configured|replace|your[-_])/i.test(v);
  check(placeholder(backend.OPENAI_API_KEY) && placeholder(backend.BROWSER_USE_API_KEY), 'normal TEST backend paid credentials disabled');
  check(/^http:\/\/localhost:\d+$/.test(frontend.NEXT_PUBLIC_AUTO_APPLY_API_URL ?? ''), 'frontend API is localhost only');
  const publicKey = frontend.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let publicOnly = publicKey?.startsWith('sb_publishable_');
  if (!publicOnly) { try { const p = JSON.parse(Buffer.from(publicKey.split('.')[1], 'base64url')); publicOnly = p.role === 'anon' && p.ref === TEST; } catch { /* fail below */ } }
  check(publicOnly, 'authentication uses publishable/anon key');
  check(Boolean(synthetic.TEST_SYNTHETIC_STUDENT_EMAIL && synthetic.TEST_SYNTHETIC_STUDENT_PASSWORD), 'synthetic TEST login configured');
  const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
  const auth = await request(`${origin}/auth/v1/token?grant_type=password`, { method: 'POST', headers,
    body: JSON.stringify({ email: synthetic.TEST_SYNTHETIC_STUDENT_EMAIL, password: synthetic.TEST_SYNTHETIC_STUDENT_PASSWORD }) });
  check(auth.user?.id === studentId && Boolean(auth.user?.email_confirmed_at), 'verified synthetic TEST student authenticated');
  const own = await request(`${origin}/auth/v1/user`, { headers: { ...headers, Authorization: `Bearer ${auth.access_token}` } });
  check(own.id === studentId, 'TEST server independently verified authenticated user');
  let adminIsTest = false;
  try {
    const claims = JSON.parse(Buffer.from(backend.SUPABASE_SERVICE_ROLE_KEY.split('.')[1], 'base64url'));
    adminIsTest = claims.ref === TEST && claims.role === 'service_role';
  } catch { /* New Supabase secret keys are opaque; validate only against the pinned TEST endpoint below. */ }
  const opaqueSecret = /^sb_secret_/.test(backend.SUPABASE_SERVICE_ROLE_KEY ?? '');
  check(adminIsTest || opaqueSecret, 'backend credential has TEST JWT claims or supported opaque secret-key format');
  const access = await request(`${origin}/rest/v1/rpc/auto_apply_beta_access`, { method: 'POST',
    headers: { apikey: backend.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${backend.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user: studentId }) });
  check(access === 'allowed', 'backend credential accepted by pinned TEST project; existing beta allowlist permits synthetic student (read-only RPC)');
  check(Boolean(cloud.BROWSER_USE_API_KEY) && !placeholder(cloud.BROWSER_USE_API_KEY), 'separate backend-only cloud credential configured');
  const account = await request('https://api.browser-use.com/api/v2/billing/account', { headers: { 'X-Browser-Use-API-Key': cloud.BROWSER_USE_API_KEY } });
  check(Number.isFinite(account.totalCreditsBalanceUsd) && account.totalCreditsBalanceUsd >= 0.05, 'cloud credential valid and credit covers proposed $0.05 budget');
  check(account.activeSessionCount === 0, 'provider reports no active sessions before pilot');
  const plan = JSON.parse(await readFile(root + 'config/live-browser-latency-pilot.json', 'utf8'));
  check(plan.paidExecutionApproved === false && plan.maxBrowserCreateAttempts === 1 && plan.maxMinutes === 8 && plan.proposedBudgetUsd === 0.05, 'unapproved plan limited to one attempt/eight minutes/$0.05 proposed budget');
  check(plan.viewerOrder.join(',') === 'native,embedded,native' && plan.oneViewerConnectionAtATime === true, 'same-session sequential A-B-A comparison specified');
  check(!plan.mainSupabaseAccess && !plan.employerAccess && !plan.aiCalls && !plan.submit && !plan.recording, 'plan forbids MAIN, employers, AI, submission and recording');
  const artifact = await scan(root + 'out');
  check(artifact.test && !artifact.main, 'current static artifact contains TEST and no MAIN reference');
  report.artifactFilesScanned = artifact.count;
  for (const file of ['config/live-browser-latency-pilot.json', 'docs/live-browser-latency.md', 'scripts/auto-apply/browser.mjs', 'scripts/auto-apply/latency-preflight.mjs', 'scripts/auto-apply/tests/cloud-latency-probe.html', 'scripts/auto-apply/tests/latency-pilot.test.mjs', 'src/components/auto-apply/live-browser-workspace.tsx']) fingerprints[file] = hash(await readFile(root + file));
  check(hash(await readFile(root + '.env.local')) === originalMainHash, 'production .env.local contents unchanged');
  report.productionEnvSha256 = originalMainHash;
  report.result = 'PASS — preparation only; paid runner is not authorized';
} catch {
  // Only our check labels are safe. Suppress provider bodies, identifiers and arbitrary exceptions.
  report.result = 'FAIL';
  report.failure = checks.at(-1)?.passed === false ? checks.at(-1).name : 'Preflight could not complete; no raw error logged';
  process.exitCode = 1;
}
await writeFile('/private/tmp/applyra-latency-preflight.json', JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
console.log(JSON.stringify(report, null, 2));
