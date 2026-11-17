import type { Disclosures } from "./disclosures";
import type { EmployerAnswer } from "./employer-answers";
import type { ProfileEntry } from "./entries";
import { fullNameOf, type Profile } from "./profile";
import { CORE_QUESTIONS, isAddressed, type Questionnaire } from "./questionnaire";
import type { Resume } from "./resumes";

/** Everything the app stores about one student. */
export type AccountData = {
  profile: Profile | null;
  resumes: Resume[];
  questionnaire: Questionnaire | null;
  entries: ProfileEntry[];
  employerAnswers: EmployerAnswer[];
  disclosures: Disclosures | null;
};

/* -------------------------------------------------------------------------- */
/* Onboarding                                                                 */
/* -------------------------------------------------------------------------- */

export const ONBOARDING_STEP_COUNT = 6;

export function isOnboardingComplete(profile: Profile | null) {
  return profile?.onboarding_completed_at != null;
}

/**
 * Who gets sent to onboarding before the dashboard:
 *  - brand-new accounts (no profile row yet), and
 *  - accounts that started the onboarding flow and haven't finished it.
 * Accounts that already had a profile before onboarding existed are never
 * forced through it; the dashboard just offers it.
 */
export function needsOnboarding(profile: Profile | null) {
  if (profile === null) return true;
  return profile.onboarding_completed_at == null && profile.onboarding_step != null;
}

/* -------------------------------------------------------------------------- */
/* Sections and completion                                                    */
/* -------------------------------------------------------------------------- */

export type SectionKey =
  | "personal"
  | "education"
  | "experience"
  | "skills"
  | "preferences"
  | "application"
  | "additional"
  | "disclosures";

export const SECTION_ORDER: SectionKey[] = [
  "personal",
  "education",
  "experience",
  "skills",
  "preferences",
  "application",
  "additional",
  "disclosures",
];

export const SECTION_META: Record<
  SectionKey,
  { title: string; description: string; optional: boolean }
> = {
  personal: {
    title: "Personal & contact",
    description: "Your legal name, how to reach you, and your professional links.",
    optional: false,
  },
  education: {
    title: "Education",
    description: "Your school, degree, and when you graduate.",
    optional: false,
  },
  experience: {
    title: "Experience",
    description: "Work, internships, projects, leadership, activities, and accomplishments.",
    optional: true,
  },
  skills: {
    title: "Skills",
    description: "Only list what you can genuinely speak to.",
    optional: false,
  },
  preferences: {
    title: "Preferences",
    description: "What you're looking for, where, and in which fields.",
    optional: false,
  },
  application: {
    title: "Application questions",
    description: "The questions nearly every application repeats.",
    optional: false,
  },
  additional: {
    title: "Additional information",
    description: "A reusable summary, your interests, and research background.",
    optional: true,
  },
  disclosures: {
    title: "Voluntary self-identification",
    description: "Optional. Applications ask these for reporting; answering never affects you here.",
    optional: true,
  },
};

export type Check = { label: string; done: boolean };
export type SectionStatus = "complete" | "partial" | "empty";

const filled = (value: string | null | undefined) => Boolean(value?.trim());

const CORE_LABELS: Record<string, string> = {
  authorized_to_work_us: "Work authorization",
  requires_sponsorship: "Sponsorship",
  willing_to_relocate: "Relocation",
  earliest_start_date: "Start date",
  hours_per_week: "Hours per week",
};

/** The items each section is judged on. Optional sections never count toward the percentage. */
export function getSectionChecks(data: AccountData): Record<SectionKey, Check[]> {
  const { profile, questionnaire, entries, disclosures } = data;

  return {
    personal: [
      { label: "Name", done: filled(fullNameOf(profile)) },
      { label: "Phone", done: filled(profile?.phone) },
      { label: "City", done: filled(profile?.city) },
    ],
    education: [
      { label: "University", done: filled(profile?.school) },
      { label: "Academic year", done: filled(profile?.academic_year) },
      { label: "Major", done: filled(profile?.major) },
      { label: "Graduation year", done: profile?.graduation_year != null },
    ],
    experience: [
      {
        label: "At least one entry",
        done: entries.some((entry) => entry.entry_type !== "education"),
      },
    ],
    skills: [
      {
        label: "At least one skill",
        done:
          filled(questionnaire?.technical_skills) ||
          filled(questionnaire?.programming_languages) ||
          filled(questionnaire?.software_tools),
      },
    ],
    preferences: [
      { label: "What you're looking for", done: (profile?.opportunity_types.length ?? 0) > 0 },
      { label: "Fields of interest", done: (profile?.fields_of_interest.length ?? 0) > 0 },
    ],
    application: CORE_QUESTIONS.map((key) => ({
      label: CORE_LABELS[key] ?? key,
      done: isAddressed(questionnaire, key),
    })),
    additional: [{ label: "Professional summary", done: filled(questionnaire?.professional_summary) }],
    disclosures: [
      {
        label: "Any answer",
        done: Boolean(disclosures?.gender || disclosures?.ethnicity || disclosures?.veteran_status),
      },
    ],
  };
}

export function statusOf(checks: Check[]): SectionStatus {
  const done = checks.filter((check) => check.done).length;
  if (done === checks.length) return "complete";
  return done === 0 ? "empty" : "partial";
}

export type CompletionItem = Check & { section: SectionKey | "resume"; href: string };

/**
 * Overall completion, based only on essential items: required sections plus a
 * resume. Optional and sensitive sections are deliberately left out.
 */
export function getCompletion(data: AccountData) {
  const checks = getSectionChecks(data);

  const items: CompletionItem[] = SECTION_ORDER.filter((key) => !SECTION_META[key].optional).flatMap(
    (key) =>
      checks[key].map((check) => ({
        ...check,
        section: key,
        href: `/dashboard/questionnaire#${key}`,
      }))
  );

  items.push({
    label: "Resume uploaded",
    done: data.resumes.length > 0,
    section: "resume",
    href: "/dashboard/resume",
  });

  const completed = items.filter((item) => item.done).length;

  return {
    checks,
    items,
    completed,
    total: items.length,
    percent: Math.round((completed / items.length) * 100),
    next: items.find((item) => !item.done) ?? null,
  };
}

/**
 * Required answers that are still missing, in questionnaire order. Onboarding cannot finish until this is
 * empty. A declinable question counts once declined. Optional sections (experience, summary, voluntary
 * self-identification) and the resume file itself are never required here.
 */
export function missingAnswers(data: AccountData) {
  return getCompletion(data).items.filter(
    (item): item is CompletionItem & { section: SectionKey } => !item.done && item.section !== "resume"
  );
}
