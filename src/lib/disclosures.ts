import { supabase } from "./supabase";

/**
 * Optional self-identification answers. Stored in their own table, never used
 * for matching, and never inferred: a blank stays blank.
 */
export type Disclosures = {
  gender: string | null;
  ethnicity: string | null;
  veteran_status: string | null;
};

export const DISCLOSURE_COLUMNS = "gender, ethnicity, veteran_status";

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function fetchDisclosures(userId: string) {
  const { data, error } = await supabase
    .from("voluntary_disclosures")
    .select(DISCLOSURE_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();

  const row = data as unknown as Record<string, unknown> | null;
  return {
    disclosures: row
      ? {
          gender: text(row.gender),
          ethnicity: text(row.ethnicity),
          veteran_status: text(row.veteran_status),
        }
      : null,
    error,
  };
}

export async function saveDisclosures(userId: string, values: Disclosures) {
  const { error } = await supabase
    .from("voluntary_disclosures")
    .upsert(
      { user_id: userId, ...values, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  return { error };
}
