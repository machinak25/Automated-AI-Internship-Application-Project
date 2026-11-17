import { supabase } from "./supabase";
import { libraryAllowed, questionKey, type LibraryEntry } from "./answer-matching";
import { AUTOFILL_PERMISSION_VERSION } from "./application-options";

/**
 * Application Preferences (migration 0008). Every table here is private to the
 * signed-in student through row-level security; this module only ever uses the
 * browser client, never a service-role key.
 */

export type ApplicationPreferences = {
  target_terms: string[];
  latest_end_date: string | null;
  employment_types: string[];
  onsite_five_days: boolean | null;
  onsite_confirmed_locations: string[];
  expected_pay_amount: number | null;
  expected_pay_currency: string | null;
  expected_pay_period: string | null;
  pay_negotiable: boolean | null;
  name_pronunciation: string | null;
  career_goals: string | null;
  motivations: string | null;
  challenges: string | null;
  declined_fields: string[];
};

export const EMPTY_PREFERENCES: ApplicationPreferences = {
  target_terms: [], latest_end_date: null, employment_types: [], onsite_five_days: null,
  onsite_confirmed_locations: [], expected_pay_amount: null, expected_pay_currency: null,
  expected_pay_period: null, pay_negotiable: null, name_pronunciation: null,
  career_goals: null, motivations: null, challenges: null, declined_fields: [],
};

const PREFERENCE_COLUMNS = Object.keys(EMPTY_PREFERENCES).join(", ");

