import { supabase } from "./supabase";

/** Mirrors the `questionnaire_responses` table. */
export type Questionnaire = {
  authorized_to_work_us: boolean | null;
  requires_sponsorship: boolean | null;
  work_authorization_notes: string | null;

  earliest_start_date: string | null; // YYYY-MM-DD
  willing_to_relocate: boolean | null;
  hours_per_week: number | null;
  prefers_paid: boolean | null;

  technical_skills: string | null;
  programming_languages: string | null;

  has_research_experience: boolean | null;
  research_experience_summary: string | null;
  lab_techniques: string | null;

  additional_notes: string | null;
  completed_at: string | null;
};

export const QUESTIONNAIRE_COLUMNS = [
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
].join(", ");

export const MIN_HOURS = 1;
export const MAX_HOURS = 80;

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
    technical_skills: text(row.technical_skills),
    programming_languages: text(row.programming_languages),
    has_research_experience: bool(row.has_research_experience),
    research_experience_summary: text(row.research_experience_summary),
    lab_techniques: text(row.lab_techniques),
    additional_notes: text(row.additional_notes),
    completed_at: text(row.completed_at),
  };
}

/**
 * The questionnaire counts as complete once the questions that nearly every
 * application asks have been answered. Everything else is optional context.
 */
export const CORE_QUESTIONS: Array<keyof Omit<Questionnaire, "completed_at">> = [
  "authorized_to_work_us",
  "requires_sponsorship",
  "earliest_start_date",
  "willing_to_relocate",
  "hours_per_week",
];

export function isQuestionnaireComplete(q: Questionnaire | null) {
  return q != null && CORE_QUESTIONS.every((key) => q[key] != null);
}

export async function saveQuestionnaire(
  userId: string,
  values: Omit<Questionnaire, "completed_at">,
  previous: Questionnaire | null
) {
  const complete = CORE_QUESTIONS.every((key) => values[key] != null);
  const completed_at = complete ? (previous?.completed_at ?? new Date().toISOString()) : null;

  const { data, error } = await supabase
    .from("questionnaire_responses")
    .upsert(
      { user_id: userId, ...values, completed_at, updated_at: new Date().toISOString() },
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
