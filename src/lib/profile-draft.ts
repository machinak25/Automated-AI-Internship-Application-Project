import { joinName, splitFullName, type Profile } from "./profile";

/** Form-friendly version of Profile: every text input is a string. */
export type ProfileDraft = {
  full_name: string;
  first_name: string;
  last_name: string;
  preferred_name: string;
  age: string;

  phone_type: string;
  contact_email: string;
  phone_country_code: string;
  phone: string;
  address_line1: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;

  school: string;
  degree_level: string;
  academic_year: string;
  major: string;
  minor: string;
  graduation_month: string;
  graduation_year: string;
  gpa: string;

  linkedin_url: string;
  github_url: string;
  portfolio_url: string;

  opportunity_types: string[];
  fields_of_interest: string[];
  fields_of_interest_other: string;
  work_modes: string[];
  availability: string[];
  paid_only: boolean | null;
  target_roles: string;
  research_interests: string;
  preferred_locations: string;
  additional_preferences: string;
};

export type DraftErrors = Partial<Record<keyof ProfileDraft, string>>;

/**
 * Groups of fields that are validated and saved together. A form lists the
 * groups it shows, so saving it never touches fields it didn't display.
 */
export type ProfileGroup =
  | "full_name" // single "Full name" box (onboarding)
  | "legal_name" // separate first / last / preferred
  | "age"
  | "contact"
  | "education_core" // university, year, major, graduation year
  | "education_full" // everything about education
  | "links"
  | "looking"
  | "interests"
  | "preferences"
  | "research";

export const MIN_GRAD_YEAR = 2020;
export const MAX_GRAD_YEAR = 2100;
export const MIN_AGE = 13;
export const MAX_AGE = 120;

export function toDraft(profile: Profile | null): ProfileDraft {
  return {
    full_name: profile?.full_name ?? "",
    first_name: profile?.first_name ?? "",
    last_name: profile?.last_name ?? "",
    preferred_name: profile?.preferred_name ?? "",
    age: profile?.age?.toString() ?? "",
    phone_type: profile?.phone_type ?? "",
    contact_email: profile?.contact_email ?? "",
    phone_country_code: profile?.phone_country_code ?? "+1",
    phone: profile?.phone ?? "",
    address_line1: profile?.address_line1 ?? "",
    city: profile?.city ?? "",
    state: profile?.state ?? "",
    postal_code: profile?.postal_code ?? "",
    country: profile?.country ?? "",
    school: profile?.school ?? "",
    degree_level: profile?.degree_level ?? "",
    academic_year: profile?.academic_year ?? "",
    major: profile?.major ?? "",
    minor: profile?.minor ?? "",
    graduation_month: profile?.graduation_month?.toString() ?? "",
    graduation_year: profile?.graduation_year?.toString() ?? "",
    gpa: profile?.gpa?.toString() ?? "",
    linkedin_url: profile?.linkedin_url ?? "",
    github_url: profile?.github_url ?? "",
    portfolio_url: profile?.portfolio_url ?? "",
    opportunity_types: profile?.opportunity_types ?? [],
    fields_of_interest: profile?.fields_of_interest ?? [],
    fields_of_interest_other: profile?.fields_of_interest_other ?? "",
    work_modes: profile?.work_modes ?? [],
    availability: profile?.availability ?? [],
    paid_only: profile?.paid_only ?? null,
    target_roles: profile?.target_roles ?? "",
    research_interests: profile?.research_interests ?? "",
    preferred_locations: profile?.preferred_locations ?? "",
    additional_preferences: profile?.additional_preferences ?? "",
  };
}

/** Adds https:// when the user typed a bare domain. Returns null when empty. */
export function normalizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isValidUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}

type ValidateOptions = {
  /** Require at least one opportunity type (used during onboarding). */
  requireOpportunityTypes?: boolean;
};