export async function fetchApplicationPreferences(userId: string) {
  const { data, error } = await supabase
    .from("application_preferences")
    .select(PREFERENCE_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();
  const row = (data ?? {}) as Partial<ApplicationPreferences>;
  return {
    preferences: {
      ...EMPTY_PREFERENCES,
      ...row,
      expected_pay_amount: row.expected_pay_amount == null ? null : Number(row.expected_pay_amount),
    } as ApplicationPreferences,
    error,
  };
}

export async function saveApplicationPreferences(userId: string, preferences: ApplicationPreferences) {
  const { error } = await supabase
    .from("application_preferences")
    .upsert({ user_id: userId, ...preferences, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return { error };
}

// ---------------------------------------------------------------------------
// Work authorization by country (U.S. answers stay in the questionnaire)
// ---------------------------------------------------------------------------
export type WorkAuthorization = {
  id: string;
  country_code: string;
  authorized: boolean | null;
  requires_sponsorship: boolean | null;
  notes: string | null;
  confirmed_at: string | null;
};

const WORK_AUTH_COLUMNS = "id, country_code, authorized, requires_sponsorship, notes, confirmed_at";

export async function fetchWorkAuthorizations(userId: string) {
  const { data, error } = await supabase
    .from("work_authorizations")
    .select(WORK_AUTH_COLUMNS)
    .eq("user_id", userId)
    .order("country_code");
  return { workAuthorizations: (data ?? []) as unknown as WorkAuthorization[], error };
}

/** Saving always records the student's confirmation time. */
export async function saveWorkAuthorization(userId: string, input: Omit<WorkAuthorization, "id" | "confirmed_at">) {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("work_authorizations")
    .upsert({ user_id: userId, ...input, confirmed_at: now, updated_at: now }, { onConflict: "user_id,country_code" });
  return { error };
}

export async function deleteWorkAuthorization(id: string) {
  const { error } = await supabase.from("work_authorizations").delete().eq("id", id);
  return { error };
}

// ---------------------------------------------------------------------------
// Export-control eligibility (optional; only when an employer requires it)
// ---------------------------------------------------------------------------
export type ExportControlEligibility = {
  us_person_status: string | null;
  citizenship_countries: string[];
  confirmed_at: string | null;
};

export async function fetchExportControl(userId: string) {
  const { data, error } = await supabase
    .from("export_control_eligibility")
    .select("us_person_status, citizenship_countries, confirmed_at")
    .eq("user_id", userId)
    .maybeSingle();
  return { exportControl: (data ?? null) as ExportControlEligibility | null, error };
}

export async function saveExportControl(userId: string, input: Omit<ExportControlEligibility, "confirmed_at">) {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("export_control_eligibility")
    .upsert({ user_id: userId, ...input, confirmed_at: now, updated_at: now }, { onConflict: "user_id" });
  return { error };
}

export async function deleteExportControl(userId: string) {
  const { error } = await supabase.from("export_control_eligibility").delete().eq("user_id", userId);
  return { error };
}

// ---------------------------------------------------------------------------
// Answer library
// ---------------------------------------------------------------------------
const LIBRARY_COLUMNS =
  "id, question_text, question_key, answer_text, answer_kind, scope, scope_value, context, provenance, source_label, last_confirmed_at";

export async function fetchAnswerLibrary(userId: string) {
  const { data, error } = await supabase
    .from("answer_library")
    .select(LIBRARY_COLUMNS)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  return { answers: (data ?? []) as unknown as LibraryEntry[], error };
}

export type LibraryInput = Pick<LibraryEntry, "question_text" | "answer_text" | "answer_kind" | "scope" | "scope_value" | "context" | "provenance" | "source_label">;

/** Saves (or re-confirms) an approved answer. Consent, legal and demographic questions are refused. */
export async function saveLibraryAnswer(userId: string, input: LibraryInput, id?: string) {
  if (!libraryAllowed(input.question_text)) {
    return { error: { message: "Consent, legal-status and demographic questions are decided for each application and can't be saved for reuse." } };
  }
  const now = new Date().toISOString();
  const row = {
    ...input,
    scope_value: input.scope === "any_employer" ? null : input.scope_value,
    question_key: questionKey(input.question_text, input.scope === "employer" ? input.scope_value : null),
    last_confirmed_at: now,
    updated_at: now,
  };
  const query = id
    ? supabase.from("answer_library").update(row).eq("id", id)
    : supabase.from("answer_library").insert({ user_id: userId, ...row });
  const { error } = await query;
  return { error };
}

export async function reconfirmLibraryAnswer(id: string) {
  const now = new Date().toISOString();
  const { error } = await supabase.from("answer_library").update({ last_confirmed_at: now, updated_at: now }).eq("id", id);
  return { error };
}

export async function deleteLibraryAnswer(id: string) {
  const { error } = await supabase.from("answer_library").delete().eq("id", id);
  return { error };
}

// ---------------------------------------------------------------------------
// Per-application autofill sessions (permission, legal confirmations, consents)
// ---------------------------------------------------------------------------
export type AutofillSession = {
  id: string;
  application_url: string;
  employer_name: string;
  job_title: string | null;
  job_location: string | null;
  discovery_source: string | null;
  discovery_detail: string | null;
  autofill_permission_at: string | null;
  legal_confirmations: Record<string, { answer: boolean | string; confirmedAt: string }>;
  consent_decisions: Record<string, { decision: "yes" | "no"; decidedAt: string }>;
  share_disclosures: boolean;
  selected_resume_id: string | null;
  selected_resume_path: string | null;
  authorized_origin: string | null;
  resume_share_authorized_at: string | null;
  status: "draft" | "permitted" | "filled" | "abandoned";
};

export async function createAutofillSession(
  userId: string,
  input: Pick<AutofillSession, "application_url" | "employer_name" | "job_title" | "job_location" | "discovery_source" | "discovery_detail">
) {
  const { data, error } = await supabase
    .from("application_autofill_sessions")
    .insert({ user_id: userId, ...input })
    .select("id")
    .single();
  return { id: (data as { id: string } | null)?.id ?? null, error };
}

/**
 * The student agrees that filling may transmit data before submission (required before any browser autofill),
 * optionally sharing ONE saved résumé with this employer's site only. The authorization is bound to the
 * résumé's current storage path: replacing the file voids it.
 */
export async function grantAutofillPermission(
  id: string,
  { applicationUrl, resume }: { applicationUrl: string; resume?: { id: string; storage_path: string } | null } = { applicationUrl: "" }
) {
  const now = new Date().toISOString();
  const origin = new URL(applicationUrl).origin;
  if (!origin.startsWith("https://")) return { error: { message: "Applications can only be autofilled on secure (https) sites." } };
  const { error } = await supabase
    .from("application_autofill_sessions")
    .update({
      autofill_permission_at: now, permission_text_version: AUTOFILL_PERMISSION_VERSION, status: "permitted", updated_at: now,
      authorized_origin: resume ? origin : null,
      selected_resume_id: resume?.id ?? null, selected_resume_path: resume?.storage_path ?? null,
      resume_share_authorized_at: resume ? now : null,
    })
    .eq("id", id);
  return { error };
}

export async function updateAutofillDecisions(
  id: string,
  patch: Partial<Pick<AutofillSession, "legal_confirmations" | "consent_decisions" | "share_disclosures" | "discovery_source" | "discovery_detail">>
) {
  const { error } = await supabase
    .from("application_autofill_sessions")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  return { error };
}
