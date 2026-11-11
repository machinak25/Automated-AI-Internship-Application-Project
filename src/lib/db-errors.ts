type DbError = { code?: string | null; message: string } | null | undefined;

/**
 * True when a Supabase error means the database hasn't been set up yet
 * (missing table, column or bucket) rather than a runtime failure.
 */
export function isSchemaError(error: DbError) {
  if (!error) return false;
  const code = error.code ?? "";
  // 42703 undefined column, 42P01 undefined table,
  // PGRST204/205 column or table missing from PostgREST's schema cache.
  if (["42703", "42P01", "PGRST204", "PGRST205"].includes(code)) return true;
  return /schema cache|does not exist|bucket not found/i.test(error.message);
}

export const SCHEMA_HELP =
  "Run supabase/schema.sql in your Supabase project's SQL Editor (see supabase/README.md), then reload this page.";
