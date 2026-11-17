import { supabase } from "./supabase";
import { CONSENT_VERSION, validateReview, type ResumeDraft, type ReviewedField, type ReviewedEntry } from "../../supabase/functions/_shared/resume-contract";
export { CONSENT_VERSION, PROFILE_FIELDS, QUESTION_FIELDS, ENTRY_FIELDS, ENTRY_TYPES, validValue } from "../../supabase/functions/_shared/resume-contract";
export type { ResumeDraft, ReviewedField, ReviewedEntry, Fact, FieldKey } from "../../supabase/functions/_shared/resume-contract";

// Keep the existing upload/manual setup available until the backend is installed.
export const RESUME_PREFILL_ENABLED = process.env.NEXT_PUBLIC_RESUME_PREFILL_ENABLED === "true";
const MESSAGES: Record<string, string> = {
  parse_limit: "You’ve reached the processing limit. Try again tomorrow, or fill in your profile manually.",
  already_processing: "A resume is already processing. Wait a few minutes before trying again.",
  provider_busy: "The AI service is busy. Your file is safe; try again in a few minutes.",
  provider_unavailable: "The AI service is unavailable. Try again later or continue manually.",
  no_readable_text: "We couldn’t find readable text. Upload a PDF with selectable text or a DOCX file.",
  document_too_long: "For automatic parsing, use a resume of up to 12 pages and 40,000 characters.",
  document_too_complex: "This document is too complex to process. Try a simpler PDF or DOCX.",
  invalid_pdf: "This file could not be read as a PDF. Export it again and try uploading it.",
  invalid_docx: "This file could not be read as a DOCX. Save it again from Word and try uploading it.",
  unreadable_document: "We couldn’t read this document. Try an unlocked PDF or a new DOCX export.",
  not_configured: "Automatic parsing isn’t available yet. You can still upload and complete your profile manually.",
  resume_replaced: "This resume changed while you were reviewing. Process the replacement to continue.",
  answer_changed: "An answer changed while you were reviewing. Reload this page to review the latest values.",
  replacement_not_approved: "An existing answer needs explicit replacement approval.",
  declined_answer: "A question you declined has been protected. Leave it unchanged.",
  suggestions_unavailable: "These suggestions expired or are no longer available. Process your resume again.",
  authentication_required: "Please sign in again to process your resume.",
};
export function prefillError(code: string) {
  return MESSAGES[code] ?? "We couldn’t process this request. Your existing answers are safe. Try again or continue manually.";
}

/** `applied`: these suggestions were saved before (the same file within 7 days); the review can still save more. */
export type JobStatus = "ready" | "applied";
export async function processResume(resumeId: string, requestId: string, onProgress: (message: string) => void): Promise<{ jobId: string; draft: ResumeDraft; status: JobStatus }> {
  let action = "parse", jobId = requestId;
  const deadline = Date.now() + 110000;
  while (Date.now() < deadline) {
    const { data, error } = await supabase.functions.invoke("resume-prefill", {
      body: { action, resumeId, requestId: jobId, consent: CONSENT_VERSION }, timeout: 80000,
    });
    if (error) {
      if (error.context instanceof Response) {
        const result = await error.context.json().catch(() => ({}));
        // An undeployed function can return a generic 404 rather than our JSON error contract.
        // Show the unavailable state instead of implying a student's file was parsed or saved.
        throw new Error(prefillError(result.error ?? (error.context.status === 404 ? "not_configured" : "processing_failed")));
      }
      // A lost response may still have a completed job. Poll the same request ID.
      if (action === "parse") { action = "status"; onProgress("Checking your processing result…"); continue; }
      throw new Error(prefillError("provider_unavailable"));
    }
    if (data?.error) throw new Error(prefillError(data.error));
    jobId = data.jobId;
    if ((data.status === "ready" || data.status === "applied") && data.draft) return { jobId, draft: data.draft, status: data.status };
    if (data.status === "failed") throw new Error(prefillError(data.error ?? "processing_failed"));
    action = "status";
    onProgress("Extracting and checking your information…");
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error("Processing is taking longer than expected. Wait three minutes, then try again. Your resume and existing answers are safe.");
}

/**
 * `alreadyApplied` is only returned by the pre-0011 database function, which saved nothing for a job
 * that was saved before. `unchanged` counts reviewed answers that already matched what is saved.
 */
export type SaveResult = { fields: number; added: number; skipped: number; unchanged?: number; previouslyApplied?: boolean; alreadyApplied?: boolean };
export async function applyResumeReview(jobId: string, fields: ReviewedField[], entries: ReviewedEntry[]) {
  try { validateReview(fields, entries); }
  catch { throw new Error("Check the selected fields and add a title to every included experience."); }
  const { data, error } = await supabase.rpc("apply_resume_prefill", { p_job: jobId, p_fields: fields, p_entries: entries });
  if (error) throw new Error(prefillError(error.message));
  return data as SaveResult;
}

export async function loadReviewContext(userId: string) {
  const [p, q] = await Promise.all([
    supabase.from("profiles").select("full_name,first_name,last_name,contact_email,phone,city,state,school,degree_level,major,minor,graduation_month,graduation_year,gpa,linkedin_url,github_url,portfolio_url").eq("user_id", userId).maybeSingle(),
    supabase.from("questionnaire_responses").select("programming_languages,software_tools,technical_skills,certifications,languages_spoken,declined_questions").eq("user_id", userId).maybeSingle(),
  ]);
  if (p.error || q.error) throw new Error("Couldn’t load your current answers. Retry before reviewing suggestions.");
  return { profile: (p.data ?? {}) as Record<string, unknown>, questionnaire: (q.data ?? {}) as Record<string, unknown> };
}
