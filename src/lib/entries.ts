import { MONTHS } from "./options";
import { supabase } from "./supabase";

export type EntryType =
  | "work"
  | "internship"
  | "project"
  | "leadership"
  | "extracurricular"
  | "volunteer"
  | "accomplishment"
  | "education";

/** Mirrors the `profile_entries` table: one row per experience item. */
export type ProfileEntry = {
  id: string;
  entry_type: EntryType;
  title: string;
  organization: string | null;
  location: string | null;
  start_month: number | null;
  start_year: number | null;
  end_month: number | null;
  end_year: number | null;
  is_current: boolean;
  description: string | null;
};

export type EntryInput = Omit<ProfileEntry, "id">;

export const ENTRY_COLUMNS =
  "id, entry_type, title, organization, location, start_month, start_year, end_month, end_year, is_current, description";

type EntryMeta = {
  label: string;
  plural: string;
  titleLabel: string;
  titlePlaceholder: string;
  /** Null when this kind of entry has no organization. */
  orgLabel: string | null;
  orgPlaceholder?: string;
  hasLocation: boolean;
  /** "range" = start and end, "single" = one date, "none" = no dates. */
  dates: "range" | "single" | "none";
  currentLabel?: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
};

export const ENTRY_META: Record<EntryType, EntryMeta> = {
  work: {
    label: "Work experience",
    plural: "Work experience",
    titleLabel: "Job title",
    titlePlaceholder: "e.g. Barista, Tutor, Sales Associate",
    orgLabel: "Company",
    orgPlaceholder: "e.g. Campus Bookstore",
    hasLocation: true,
    dates: "range",
    currentLabel: "I currently work here",
    descriptionLabel: "What you did",
    descriptionPlaceholder: "Responsibilities and results, in your own words.",
  },
  internship: {
    label: "Internship",
    plural: "Internships",
    titleLabel: "Role",
    titlePlaceholder: "e.g. Software Engineering Intern",
    orgLabel: "Company or organization",
    orgPlaceholder: "e.g. Acme Robotics",
    hasLocation: true,
    dates: "range",
    currentLabel: "I'm currently in this internship",
    descriptionLabel: "What you did",
    descriptionPlaceholder: "Projects you worked on and what came of them.",
  },
  project: {
    label: "Project",
    plural: "Relevant projects",
    titleLabel: "Project name",
    titlePlaceholder: "e.g. Course scheduling app",
    orgLabel: "Course, team, or context",
    orgPlaceholder: "e.g. CS 161 final project, personal project",
    hasLocation: false,
    dates: "range",
    currentLabel: "Still working on it",
    descriptionLabel: "Description",
    descriptionPlaceholder: "What it does, what you built, and the tools you used.",
  },
  leadership: {
    label: "Leadership role",
    plural: "Leadership roles",
    titleLabel: "Role",
    titlePlaceholder: "e.g. Treasurer",
    orgLabel: "Organization",
    orgPlaceholder: "e.g. Society of Women Engineers",
    hasLocation: false,
    dates: "range",
    currentLabel: "I currently hold this role",
    descriptionLabel: "What you did",
    descriptionPlaceholder: "What you were responsible for and what changed because of it.",
  },
  extracurricular: {
    label: "Extracurricular activity",
    plural: "Extracurricular activities",
    titleLabel: "Activity or role",
    titlePlaceholder: "e.g. Member, Varsity swimmer",
    orgLabel: "Club or team",
    orgPlaceholder: "e.g. Robotics Club",
    hasLocation: false,
    dates: "range",
    currentLabel: "Still involved",
    descriptionLabel: "Description",
    descriptionPlaceholder: "What you do and how much time you put in.",
  },
  volunteer: {
    label: "Volunteer experience",
    plural: "Volunteer experience",
    titleLabel: "Role",
    titlePlaceholder: "e.g. Volunteer tutor",
    orgLabel: "Organization",
    orgPlaceholder: "e.g. Local food bank",
    hasLocation: true,
    dates: "range",
    currentLabel: "I currently volunteer here",
    descriptionLabel: "What you did",
    descriptionPlaceholder: "What you helped with and how often.",
  },
  accomplishment: {
    label: "Accomplishment",
    plural: "Accomplishments",
    titleLabel: "Award, honor, or accomplishment",
    titlePlaceholder: "e.g. Dean's List, hackathon winner, publication",
    orgLabel: "Awarded by",
    orgPlaceholder: "e.g. School of Engineering",
    hasLocation: false,
    dates: "single",
    descriptionLabel: "Details",
    descriptionPlaceholder: "Anything worth adding, such as the selection criteria.",
  },
  education: {
    label: "Previous school",
    plural: "Previous colleges or universities",
    titleLabel: "Degree or program",
    titlePlaceholder: "e.g. Associate of Science, transfer coursework",
    orgLabel: "School",
    orgPlaceholder: "e.g. Irvine Valley College",
    hasLocation: false,
    dates: "range",
    descriptionLabel: "Notes",
    descriptionPlaceholder: "Field of study, GPA, or honors, if you want them included.",
  },
};

/** The types shown in the Experience section, in display order. */
export const EXPERIENCE_TYPES: EntryType[] = [
  "work",
  "internship",
  "project",
  "leadership",
  "extracurricular",
  "volunteer",
  "accomplishment",
];

export const MIN_ENTRY_YEAR = 1950;
export const MAX_ENTRY_YEAR = 2100;

function monthYear(month: number | null, year: number | null) {
  if (!year) return "";
  const name = month ? MONTHS[month - 1]?.label.slice(0, 3) : "";
  return name ? `${name} ${year}` : String(year);
}

export function formatEntryDates(entry: ProfileEntry) {
  const start = monthYear(entry.start_month, entry.start_year);
  const end = entry.is_current ? "Present" : monthYear(entry.end_month, entry.end_year);
  if (start && end) return `${start} – ${end}`;
  return start || end;
}

/** Most recent first: current items, then by end date, then start date. */
export function sortEntries(entries: ProfileEntry[]) {
  const key = (e: ProfileEntry) =>
    (e.is_current ? 1e7 : 0) +
    ((e.end_year ?? e.start_year ?? 0) * 12 + (e.end_month ?? e.start_month ?? 0));
  return [...entries].sort((a, b) => key(b) - key(a));
}

export async function fetchEntries(userId: string) {
  const { data, error } = await supabase
    .from("profile_entries")
    .select(ENTRY_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  return { entries: (data ?? []) as unknown as ProfileEntry[], error };
}

/** Inserts a new entry, or updates the existing one when `id` is given. */
export async function saveEntry(userId: string, input: EntryInput, id?: string) {
  if (id) {
    const { error } = await supabase
      .from("profile_entries")
      .update({ ...input, updated_at: new Date().toISOString() })
      .eq("id", id);
    return { error };
  }
  const { error } = await supabase.from("profile_entries").insert({ user_id: userId, ...input });
  return { error };
}

export async function deleteEntry(id: string) {
  const { error } = await supabase.from("profile_entries").delete().eq("id", id);
  return { error };
}
