import type { Profile } from "./profile";

/** Form-friendly version of Profile: every text input is a string. */
export type ProfileDraft = {
  full_name: string;
  preferred_name: string;
  phone: string;
  city: string;
  state: string;
  country: string;

  school: string;
  degree_level: string;
  major: string;
  minor: string;
  graduation_year: string;
  gpa: string;

  linkedin_url: string;
  github_url: string;
  portfolio_url: string;

  opportunity_types: string[];
  work_modes: string[];
  availability: string[];
  paid_only: boolean | null;
  target_roles: string;
  research_interests: string;
  preferred_locations: string;
};

export type DraftErrors = Partial<Record<keyof ProfileDraft, string>>;

export type ProfileSection = "basics" | "education" | "links" | "preferences";

export const SECTION_KEYS: Record<ProfileSection, Array<keyof ProfileDraft>> = {
  basics: ["full_name", "preferred_name", "phone", "city", "state", "country"],
  education: ["school", "degree_level", "major", "minor", "graduation_year", "gpa"],
  links: ["linkedin_url", "github_url", "portfolio_url"],
  preferences: [
    "opportunity_types",
    "work_modes",
    "availability",
    "paid_only",
    "target_roles",
    "research_interests",
    "preferred_locations",
  ],
};

export const MIN_GRAD_YEAR = 2020;
export const MAX_GRAD_YEAR = 2100;

export function toDraft(profile: Profile | null): ProfileDraft {
  return {
    full_name: profile?.full_name ?? "",
    preferred_name: profile?.preferred_name ?? "",
    phone: profile?.phone ?? "",
    city: profile?.city ?? "",
    state: profile?.state ?? "",
    country: profile?.country ?? "",
    school: profile?.school ?? "",
    degree_level: profile?.degree_level ?? "",
    major: profile?.major ?? "",
    minor: profile?.minor ?? "",
    graduation_year: profile?.graduation_year?.toString() ?? "",
    gpa: profile?.gpa?.toString() ?? "",
    linkedin_url: profile?.linkedin_url ?? "",
    github_url: profile?.github_url ?? "",
    portfolio_url: profile?.portfolio_url ?? "",
    opportunity_types: profile?.opportunity_types ?? [],
    work_modes: profile?.work_modes ?? [],
    availability: profile?.availability ?? [],
    paid_only: profile?.paid_only ?? null,
    target_roles: profile?.target_roles ?? "",
    research_interests: profile?.research_interests ?? "",
    preferred_locations: profile?.preferred_locations ?? "",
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
  sections: ProfileSection[],
  options: ValidateOptions = {}
): DraftErrors {
  const errors: DraftErrors = {};

  if (sections.includes("basics")) {
    if (!draft.full_name.trim()) errors.full_name = "Enter your full name.";
  }

  if (sections.includes("education")) {
    if (!draft.school.trim()) errors.school = "Enter your university.";
    if (!draft.major.trim()) errors.major = "Enter your major.";

    const year = Number(draft.graduation_year);
    if (!draft.graduation_year.trim()) {
      errors.graduation_year = "Enter your expected graduation year.";
    } else if (!Number.isInteger(year) || year < MIN_GRAD_YEAR || year > MAX_GRAD_YEAR) {
      errors.graduation_year = `Enter a year between ${MIN_GRAD_YEAR} and ${MAX_GRAD_YEAR}.`;
    }

    if (draft.gpa.trim()) {
      const gpa = Number(draft.gpa);
      if (!Number.isFinite(gpa) || gpa < 0 || gpa > 10) {
        errors.gpa = "Enter a GPA between 0 and 10.";
      }
    }
  }

  if (sections.includes("links")) {
    for (const key of ["linkedin_url", "github_url", "portfolio_url"] as const) {
      const normalized = normalizeUrl(draft[key]);
      if (normalized && !isValidUrl(normalized)) {
        errors[key] = "Enter a valid link, e.g. linkedin.com/in/your-name.";
      }
    }
  }

  if (sections.includes("preferences") && options.requireOpportunityTypes) {
    if (draft.opportunity_types.length === 0) {
      errors.opportunity_types = "Choose at least one.";
    }
  }

  return errors;
}

function clean(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Converts the draft back to database values, limited to the given sections. */
export function draftToProfile(
  draft: ProfileDraft,
  sections: ProfileSection[]
): Partial<Profile> {
  const patch: Partial<Profile> = {};

  if (sections.includes("basics")) {
    patch.full_name = clean(draft.full_name);
    patch.preferred_name = clean(draft.preferred_name);
    patch.phone = clean(draft.phone);
    patch.city = clean(draft.city);
    patch.state = clean(draft.state);
    patch.country = clean(draft.country);
  }

  if (sections.includes("education")) {
    patch.school = clean(draft.school);
    patch.degree_level = clean(draft.degree_level);
    patch.major = clean(draft.major);
    patch.minor = clean(draft.minor);
    patch.graduation_year = draft.graduation_year.trim()
      ? Number(draft.graduation_year)
      : null;
    patch.gpa = draft.gpa.trim() ? Number(draft.gpa) : null;
  }

  if (sections.includes("links")) {
    patch.linkedin_url = normalizeUrl(draft.linkedin_url);
    patch.github_url = normalizeUrl(draft.github_url);
    patch.portfolio_url = normalizeUrl(draft.portfolio_url);
  }

  if (sections.includes("preferences")) {
    patch.opportunity_types = draft.opportunity_types;
    patch.work_modes = draft.work_modes;
    patch.availability = draft.availability;
    patch.paid_only = draft.paid_only;
    patch.target_roles = clean(draft.target_roles);
    patch.research_interests = clean(draft.research_interests);
    patch.preferred_locations = clean(draft.preferred_locations);
  }

  return patch;
}
