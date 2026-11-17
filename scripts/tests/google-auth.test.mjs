// "Continue with Google": the real source files with a mocked Supabase client. No network, no Google, no accounts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const flush = () => new Promise(r => setImmediate(r));
const text = n => typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(text).join('') : n?.props ? text(n.props.children) : '';
const nodes = t => Array.isArray(t) ? t.flatMap(nodes) : t?.props ? [t, ...nodes(t.props.children)] : [];

function harness({ googleLimited = 'false', googleFlag = 'true', session = null, profile = null, profileError = null, oauthError = null, storage = {}, providerEnabled = true, settingsFail = false } = {}) {
  const h = { oauthCalls: [], saves: [], redirects: [], storage: { ...storage }, hooks: [], effects: [], location: { origin: 'https://aplyvio.com', pathname: '/auth/callback', search: '', hash: '' }, replaced: [] };
  let cursor = 0;
  const react = { ...require('react'),
    useState(initial) { const i = cursor++; if (!(i in h.hooks)) h.hooks[i] = typeof initial === 'function' ? initial() : initial; return [h.hooks[i], v => { h.hooks[i] = typeof v === 'function' ? v(h.hooks[i]) : v; }]; },
    useEffect(fn) { const i = cursor++; if (!h.effects[i]) { h.effects[i] = true; fn(); } } };
  const supabase = { auth: {
    signInWithOAuth: async args => { h.oauthCalls.push(args); return { error: oauthError ? { message: oauthError } : null }; },
    getSession: async () => ({ data: { session } }),
    initialize: async () => ({ error: h.initError ?? null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
  const sessionStorage = { getItem: k => h.storage[k] ?? null, setItem: (k, v) => { h.storage[k] = String(v); }, removeItem: k => { delete h.storage[k]; } };
  const window = { location: h.location, history: { replaceState: (_s, _t, url) => { h.replaced.push(url); h.location.hash = ''; h.location.search = ''; } } };
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file).exports;
    const mod = { exports: {} }; modules.set(file, mod);
    const dependency = spec => {
      if (spec === 'react') return react;
      if (spec === 'react/jsx-runtime') return require(spec);
      if (spec === 'next/navigation') return { useRouter: () => ({ replace: href => h.redirects.push(href) }) };
      if (spec === 'next/link') return 'a';
      if (spec === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (spec === '@supabase/supabase-js') return {};
      const target = spec.startsWith('@/') ? resolve(root, 'src', spec.slice(2)) : resolve(dirname(file), spec);
      if (target.endsWith('/supabase')) return { supabase };
      if (target.endsWith('/lib/profile')) return { fetchProfile: async () => ({ profile, error: profileError }), saveProfile: async (id, patch) => { h.saves.push({ id, patch }); return { profile: { ...patch }, error: null }; } };
      if (target.includes('/components/')) return new Proxy({}, { get: (_, k) => ({ Button: 'button', ButtonLink: 'a', Notice: 'aside', Field: 'input' })[k] ?? String(k) });
      return load(target + (target.endsWith('.ts') ? '' : '.ts'));
    };
    runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText,
      { module: mod, exports: mod.exports, require: dependency, process: { env: { NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: googleFlag, NEXT_PUBLIC_GOOGLE_AUTH_LIMITED: googleLimited, NEXT_PUBLIC_SUPABASE_URL: 'https://example-project.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-test-key' } }, window, sessionStorage, URL, URLSearchParams, AbortSignal,
        fetch: async () => { if (settingsFail) throw new Error('offline'); return { ok: true, json: async () => ({ external: { google: providerEnabled } }) }; } }, { filename: file });
    return mod.exports;
  }
  h.lib = load(resolve(root, 'src/lib/google-auth.ts'));
  h.render = (file, name, props = {}) => { const C = load(resolve(root, file))[name]; return () => { cursor = 0; return C(props); }; };
  return h;
}
const UUID = '33333333-3333-4333-8333-333333333333';

test('Google errors in the callback URL become clear messages; provider text is never echoed', () => {
  const { lib } = harness();
  assert.match(lib.oauthErrorFromUrl('?error=access_denied&error_description=User+denied', ''), /cancelled/);
  assert.match(lib.oauthErrorFromUrl('', '#error=server_error&error_code=bad_oauth_state&error_description=invalid+flow+state'), /expired/);
  assert.match(lib.oauthErrorFromUrl('?error=validation_failed&error_description=Unsupported+provider:+provider+is+not+enabled', ''), /isn't available yet/);
  const odd = lib.oauthErrorFromUrl('?error=x&error_description=<script>alert(1)</script>', '');
  assert.ok(!odd.includes('<script>'), 'raw provider text is not shown');
  assert.equal(lib.oauthErrorFromUrl('', '#access_token=abc&refresh_token=def'), null);
});

test('starting Google sign-in uses the exact callback URL and stores only an allow-listed destination', async () => {
  const h = harness();
  await h.lib.startGoogleSignIn(`/auto-apply?job=${UUID}`);
  assert.deepEqual(JSON.parse(JSON.stringify(h.oauthCalls[0])), { provider: 'google', options: { redirectTo: 'https://aplyvio.com/auth/callback', queryParams: { prompt: 'select_account' } } });
  assert.equal(h.storage['aplyvio.auth.next'], `/auto-apply?job=${UUID}`);
  for (const evil of ['https://evil.example/steal', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/dashboard?x=https://evil.example']) {
    const e = harness(); await e.lib.startGoogleSignIn(evil);
    assert.equal(e.storage['aplyvio.auth.next'], '/dashboard', evil);
  }
});

test('a tampered stored destination is rejected and the value is used once', () => {
  const h = harness({ storage: { 'aplyvio.auth.next': 'https://evil.example' } });
  assert.equal(h.lib.takeStoredNext(), '/dashboard');
  assert.equal(h.storage['aplyvio.auth.next'], undefined);
  const ok = harness({ storage: { 'aplyvio.auth.next': `/auto-apply?job=${UUID}` } });
  assert.equal(ok.lib.takeStoredNext(), `/auto-apply?job=${UUID}`);
});

test('a failed start (e.g. provider not enabled) reports a clear message', async () => {
  const h = harness({ oauthError: 'Unsupported provider: provider is not enabled' });
  await assert.rejects(h.lib.startGoogleSignIn(null), /isn't available yet/);
});

test('only name fields are taken from Google, trimmed and bounded', () => {
  const { lib } = harness();
  assert.deepEqual({ ...lib.profileFromGoogle({ user_metadata: { full_name: ' Ada  Lovelace ', given_name: 'Ada', family_name: 'Lovelace', picture: 'x', email: 'a@b.c' } }) },
    { full_name: 'Ada Lovelace', first_name: 'Ada', last_name: 'Lovelace' });
  assert.deepEqual({ ...lib.profileFromGoogle({ user_metadata: { name: 'Jordan Avery Lee' } }) }, { full_name: 'Jordan Avery Lee', first_name: 'Jordan Avery', last_name: 'Lee' });
  assert.equal(lib.profileFromGoogle({ user_metadata: {} }), null);
  assert.equal(lib.profileFromGoogle({ user_metadata: { full_name: 'x'.repeat(500) } }).full_name.length, 120);
});

const googleUser = { id: 'u1', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: { full_name: 'Ada Lovelace', given_name: 'Ada', family_name: 'Lovelace' }, identities: [{ provider: 'google' }] };
const emailUser = { id: 'u2', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [{ provider: 'email' }] };

test('callback: a new Google account gets only its name and goes to the stored destination (onboarding follows)', async () => {
  const h = harness({ session: { user: googleUser }, storage: { 'aplyvio.auth.next': `/auto-apply?job=${UUID}` } });
  h.render('src/components/auth/auth-callback.tsx', 'AuthCallback')(); await flush(); await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.saves)), [{ id: 'u1', patch: { full_name: 'Ada Lovelace', first_name: 'Ada', last_name: 'Lovelace', onboarding_step: 0 } }]);
  assert.deepEqual(h.redirects, [`/auto-apply?job=${UUID}`]);
});

test('callback: a returning account (existing profile) is never written, and email accounts are untouched', async () => {
  const returning = harness({ session: { user: googleUser }, profile: { full_name: 'Existing Student' } });
  returning.render('src/components/auth/auth-callback.tsx', 'AuthCallback')(); await flush(); await flush();
  assert.equal(returning.saves.length, 0); assert.deepEqual(returning.redirects, ['/dashboard']);
  const email = harness({ session: { user: emailUser } });
  email.render('src/components/auth/auth-callback.tsx', 'AuthCallback')(); await flush(); await flush();
  assert.equal(email.saves.length, 0); assert.deepEqual(email.redirects, ['/dashboard']);
  const unreadable = harness({ session: { user: googleUser }, profileError: { message: 'network' } });
  unreadable.render('src/components/auth/auth-callback.tsx', 'AuthCallback')(); await flush(); await flush();
  assert.equal(unreadable.saves.length, 0, 'a profile that could not be read is never overwritten');
});

test('callback: cancellation and expired links show a message, clear the URL and never redirect', async () => {
  const cancelled = harness(); cancelled.location.search = '?error=access_denied';
  const render = cancelled.render('src/components/auth/auth-callback.tsx', 'AuthCallback'); render(); await flush();
  assert.match(text(render()), /cancelled/); assert.deepEqual(cancelled.redirects, []); assert.deepEqual(cancelled.replaced, ['/auth/callback']);
  const expired = harness({ session: null });
  const r2 = expired.render('src/components/auth/auth-callback.tsx', 'AuthCallback'); r2(); await flush(); await flush();
  assert.match(text(r2()), /expired or was already used/); assert.deepEqual(expired.redirects, []);
  assert.ok(nodes(r2()).some(n => n.type === 'a' && n.props.href === '/login'), 'offers a way back to log in');
});

test('the Google button appears only when enabled, and starts Supabase OAuth', async () => {
  const off = harness({ googleFlag: 'false' });
  assert.ok(!text(off.render('src/components/auth/auth-form.tsx', 'AuthForm', { initialMode: 'signup' })()).includes('Continue with Google'));
  const on = harness();
  const render = on.render('src/components/auth/auth-form.tsx', 'AuthForm', { initialMode: 'signup', afterLogin: '/dashboard' });
  const google = nodes(render()).find(n => n.type === 'button' && text(n).includes('Continue with Google'));
  assert.ok(google, 'button shown on sign-up');
  await google.props.onClick(); await flush();
  assert.equal(on.oauthCalls.length, 1); assert.equal(on.oauthCalls[0].provider, 'google');
  const login = harness();
  assert.ok(text(login.render('src/components/auth/auth-form.tsx', 'AuthForm', { initialMode: 'login' })()).includes('Continue with Google'), 'and on log in');
});

test('Google not enabled in the project → clear message, no navigation; settings check failing never blocks sign-in', async () => {
  const off = harness({ providerEnabled: false });
  await assert.rejects(off.lib.startGoogleSignIn(null), /isn't available yet/);
  assert.equal(off.oauthCalls.length, 0, 'never sent to a raw Supabase error page');
  const offline = harness({ settingsFail: true });
  await offline.lib.startGoogleSignIn(null);
  assert.equal(offline.oauthCalls.length, 1);
});

test('callback: an OAuth error the Supabase client already consumed from the URL is still reported', async () => {
  const h = harness({ session: null });
  h.initError = Object.assign(new Error('The user denied the request'), { name: 'AuthImplicitGrantRedirectError', details: { error: 'access_denied', code: null } });
  const render = h.render('src/components/auth/auth-callback.tsx', 'AuthCallback'); render(); await flush(); await flush();
  assert.match(text(render()), /cancelled/); assert.deepEqual(h.redirects, []);
});

test('while the Google app is in Testing, the page says so; once published, no note', () => {
  const limited = harness({ googleLimited: 'true' });
  assert.match(text(limited.render('src/components/auth/auth-form.tsx', 'AuthForm', { initialMode: 'signup' })()), /early access/);
  const published = harness({ googleLimited: 'false' });
  assert.ok(!text(published.render('src/components/auth/auth-form.tsx', 'AuthForm', { initialMode: 'signup' })()).includes('early access'));
});
