// Guarded connection to the Applyra TEST database (never production). Shared by the TEST setup scripts.
// Reads TEST_DATABASE_URL from the Git-ignored .env.supabase-test-admin.local; never prints it.
import { readFile } from 'node:fs/promises';
import pg from 'pg';

export const TEST_REF = 'fuhcepacsnnqfovlhkof';
export const PRODUCTION_REF = 'hkwrkcaktrfwistwdclo';
const root = new URL('../../', import.meta.url);

/** KEY=value pairs from a local env file (values are returned, never logged). */
export async function readEnvFile(name) {
  const env = {};
  let text; try { text = await readFile(new URL(name, root), 'utf8'); } catch { return null; }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}
export const refOf = url => /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url ?? '')?.[1] ?? null;

/** Connects only to TEST, and only if the private applyra_test marker is present. */
export async function connectTest() {
  const raw = (await readEnvFile('.env.supabase-test-admin.local'))?.TEST_DATABASE_URL;
  if (!raw) throw new Error('TEST_DATABASE_URL is not configured');
  const url = new URL(raw); const user = decodeURIComponent(url.username);
  const isTest = url.hostname === `db.${TEST_REF}.supabase.co` || (/\.pooler\.supabase\.com$/.test(url.hostname) && user === `postgres.${TEST_REF}`);
  if (!isTest || raw.includes(PRODUCTION_REF)) throw new Error('the connection string does not target the Applyra TEST project');
  const client = new pg.Client({ connectionString: raw, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20000, application_name: 'applyra-test-setup' });
  await client.connect();
  const q = async (sql, params) => (await client.query(sql, params)).rows;
  await client.query("set statement_timeout = '60s'; set lock_timeout = '10s'");
  const marker = await q("select to_regclass('applyra_test.environment') is not null as present");
  if (!marker[0].present) { await client.end(); throw new Error('this database does not carry the Applyra TEST marker'); }
  return { client, q, one: async (sql, params) => (await q(sql, params))[0], end: () => client.end() };
}
