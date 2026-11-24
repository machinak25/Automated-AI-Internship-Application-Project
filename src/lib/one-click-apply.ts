"use client";
// "Apply with Aplyvio" (one-click apply) client. The backend (Supabase Edge Function `apply`) decides access for every
// request: a verified e-mail plus an owner-approved allowlist entry. This flag only controls whether the site asks.
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export const oneClickEnabled = () => process.env.NEXT_PUBLIC_ONE_CLICK_APPLY_ENABLED === "true";
const endpoint = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/apply`;

export type RunStatus = "preparing" | "applying" | "captcha_required" | "needs_attention" | "ready_to_resume" | "submitted" | "failed" | "submission_uncertain" | "cancelled";
export type MissingQuestion = {
  id: string; wording: string; kind: string; required: boolean; options: string[]; category: string; reason: string;
  proposed?: string | boolean | null; reusable: boolean;
};
export type ApplicationMode = "manual" | "batch" | "automatic";

export type ApplyRun = {
  application_mode?: ApplicationMode;
  batch_id?: string | null;
  id: string; internship_id: string | null; kind: "employer" | "controlled_test"; provider: string; company: string; title: string; location: string | null;
  application_url: string; status: RunStatus; stage: string; progress: { filled?: number; total?: number; missing?: number };
  missing_questions: MissingQuestion[]; answers: Record<string, { value: unknown; at: string }>; resume_name: string | null; error_code: string | null; message: string | null;
  confirmation: {
  kind?: string;
  url?: string;
  text?: string;
  receipt?: string;
  receiptVerified?: boolean;
  verifiedAt?: string;
  verificationVersion?: number;
} | null;
  submit_clicks: number; submitted_at: string | null; created_at: string; updated_at: string; finished_at: string | null;
};
export type Standing = {
  batch_apply_enabled?: boolean;
  automatic_apply_enabled?: boolean;
  automatic_daily_limit?: number; version: string; auto_submit: boolean; certify_accuracy: boolean; acknowledge_privacy: boolean; use_saved_legal_answers: boolean;
  demographic_mode: "leave_blank" | "use_saved" | "decline"; ai_written_answers?: boolean; approved_at?: string };
export type ApplyAccess = { allowed: true; ready: boolean; profile: { complete: boolean; missing: string[] }; resumes: { id: string; name: string; isDefault: boolean }[];
  primaryResumeId: string | null; standing: Standing | null; employerSubmission: "held" | "enabled"; aiAnswersAvailable?: boolean } | { allowed: false; reason: string };

export const ACTIVE_STATUSES: RunStatus[] = ["preparing", "applying", "captcha_required", "needs_attention", "ready_to_resume"];
export const WORKING_STATUSES: RunStatus[] = ["preparing", "applying", "ready_to_resume", "captcha_required"];
export const STATUS_LABEL: Record<RunStatus, string> = {
  preparing: "Preparing", applying: "Applying", captcha_required: "CAPTCHA Required", needs_attention: "Needs Attention", ready_to_resume: "Ready to Resume",
  submitted: "Submitted", failed: "Failed", submission_uncertain: "Submission Uncertain", cancelled: "Cancelled",
};
export const STAGE_LABEL: Record<string, string> = {
  queued: "Queued", waiting_for_browser: "Waiting for a free browser", opening: "Opening the employer’s application", filling: "Filling in your answers and résumé",
  retrying: "Retrying", resuming_after_captcha: "Continuing after your verification", submitting: "Submitting", done: "Done", stopped: "Stopped",
  captcha_on_open: "Waiting for you to complete a verification", captcha_before_submit: "Waiting for you to complete a verification",
  captcha_after_submit: "Waiting for you to complete a verification", waiting_for_answers: "Waiting for your answers",
  held_before_submit: "Filled and checked, held before submitting", employer_rejected_form: "The employer flagged a problem",
};
const ERRORS: Record<string, string> = {
  sign_in_required: "Sign in again to continue.", email_verification_required: "Verify your email address first.",
  beta_not_approved: "Apply with Aplyvio is in a private beta and not enabled for this account yet.", beta_access_expired: "Your beta access has expired.",
  apply_unavailable: "Apply with Aplyvio is not available right now.", authorization_required: "Turn on one-click apply authorization first (In Progress → Authorization).",
  profile_incomplete: "Complete your essential profile details first.", resume_required: "Upload a résumé first.", resume_not_found: "That résumé is no longer in your profile.",
  resume_invalid: "Your résumé file could not be verified. Upload it again as a PDF or DOCX.", resume_download_failed: "Your résumé could not be read. Try again.",
  already_in_progress: "Aplyvio is already working on this application.", already_applied: "You already applied to this posting with Aplyvio.",
  internship_unavailable: "This internship is no longer available.", unsupported_application: "This employer’s form can’t be filled automatically yet. Use the employer’s site.",
  rate_limit_exceeded: "You’ve reached today’s application limit. Try again tomorrow.", answer_all_required: "Answer every required question first.",
  invalid_choice: "Choose one of the listed options.", choose_an_answer: "Answer each question first.", required_question: "This question is required.",
  live_view_unavailable: "The live browser isn’t available anymore. Press Retry to try again.", live_view_not_needed: "No verification is waiting right now.",
  not_retryable: "This application can’t be retried.", nothing_to_answer: "There’s nothing to answer for this application right now.",
  application_changed: "This application changed meanwhile. Refresh to see its latest state.", backend_unreachable: "Aplyvio’s application service can’t be reached. Try again.",
};
export class ApplyApiError extends Error {
  code: string; extra: Record<string, unknown>;
  constructor(code: string, extra: Record<string, unknown> = {}) { super(ERRORS[code] ?? "Something went wrong. Nothing was submitted."); this.code = code; this.extra = extra; }
}

export async function applyRequest<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ApplyApiError("sign_in_required");
  let res: Response;
  try {
    res = await fetch(endpoint() + path, { method: body === undefined ? "GET" : "POST", cache: "no-store", credentials: "omit", redirect: "error",
      headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000) });
  } catch { throw new ApplyApiError("backend_unreachable"); }
  const json = await res.json().catch(() => ({ error: "operation_failed" }));
  if (!res.ok || (json && typeof json.error === "string")) throw new ApplyApiError(typeof json.error === "string" ? json.error : "operation_failed", json);
  return json as T;
}

// One access check per signed-in account per page load, shared by every Apply button and the sidebar.
let cache: { userId: string; promise: Promise<ApplyAccess> } | null = null;
export function refreshApplyAccess() { cache = null; }
async function loadAccess(): Promise<ApplyAccess | null> {
  if (!oneClickEnabled()) return null;
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return null;
  if (!cache || cache.userId !== userId) cache = { userId, promise: applyRequest<ApplyAccess>("/access").catch(() => ({ allowed: false, reason: "unavailable" }) as ApplyAccess) };
  return cache.promise;
}
/** null while unknown, signed out or switched off. */
export function useApplyAccess(version = 0) {
  const [access, setAccess] = useState<ApplyAccess | null>(null);
  useEffect(() => {
    let active = true;
    if (version > 0) refreshApplyAccess();
    void loadAccess().then(a => { if (active) setAccess(a); });
    const { data } = supabase.auth.onAuthStateChange(() => { refreshApplyAccess(); void loadAccess().then(a => { if (active) setAccess(a); }); });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [version]);
  return access;
}

export const PROFILE_FIELD_LABEL: Record<string, string> = {
  first_name: "first name", last_name: "last name", contact_email: "contact email", phone: "phone", school: "school", degree_level: "degree",
  major: "major", graduation_year: "graduation year", onboarding: "onboarding",
};
export const formatWhen = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";


export type BatchApplyResult =
  | { internshipId: string; ok: true; run: ApplyRun }
  | { internshipId: string; ok: false; error: string };

export type BatchApplyResponse = {
  batchId: string;
  results: BatchApplyResult[];
};

export async function startBatchApply(
  internshipIds: string[],
  resumeId?: string
): Promise<BatchApplyResponse> {
  return applyRequest<BatchApplyResponse>("/batch", {
    internshipIds,
    resumeId,
  });
}
