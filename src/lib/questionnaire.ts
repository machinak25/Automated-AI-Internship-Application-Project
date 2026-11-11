import type { DbError } from "./db-errors";
import { isSchemaError } from "./db-errors";
import { supabase } from "./supabase";

/** Mirrors the `questionnaire_responses` table: one row of universal answers per user. */
export type Questionnaire = {
  // Work eligibility
  authorized_to_work_us: boolean | null;
  requires_sponsorship: boolean | null;
  work_authorization_notes: string | null;

  // Availability
  earliest_start_date: string | null; // YYYY-MM-DD
  willing_to_relocate: boolean | null;
  hours_per_week: number | null;
  prefers_paid: boolean | null;
  currently_enrolled: boolean | null;
  available_full_term: boolean | null;

  // Skills
  technical_skills: string | null;
  programming_languages: string | null;
  software_tools: string | null;
  certifications: string | null;
  languages_spoken: string | null;

  // Research background
  has_research_experience: boolean | null;
  research_experience_summary: string | null;
  lab_techniques: string | null;

  // Additional information
  professional_summary: string | null;
  career_interests: string | null;
  additional_notes: string | null;

  /** Keys the user answered "Prefer not to answer". Never auto-filled. */
  declined_questions: string[];

  completed_at: string | null;
};

export type QuestionnaireFields = Omit<Questionnaire, "completed_at">;
export type QuestionKey = keyof QuestionnaireFields;

const COLUMNS_V1 = [
  "authorized_to_work_us",
  "requires_sponsorship",
  "work_authorization_notes",
  "earliest_start_date",
  "willing_to_relocate",
  "hours_per_week",
  "prefers_paid",
  "technical_skills",
  "programming_languages",
  "has_research_experience",
  "research_experience_summary",
  "lab_techniques",
  "additional_notes",
  "completed_at",
];

const COLUMNS_V2 = [
  ...COLUMNS_V1,
  "declined_questions",
  "currently_enrolled",
  "available_full_term",
  "software_tools",
  "certifications",
  "languages_spoken",
  "professional_summary",
  "career_interests",
];

export const QUESTIONNAIRE_COLUMNS = COLUMNS_V2.join(", ");
const COLUMN_FALLBACKS = [COLUMNS_V2, COLUMNS_V1].map((c) => c.join(", "));

export const MIN_HOURS = 1;
export const MAX_HOURS = 80;

export const EMPTY_QUESTIONNAIRE: Questionnaire = {
  authorized_to_work_us: null,
  requires_sponsorship: null,
  work_authorization_notes: null,
  earliest_start_date: null,
  willing_to_relocate: null,
  hours_per_week: null,
  prefers_paid: null,
  currently_enrolled: null,
  available_full_term: null,
  technical_skills: null,
  programming_languages: null,
  software_tools: null,
  certifications: null,
  languages_spoken: null,
  has_research_experience: null,
  research_experience_summary: null,
  lab_techniques: null,
  professional_summary: null,
  career_interests: null,
  additional_notes: null,
  declined_questions: [],
  completed_at: null,
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function normalizeQuestionnaire(row: Record<string, unknown>): Questionnaire {
  return {
    authorized_to_work_us: bool(row.authorized_to_work_us),
    requires_sponsorship: bool(row.requires_sponsorship),
    work_authorization_notes: text(row.work_authorization_notes),
    earliest_start_date: text(row.earliest_start_date),
    willing_to_relocate: bool(row.willing_to_relocate),
    hours_per_week: typeof row.hours_per_week === "number" ? row.hours_per_week : null,
    prefers_paid: bool(row.prefers_paid),
    currently_enrolled: bool(row.currently_enrolled),
    available_full_term: bool(row.available_full_term),
    technical_skills: text(row.technical_skills),
    programming_languages: text(row.programming_languages),
    software_tools: text(row.software_tools),
    certifications: text(row.certifications),
    languages_spoken: text(row.languages_spoken),
    has_research_experience: bool(row.has_research_experience),
    research_experience_summary: text(row.research_experience_summary),
    lab_techniques: text(row.lab_techniques),
    professional_summary: text(row.professional_summary),
    career_interests: text(row.career_interests),
    additional_notes: text(row.additional_notes),
    declined_questions: Array.isArray(row.declined_questions)
      ? row.declined_questions.filter((v): v is string => typeof v === "string")
      : [],
    completed_at: text(row.completed_at),
  };
}

/**
 * The questions nearly every application asks. The questionnaire counts as
 * complete once each has been answered, or explicitly declined.
 */
export const CORE_QUESTIONS: QuestionKey[] = [
  "authorized_to_work_us",
  "requires_sponsorship",
  "willing_to_relocate",
  "earliest_start_date",
  "hours_per_week",
];

/** Legally significant questions that offer "Prefer not to answer". */
export const DECLINABLE_QUESTIONS: QuestionKey[] = [
  "authorized_to_work_us",
  "requires_sponsorship",
  "willing_to_relocate",
];

/** True when the question has an answer or the user chose not to answer. */
export function isAddressed(q: Questionnaire | null, key: QuestionKey) {
  if (!q) return false;
  return q[key] != null || q.declined_questions.includes(key);
}

export function isQuestionnaireComplete(q: Questionnaire | null) {
  return CORE_QUESTIONS.every((key) => isAddressed(q, key));
}

export async function fetchQuestionnaire(
  userId: string
): Promise<{ questionnaire: Questionnaire | null; error: DbError | null }> {
  let firstError: DbError | null = null;

  for (const columns of COLUMN_FALLBACKS) {
    const { data, error } = await supabase
      .from("questionnaire_responses")
      .select(columns)
      .eq("user_id", userId)
      .maybeSingle();

    if (!error) {
      return {
        questionnaire: data
          ? normalizeQuestionnaire(data as unknown as Record<string, unknown>)
          : null,
        error: firstError,
      };
    }
    firstError ??= error;
    if (!isSchemaError(error)) break;
  }

  return { questionnaire: null, error: firstError };
}

/**
 * Upserts the given answers onto the user's single questionnaire row. Answers
 * not included in `patch` are left unchanged, so sections save independently
 * and a partially completed questionnaire is always valid.
 */
export async function saveQuestionnaire(
  userId: string,
  patch: Partial<QuestionnaireFields>,
  previous: Questionnaire | null
) {
  const merged: Questionnaire = { ...(previous ?? EMPTY_QUESTIONNAIRE), ...patch };
  const completed_at = isQuestionnaireComplete(merged)
    ? (previous?.completed_at ?? new Date().toISOString())
    : null;

  const { data, error } = await supabase
    .from("questionnaire_responses")
    .upsert(
      { user_id: userId, ...patch, completed_at, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    )
    .select(QUESTIONNAIRE_COLUMNS)
    .single();

  if (error) return { questionnaire: null, error };
  return {
    questionnaire: normalizeQuestionnaire(data as unknown as Record<string, unknown>),
    error: null,
  };
}
