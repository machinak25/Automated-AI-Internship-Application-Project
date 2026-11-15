import { ImporterError } from './common.mjs';

// This is a private operator script, not an application/browser module.
export function backendConfig(env) {
  const rawUrl = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!rawUrl || !key) throw new ImporterError('--write requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the backend environment.');
  let url;
  try { url = new URL(rawUrl); } catch { throw new ImporterError('Invalid backend Supabase URL.'); }
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) ||
      url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new ImporterError('Backend credentials may only be sent to a hosted HTTPS Supabase project origin.');
  }
  let privileged = /^sb_secret_[A-Za-z0-9_-]+$/.test(key);
  if (!privileged) {
    try {
      const parts = key.split('.');
      privileged = parts.length === 3 && JSON.parse(Buffer.from(parts[1], 'base64url').toString()).role === 'service_role';
    } catch { /* A publishable/anon/malformed key is not an importer credential. */ }
  }
  if (!privileged) throw new ImporterError('Use a backend secret/service-role key, never a publishable or anon key.');
  // This only validates key shape/role. Supabase remains responsible for signature verification.
  return { origin: url.origin, key };
}

export function restrictedBackendFetch(origin, fetcher = fetch) {
  return async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.origin !== origin || !['/rest/v1/rpc/refresh_internship_board', '/rest/v1/rpc/manual_refresh_internship_board', '/rest/v1/rpc/internship_pipeline', '/rest/v1/rpc/internship_pipeline_v2'].includes(url.pathname) || url.search) {
      throw new ImporterError('Blocked an unexpected backend credential destination.');
    }
    // A timed-out RPC can still have committed; callers must not blindly retry.
    const timeout = AbortSignal.timeout(60000);
    return fetcher(input, { ...init, redirect: 'error',
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  };
}

export async function createBackendClient(env, fetcher = fetch) {
  const { origin, key } = backendConfig(env);
  const { createClient } = await import('@supabase/supabase-js');
  return createClient(origin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: restrictedBackendFetch(origin, fetcher) },
  });
}
