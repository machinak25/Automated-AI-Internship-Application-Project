import { supabase } from "./supabase";

export type Resume = {
  id: string;
  file_name: string;
  storage_path: string;
  file_size: number;
  mime_type: string;
  label: string | null;
  is_default: boolean;
  created_at: string;
};

export const RESUME_COLUMNS =
  "id, file_name, storage_path, file_size, mime_type, label, is_default, created_at";

export const RESUME_BUCKET = "resumes";
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const MAX_RESUMES = 5;

const ACCEPTED: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

// Only definitive PostgreSQL validation/permission failures justify file cleanup.
// HTTP/representation/network errors may arrive after a successful commit.
const definitiveDbFailure = (code: string | undefined) => /^(22|23|42|44)[0-9A-Z]{3}$/.test(code ?? "");

export const RESUME_ACCEPT = ".pdf,.docx";

function extensionOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

/** Returns an error message, or null when the file is acceptable. */
export function validateResumeFile(file: File): string | null {
  const ext = extensionOf(file.name);
  if (!Object.hasOwn(ACCEPTED, ext)) return "Upload a PDF or Word (.docx) file.";
  if (file.type && file.type !== "application/octet-stream" && file.type !== ACCEPTED[ext]) return "The file type doesn’t match its extension. Export a PDF or DOCX and try again.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_RESUME_BYTES) {
    return `Files must be ${formatBytes(MAX_RESUME_BYTES)} or smaller.`;
  }
  return null;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resumeKind(resume: Resume) {
  return resume.mime_type === ACCEPTED.pdf ? "PDF" : "Word";
}

export async function uploadResume(userId: string, file: File, isDefault: boolean) {
  const problem = await validateResumeContents(file);
  if (problem) return { resume: null, error: { message: problem } };
  const ext = extensionOf(file.name);
  const mime = ACCEPTED[ext];
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(RESUME_BUCKET)
    .upload(path, file, { contentType: mime, upsert: false, cacheControl: "3600" });

  if (uploadError) return { resume: null, error: uploadError };

  const { data, error: insertError } = await supabase.from("resumes").insert({
    user_id: userId,
    file_name: file.name,
    storage_path: path,
    file_size: file.size,
    mime_type: mime,
    is_default: isDefault,
  }).select(RESUME_COLUMNS).single();

  if (insertError) {
    if (definitiveDbFailure(insertError.code)) {
      try { await supabase.storage.from(RESUME_BUCKET).remove([path]); } catch { /* original failure stays visible */ }
    }
    return { resume: null, error: insertError };
  }

  return { resume: data as Resume, error: null };
}

async function validateResumeContents(file: File) {
  const problem = validateResumeFile(file);
  if (problem) return problem;
  const bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const pdf = new TextDecoder().decode(bytes) === "%PDF-";
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  return extensionOf(file.name) === "pdf" ? (pdf ? null : "That file isn’t a valid PDF.") : (zip ? null : "That file isn’t a valid DOCX.");
}

/** Upload first, swap metadata conditionally, then retire the old object. Never delete first. */
export async function replaceResume(userId: string, previous: Resume, file: File) {
  const problem = await validateResumeContents(file);
  if (problem) return { resume: null, error: { message: problem } };
  const ext = extensionOf(file.name), mime = ACCEPTED[ext];
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await supabase.storage.from(RESUME_BUCKET).upload(path, file, { contentType: mime, upsert: false });
  if (uploadError) return { resume: null, error: uploadError };
  const { data, error } = await supabase.from("resumes").update({ storage_path: path, file_name: file.name, file_size: file.size, mime_type: mime })
    .eq("id", previous.id).eq("user_id", userId).eq("storage_path", previous.storage_path).select(RESUME_COLUMNS).maybeSingle();
  if (error || !data) {
    // Unknown network outcomes retain both objects: a committed replacement must stay readable.
    if (!error || definitiveDbFailure(error.code)) {
      try { await supabase.storage.from(RESUME_BUCKET).remove([path]); } catch { /* retain original metadata */ }
    }
    return { resume: null, error: error ?? { message: "This resume changed in another tab. Reload and try again." } };
  }
  try { await supabase.storage.from(RESUME_BUCKET).remove([previous.storage_path]); } catch { /* replacement is already committed */ }
  return { resume: data as Resume, error: null };
}

export async function deleteResume(resume: Resume) {
  const { error } = await supabase.from("resumes").delete().eq("id", resume.id);
  if (error) return { error };
  await supabase.storage.from(RESUME_BUCKET).remove([resume.storage_path]);
  return { error: null };
}

export async function setDefaultResume(userId: string, resumeId: string) {
  const clear = await supabase
    .from("resumes")
    .update({ is_default: false })
    .eq("user_id", userId)
    .eq("is_default", true);
  if (clear.error) return { error: clear.error };

  const set = await supabase.from("resumes").update({ is_default: true }).eq("id", resumeId);
  return { error: set.error };
}

export function isPdf(resume: Resume) {
  return resume.mime_type === ACCEPTED.pdf;
}

/** A short-lived private link for viewing or downloading the file. */
export async function getResumeUrl(resume: Resume, expiresInSeconds = 600) {
  const { data, error } = await supabase.storage
    .from(RESUME_BUCKET)
    .createSignedUrl(resume.storage_path, expiresInSeconds);
  if (error) return { url: null, error };
  return { url: data.signedUrl, error: null };
}
