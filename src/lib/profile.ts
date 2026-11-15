import type { DbError } from "./db-errors";
import { isSchemaError } from "./db-errors";
import { supabase } from "./supabase";

/** Mirrors the columns of the Supabase `profiles` table that the app uses. */
export type Profile = {
  // Identity
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  age: number | null;

  // Contact
  contact_email: string | null;
  phone_type: string | null;
  phone_country_code: string | null;
  phone: string | null;
  address_line1: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;

  // Education
  school: string | null;
  degree_level: string | null;
  academic_year: string | null;
  major: string | null;
  minor: string | null;
  graduation_month: number | null;
  graduation_year: number | null;
  gpa: number | null;

  // Links
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;

  // Preferences
  opportunity_types: string[];
  fields_of_interest: string[];
  fields_of_interest_other: string | null;
  work_modes: string[];
  availability: string[];
  paid_only: boolean | null;
  target_roles: string | null;
  research_interests: string | null;
  preferred_locations: string | null;
  additional_preferences: string | null;

  // Onboarding
  onboarding_step: number | null;
  onboarding_completed_at: string | null;
};

/** Column sets by migration, newest first, so reads degrade gracefully. */
const COLUMNS_V0 = ["full_name", "school", "major", "graduation_year"];

const COLUMNS_V1 = [
  ...COLUMNS_V0,
  "preferred_name",
  "phone",
  "city",
  "state",
  "country",
  "degree_level",
  "minor",
  "gpa",
  "linkedin_url",
  "github_url",
  "portfolio_url",
  "opportunity_types",
  "work_modes",
  "availability",
  "paid_only",
  "target_roles",
  "research_interests",
  "preferred_locations",
  "onboarding_completed_at",
];

const COLUMNS_V2 = [
  ...COLUMNS_V1,
  "first_name",
  "last_name",
  "age",
  "academic_year",
  "graduation_month",
  "address_line1",
  "postal_code",
  "phone_type",
  "phone_country_code",
  "fields_of_interest",
  "fields_of_interest_other",
  "additional_preferences",
  "onboarding_step",
];

const PARSING_ENABLED = process.env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED === "true";
const CURRENT_COLUMNS = PARSING_ENABLED ? [...COLUMNS_V2, "contact_email"] : COLUMNS_V2;
export const PROFILE_COLUMNS = CURRENT_COLUMNS.join(", ");
const PROFILE_COLUMN_FALLBACKS = [CURRENT_COLUMNS, COLUMNS_V1, COLUMNS_V0].map((c) => c.join(", "));

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Splits "Jordan Avery Lee" into first "Jordan Avery" and last "Lee". */
export function splitFullName(fullName: string): { first: string; last: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] ?? "", last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

export function joinName(first: string | null, last: string | null) {
  return [first?.trim(), last?.trim()].filter(Boolean).join(" ");
}

/** Coerces a raw database row into a well-typed Profile. */
export function normalizeProfile(row: Record<string, unknown>): Profile {
  const fullName = text(row.full_name);
  let firstName = text(row.first_name);
  let lastName = text(row.last_name);

  // Accounts created before first/last name existed only have full_name.
  if (!firstName && !lastName && fullName) {
    const split = splitFullName(fullName);
    firstName = split.first || null;
    lastName = split.last || null;
  }

  return {
    full_name: fullName ?? (joinName(firstName, lastName) || null),
    first_name: firstName,
    last_name: lastName,
    preferred_name: text(row.preferred_name),
    age: num(row.age),
    contact_email: text(row.contact_email),
    phone_type: text(row.phone_type),
    phone_country_code: text(row.phone_country_code),
    phone: text(row.phone),
    address_line1: text(row.address_line1),
    city: text(row.city),
    state: text(row.state),
    postal_code: text(row.postal_code),
    country: text(row.country),
    school: text(row.school),
    degree_level: text(row.degree_level),
    academic_year: text(row.academic_year),
    major: text(row.major),
    minor: text(row.minor),
    graduation_month: num(row.graduation_month),
    graduation_year: num(row.graduation_year),
    gpa: num(row.gpa),
    linkedin_url: text(row.linkedin_url),
    github_url: text(row.github_url),
    portfolio_url: text(row.portfolio_url),
    opportunity_types: list(row.opportunity_types),
    fields_of_interest: list(row.fields_of_interest),
    fields_of_interest_other: text(row.fields_of_interest_other),
    work_modes: list(row.work_modes),
    availability: list(row.availability),
    paid_only: typeof row.paid_only === "boolean" ? row.paid_only : null,
    target_roles: text(row.target_roles),
    research_interests: text(row.research_interests),
    preferred_locations: text(row.preferred_locations),
    additional_preferences: text(row.additional_preferences),
    onboarding_step: num(row.onboarding_step),
    onboarding_completed_at: text(row.onboarding_completed_at),
  };
}

/**
 * Loads the user's profile. If the database is behind the code (a migration
 * hasn't been run yet) it falls back to the columns that do exist, so existing
 * data stays visible, and reports the schema error alongside.
 */
export async function fetchProfile(
  userId: string
): Promise<{ profile: Profile | null; error: DbError | null }> {
  let firstError: DbError | null = null;

  for (const columns of PROFILE_COLUMN_FALLBACKS) {
    const { data, error } = await supabase
      .from("profiles")
      .select(columns)
      .eq("user_id", userId)
      .maybeSingle();

    if (!error) {
      return {
        profile: data ? normalizeProfile(data as unknown as Record<string, unknown>) : null,
        error: firstError,
      };
    }
    firstError ??= error;
    if (!isSchemaError(error)) break;
  }

  return { profile: null, error: firstError };
}

/**
 * Upserts the given fields on the user's single profile row and returns the
 * full saved profile. Fields not included in `patch` are left unchanged.
 */
export async function saveProfile(userId: string, patch: Partial<Profile>) {
  const { data, error } = await supabase
    .from("profiles")
    .upsert(
      { user_id: userId, ...patch, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    )
    .select(PROFILE_COLUMNS)
    .single();

  if (error) return { profile: null, error };
  return {
    profile: normalizeProfile(data as unknown as Record<string, unknown>),
    error: null,
  };
}

export function displayName(profile: Profile | null, fallback: string) {
  return (
    profile?.preferred_name?.trim() ||
    profile?.first_name?.trim() ||
    profile?.full_name?.trim() ||
    fallback
  );
}

export function fullNameOf(profile: Profile | null) {
  if (!profile) return "";
  return joinName(profile.first_name, profile.last_name) || profile.full_name?.trim() || "";
}