export function validateDraft(
  draft: ProfileDraft,
  groups: ProfileGroup[],
  options: ValidateOptions = {}
): DraftErrors {
  const errors: DraftErrors = {};
  const has = (group: ProfileGroup) => groups.includes(group);

  if (has("full_name") && !draft.full_name.trim()) {
    errors.full_name = "Enter your full name.";
  }

  if (has("legal_name")) {
    if (!draft.first_name.trim()) errors.first_name = "Enter your first name.";
    if (!draft.last_name.trim()) errors.last_name = "Enter your last name.";
  }

  if (has("age") && draft.age.trim()) {
    const age = Number(draft.age);
    if (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) {
      errors.age = `Enter an age between ${MIN_AGE} and ${MAX_AGE}, or leave it blank.`;
    }
  }

  if (has("contact") && draft.phone.trim()) {
    const digits = draft.phone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) {
      errors.phone = "Enter a valid phone number.";
    }
  }
  if (has("contact") && draft.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contact_email.trim())) errors.contact_email = "Enter a valid email address.";

  if (has("education_core") || has("education_full")) {
    if (!draft.school.trim()) errors.school = "Enter your university or college.";
    if (!draft.major.trim()) errors.major = "Enter your major or field of study.";

    const year = Number(draft.graduation_year);
    if (!draft.graduation_year.trim()) {
      errors.graduation_year = "Enter your expected graduation year.";
    } else if (!Number.isInteger(year) || year < MIN_GRAD_YEAR || year > MAX_GRAD_YEAR) {
      errors.graduation_year = `Enter a year between ${MIN_GRAD_YEAR} and ${MAX_GRAD_YEAR}.`;
    }
  }

  if (has("education_core") && !draft.academic_year) {
    errors.academic_year = "Choose your current year.";
  }

  if (has("education_full") && draft.gpa.trim()) {
    const gpa = Number(draft.gpa);
    if (!Number.isFinite(gpa) || gpa < 0 || gpa > 10) {
      errors.gpa = "Enter a GPA between 0 and 10.";
    }
  }

  if (has("links")) {
    for (const key of ["linkedin_url", "github_url", "portfolio_url"] as const) {
      const normalized = normalizeUrl(draft[key]);
      if (normalized && !isValidUrl(normalized)) {
        errors[key] = "Enter a valid link, e.g. linkedin.com/in/your-name.";
      }
    }
  }

  if (has("looking") && options.requireOpportunityTypes && draft.opportunity_types.length === 0) {
    errors.opportunity_types = "Choose at least one.";
  }

  return errors;
}

function clean(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function toNumber(value: string): number | null {
  return value.trim() ? Number(value) : null;
}

/** Converts the draft back to database values, limited to the given groups. */
export function draftToProfile(draft: ProfileDraft, groups: ProfileGroup[]): Partial<Profile> {
  const patch: Partial<Profile> = {};
  const has = (group: ProfileGroup) => groups.includes(group);

  if (has("full_name")) {
    const fullName = draft.full_name.trim().replace(/\s+/g, " ");
    const { first, last } = splitFullName(fullName);
    patch.full_name = fullName || null;
    patch.first_name = first || null;
    patch.last_name = last || null;
  }

  if (has("legal_name")) {
    patch.first_name = clean(draft.first_name);
    patch.last_name = clean(draft.last_name);
    patch.full_name = joinName(draft.first_name, draft.last_name) || null;
    patch.preferred_name = clean(draft.preferred_name);
  }

  if (has("age")) patch.age = toNumber(draft.age);

  if (has("contact")) {
    if (process.env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED === "true") patch.contact_email = clean(draft.contact_email);
    patch.phone_type = clean(draft.phone_type);
    patch.phone_country_code = clean(draft.phone) ? clean(draft.phone_country_code) : null;
    patch.phone = clean(draft.phone);
    patch.address_line1 = clean(draft.address_line1);
    patch.city = clean(draft.city);
    patch.state = clean(draft.state);
    patch.postal_code = clean(draft.postal_code);
    patch.country = clean(draft.country);
  }

  if (has("education_core") || has("education_full")) {
    patch.school = clean(draft.school);
    patch.academic_year = clean(draft.academic_year);
    patch.major = clean(draft.major);
    patch.graduation_year = toNumber(draft.graduation_year);
  }

  if (has("education_full")) {
    patch.degree_level = clean(draft.degree_level);
    patch.minor = clean(draft.minor);
    patch.graduation_month = toNumber(draft.graduation_month);
    patch.gpa = toNumber(draft.gpa);
  }

  if (has("links")) {
    patch.linkedin_url = normalizeUrl(draft.linkedin_url);
    patch.github_url = normalizeUrl(draft.github_url);
    patch.portfolio_url = normalizeUrl(draft.portfolio_url);
  }

  if (has("looking")) patch.opportunity_types = draft.opportunity_types;

  if (has("interests")) {
    patch.fields_of_interest = draft.fields_of_interest;
    patch.fields_of_interest_other = draft.fields_of_interest.includes("other")
      ? clean(draft.fields_of_interest_other)
      : null;
  }

  if (has("preferences")) {
    patch.work_modes = draft.work_modes;
    patch.availability = draft.availability;
    patch.paid_only = draft.paid_only;
    patch.target_roles = clean(draft.target_roles);
    patch.preferred_locations = clean(draft.preferred_locations);
    patch.additional_preferences = clean(draft.additional_preferences);
  }

  if (has("research")) patch.research_interests = clean(draft.research_interests);

  return patch;
}
