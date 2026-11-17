// Backend résumé retrieval for autofill (Node). Uses a Supabase client acting AS THE STUDENT (their JWT),
// so the existing row-level security on public.resumes and the storage policy on the private `resumes`
// bucket decide what can be read. Never a service-role client. Files stay in memory (no temp files) and
// their contents are never logged.
import { createHash } from 'node:crypto';

export const RESUME_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const COLUMNS = 'id, file_name, storage_path, file_size, mime_type, label, is_default, created_at';

export class ResumeError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const extensionOf = name => String(name).split('.').pop()?.toLowerCase() ?? '';

/** The student's résumés (RLS: only their own rows are visible). */
export async function listResumes(client) {
  const { data, error } = await client.from('resumes').select(COLUMNS).order('created_at', { ascending: false });
  if (error) throw new ResumeError('resume_list_failed', 'Could not load your saved résumés.');
  return data ?? [];
}

/** The résumé the student picked, or their primary (default) résumé, or their newest one. */
export function chooseResume(resumes, resumeId = null) {
  if (!resumes.length) throw new ResumeError('no_resume', 'Upload a résumé to your Applyra profile first.');
  if (resumeId) {
    const chosen = resumes.find(r => r.id === resumeId);
    if (!chosen) throw new ResumeError('resume_not_found', 'That résumé is no longer in your profile.');
    return chosen;
  }
  return resumes.find(r => r.is_default) ?? resumes[0];
}

/** Check the bytes really are the PDF/DOCX the record says they are. */
export function verifyResumeBytes(record, buffer) {
  const ext = extensionOf(record.file_name);
  if (!Object.hasOwn(RESUME_MIME, ext) || record.mime_type !== RESUME_MIME[ext]) throw new ResumeError('file_invalid', 'Only PDF and DOCX résumés can be attached.');
  if (!buffer.length || buffer.length > MAX_RESUME_BYTES) throw new ResumeError('file_invalid', 'The résumé file is empty or too large.');
  if (record.file_size && buffer.length !== Number(record.file_size)) throw new ResumeError('file_invalid', 'The stored résumé does not match its record.');
  const isPdf = buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  const isZip = buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  if (ext === 'pdf' ? !isPdf : !(isZip && buffer.includes(Buffer.from('word/document.xml')))) {
    throw new ResumeError('file_invalid', `The stored file is not a valid ${ext.toUpperCase()}.`);
  }
}

/**
 * Download the résumé the student authorized for this application, after checking the authorization:
 * autofill permission + résumé sharing granted, the same file version (storage path), owned by this student.
 * Returns { buffer, name, mimeType, size, sha256, resumeId } — original filename, MIME type and bytes.
 */
export async function downloadAuthorizedResume(client, { userId, session }) {
  if (!session?.autofillPermissionAt || !session.resumeShareAuthorizedAt || !session.selectedResumeId || !session.authorizedOrigin) {
    throw new ResumeError('not_authorized', 'You have not authorized sharing a résumé with this employer.');
  }
  const record = (await listResumes(client)).find(r => r.id === session.selectedResumeId);
  if (!record) throw new ResumeError('resume_missing', 'The résumé you authorized is no longer in your profile.');
  if (record.storage_path !== session.selectedResumePath) {
    throw new ResumeError('resume_changed', 'That résumé was replaced after you authorized it. Please review and authorize again.');
  }
  if (record.storage_path.split('/')[0] !== userId) throw new ResumeError('not_owner', 'That résumé does not belong to this account.');
  const { data, error } = await client.storage.from('resumes').download(record.storage_path);
  if (error || !data) throw new ResumeError('download_failed', 'Could not retrieve your résumé from storage.');
  const buffer = Buffer.from(await data.arrayBuffer());
  verifyResumeBytes(record, buffer);
  return { buffer, name: record.file_name, mimeType: record.mime_type, size: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'), resumeId: record.id };
}

/** What the browser side may do with the file: only this exact file, only to this origin. */
export function resumeShareFor(session, file) {
  return { origin: session.authorizedOrigin, resumeId: file.resumeId, fileName: file.name, mimeType: file.mimeType, sha256: file.sha256 };
}
