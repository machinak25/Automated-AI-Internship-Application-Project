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

export const RESUME_ACCEPT = ".pdf,.docx";

function extensionOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

/** Returns an error message, or null when the file is acceptable. */
export function validateResumeFile(file: File): string | null {
  const ext = extensionOf(file.name);
  if (!(ext in ACCEPTED)) return "Upload a PDF or Word (.docx) file.";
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
  const ext = extensionOf(file.name);
  const mime = ACCEPTED[ext];
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(RESUME_BUCKET)
    .upload(path, file, { contentType: mime, upsert: false, cacheControl: "3600" });

  if (uploadError) return { error: uploadError };

  const { error: insertError } = await supabase.from("resumes").insert({
    user_id: userId,
    file_name: file.name,
    storage_path: path,
    file_size: file.size,
    mime_type: mime,
    is_default: isDefault,
  });

  if (insertError) {
    // Don't leave an orphaned file behind if the record couldn't be written.
    await supabase.storage.from(RESUME_BUCKET).remove([path]);
    return { error: insertError };
  }

  return { error: null };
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
