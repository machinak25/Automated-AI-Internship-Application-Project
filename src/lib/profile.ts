import { supabase } from "./supabase";

/** Mirrors the columns of the Supabase `profiles` table that the app uses. */
export type Profile = {
  full_name: string | null;
  preferred_name: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  country: string | null;

  school: string | null;
  degree_level: string | null;
  major: string | null;
  minor: string | null;
  graduation_year: number | null;
  gpa: number | null;

  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;

  opportunity_types: string[];
  work_modes: string[];
  availability: string[];
  paid_only: boolean | null;
  target_roles: string | null;
  research_interests: string | null;
  preferred_locations: string | null;

  onboarding_completed_at: string | null;
};

export const PROFILE_COLUMNS = [
  "full_name",
  "preferred_name",
  "phone",
  "city",
  "state",
  "country",
  "school",
  "degree_level",
  "major",
  "minor",
  "graduation_year",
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
].join(", ");

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))
      ? Number(value)
      : null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Coerces a raw database row into a well-typed Profile. */
export function normalizeProfile(row: Record<string, unknown>): Profile {
  return {
    full_name: text(row.full_name),
    preferred_name: text(row.preferred_name),
    phone: text(row.phone),
    city: text(row.city),
    state: text(row.state),
    country: text(row.country),
    school: text(row.school),
    degree_level: text(row.degree_level),
    major: text(row.major),
    minor: text(row.minor),
    graduation_year: num(row.graduation_year),
    gpa: num(row.gpa),
    linkedin_url: text(row.linkedin_url),
    github_url: text(row.github_url),
    portfolio_url: text(row.portfolio_url),
    opportunity_types: list(row.opportunity_types),
    work_modes: list(row.work_modes),
    availability: list(row.availability),
    paid_only: typeof row.paid_only === "boolean" ? row.paid_only : null,
    target_roles: text(row.target_roles),
    research_interests: text(row.research_interests),
    preferred_locations: text(row.preferred_locations),
    onboarding_completed_at: text(row.onboarding_completed_at),
  };
}

/**
 * Upserts the given fields on the user's profile row and returns the full
 * saved profile. Fields not included in `patch` are left unchanged.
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

/** The four details every profile needs before matching can do anything. */
export function getProfileFields(profile: Profile | null) {
  return [
    { key: "full_name", label: "Full name", complete: Boolean(profile?.full_name?.trim()) },
    { key: "school", label: "University", complete: Boolean(profile?.school?.trim()) },
    { key: "major", label: "Major", complete: Boolean(profile?.major?.trim()) },
    {
      key: "graduation_year",
      label: "Graduation year",
      complete: profile?.graduation_year != null,
    },
  ];
}

export function isProfileBasicsComplete(profile: Profile | null) {
  return getProfileFields(profile).every((field) => field.complete);
}

export function displayName(profile: Profile | null, fallback: string) {
  return profile?.preferred_name?.trim() || profile?.full_name?.trim() || fallback;
}
