"use client";

import { useRef, useState, type DragEvent } from "react";
import {
  ExternalLink,
  Eye,
  FileText,
  LoaderCircle,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { describeDbError } from "@/lib/db-errors";
import {
  MAX_RESUMES,
  MAX_RESUME_BYTES,
  RESUME_ACCEPT,
  deleteResume,
  formatBytes,
  getResumeUrl,
  isPdf,
  resumeKind,
  replaceResume,
  setDefaultResume,
  uploadResume,
  validateResumeFile,
  type Resume,
} from "@/lib/resumes";
import { cn } from "@/lib/utils";
import { useSession } from "./session-provider";

type Status = { tone: "success" | "error"; text: string } | null;

const describe = describeDbError;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function ResumeManager({
  compact = false,
  disabled = false,
  onUploadingChange,
  onUploaded,
}: {
  compact?: boolean;
  disabled?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  onUploaded?: (resume: Resume) => void;
}) {
  const { userId, resumes, reload } = useSession();
  const inputRef = useRef<HTMLInputElement>(null);
  const replacementRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [preview, setPreview] = useState<{ id: string; url: string; name: string } | null>(null);
  const [replacing, setReplacing] = useState<Resume | null>(null);

  const atLimit = resumes.length >= MAX_RESUMES;

  async function handleFiles(files: FileList | null, replacement: Resume | null = null) {
    if (disabled || uploading) return;
    const file = files?.[0];
    if (!file) return;

    const problem = validateResumeFile(file);
    if (problem) {
      setStatus({ tone: "error", text: problem });
      return;
    }
    if (atLimit && !replacement) {
      setStatus({ tone: "error", text: `You can keep up to ${MAX_RESUMES} resumes. Delete one first.` });
      return;
    }

    setUploading(true);
    onUploadingChange?.(true);
    setStatus(null);
    try {
      const result = replacement ? await replaceResume(userId, replacement, file) : await uploadResume(userId, file, resumes.length === 0);
      const { error } = result;
      if (error) {
        setStatus({ tone: "error", text: describe(error) });
      } else {
        await reload();
        if (preview?.id === replacement?.id) setPreview(null);
        if (result.resume) onUploaded?.(result.resume);
        setStatus({ tone: "success", text: `${file.name} ${replacement ? "replaced" : "uploaded"}.` });
      }
    } catch {
      setStatus({ tone: "error", text: "Couldn't upload your resume. Please try again." });
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
      if (inputRef.current) inputRef.current.value = "";
      if (replacementRef.current) replacementRef.current.value = "";
      setReplacing(null);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (!disabled && !uploading) void handleFiles(e.dataTransfer.files);
  }

  /** Opens the file in a new tab. The tab is opened before the network call so popup blockers allow it. */
  async function open(resume: Resume) {
    const tab = window.open("", "_blank");
    setBusyId(resume.id);
    const { url, error } = await getResumeUrl(resume);
    setBusyId(null);
    if (error || !url) {
      tab?.close();
      setStatus({ tone: "error", text: error ? describe(error) : "Couldn't open that file." });
      return;
    }
    if (tab) tab.location.assign(url);
    else window.location.assign(url);
  }

  /** Shows a PDF inline below the list. */
  async function togglePreview(resume: Resume) {
    if (preview?.id === resume.id) {
      setPreview(null);
      return;
    }
    setBusyId(resume.id);
    const { url, error } = await getResumeUrl(resume);
    setBusyId(null);
    if (error || !url) {
      setStatus({ tone: "error", text: error ? describe(error) : "Couldn't load that file." });
      return;
    }
    setPreview({ id: resume.id, url, name: resume.file_name });
  }

  async function makeDefault(resume: Resume) {
    setBusyId(resume.id);
    setStatus(null);
    const { error } = await setDefaultResume(userId, resume.id);
    if (error) setStatus({ tone: "error", text: describe(error) });
    else await reload();
    setBusyId(null);
  }

  async function remove(resume: Resume) {
    setBusyId(resume.id);
    setStatus(null);
    const { error } = await deleteResume(resume);
    if (error) {
      setStatus({ tone: "error", text: describe(error) });
    } else {
      if (preview?.id === resume.id) setPreview(null);
      await reload();
      setStatus({ tone: "success", text: `${resume.file_name} deleted.` });
    }
    setConfirmDeleteId(null);
    setBusyId(null);
  }

  return (
    <div className="space-y-4">
      <input ref={replacementRef} type="file" accept={RESUME_ACCEPT} aria-label="Replace your resume" className="sr-only" disabled={disabled || uploading}
        onChange={e => void handleFiles(e.target.files, replacing)} />
      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center rounded-3xl border-2 border-dashed px-5 text-center transition-colors duration-150",
          compact ? "py-9" : "py-14",
          dragging ? "border-brand-500 bg-brand-50" : "border-brand-200 bg-white",
          (disabled || atLimit) && "opacity-60"
        )}
      >
        <span className="flex size-16 -rotate-6 items-center justify-center rounded-[22px] bg-[#eee9fa] text-[#6b5891]">
          <Upload className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-6 text-lg font-extrabold tracking-tight text-navy-900">
          {dragging ? "Drop to upload" : "Drag a file here, or"}
        </p>
        <input
          ref={inputRef}
          type="file"
          aria-label="Upload your resume"
          accept={RESUME_ACCEPT}
          className="sr-only"
          id="resume-upload"
          disabled={disabled || uploading || atLimit}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mt-3"
          loading={uploading}
          disabled={disabled || atLimit}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? "Uploading…" : "Choose a file"}
        </Button>
        <p className="mt-3 text-[12px] text-slate-500">
          PDF or Word (.docx), up to {formatBytes(MAX_RESUME_BYTES)}. Stored privately to your
          account.
        </p>
      </div>

      {status && <Notice tone={status.tone}>{status.text}</Notice>}

      {/* List */}
      {resumes.length > 0 && (
        <Card>
          <ul className="divide-y divide-slate-200">
            {resumes.map((resume) => {
              const busy = busyId === resume.id;
              const actionDisabled = disabled || uploading || busy;
              const confirming = confirmDeleteId === resume.id;
              return (
                <li key={resume.id} className="flex flex-wrap items-center gap-3 px-5 py-5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void (isPdf(resume) ? togglePreview(resume) : open(resume))}
                        disabled={actionDisabled}
                        title={isPdf(resume) ? "Preview" : "Open"}
                        className="truncate rounded text-left text-sm font-medium text-navy-900 outline-none hover:text-brand-700 hover:underline focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60"
                      >
                        {resume.file_name}
                      </button>
                      {resume.is_default && (
                        <span className="shrink-0 rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] text-slate-500">
                      {resumeKind(resume)} · {formatBytes(resume.file_size)} · Added{" "}
                      {formatDate(resume.created_at)}
                    </p>
                  </div>

                  {confirming ? (
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="text-slate-600">Delete this file?</span>
                      <Button
                        type="button"
                        size="sm"
                        loading={busy}
                        disabled={disabled || uploading}
                        onClick={() => void remove(resume)}
                        className="bg-red-600 hover:bg-red-700"
                      >
                        Delete
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={actionDisabled}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Button type="button" variant="secondary" size="sm" disabled={actionDisabled}
                        onClick={() => { setReplacing(resume); replacementRef.current?.click(); }}>
                        Replace
                      </Button>
                      {busy && (
                        <LoaderCircle
                          className="mr-1 size-4 animate-spin text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                      {isPdf(resume) && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={actionDisabled}
                          aria-expanded={preview?.id === resume.id}
                          onClick={() => void togglePreview(resume)}
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          {preview?.id === resume.id ? "Hide" : "Preview"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={actionDisabled}
                        onClick={() => void open(resume)}
                      >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                        Open
                      </Button>
                      {!resume.is_default && (
                        <IconButton
                          label="Make default"
                          disabled={actionDisabled}
                          onClick={() => void makeDefault(resume)}
                        >
                          <Star className="size-4" aria-hidden="true" />
                        </IconButton>
                      )}
                      <IconButton
                        label="Delete"
                        disabled={actionDisabled}
                        onClick={() => setConfirmDeleteId(resume.id)}
                        danger
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* Inline PDF preview */}
      {preview && (
        <Card className="animate-fade-in overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
            <p className="truncate text-sm font-medium text-navy-900">{preview.name}</p>
            <div className="flex items-center gap-1">
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-slate-600 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Open in new tab
              </a>
              <IconButton label="Close preview" onClick={() => setPreview(null)}>
                <X className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          <iframe
            key={preview.url}
            src={preview.url}
            title={`Preview of ${preview.name}`}
            className="h-[70vh] w-full bg-slate-100"
          />
          <p className="border-t border-slate-200 px-5 py-2 text-[12px] text-slate-500">
            This preview link is private and expires after 10 minutes. Click Preview again to
            refresh it.
          </p>
        </Card>
      )}

      {!compact && resumes.length === 0 && (
        <p className="text-[13px] text-slate-500">
          No resume on file yet. Your first upload becomes the default used for applications.
        </p>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex size-8 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50",
        danger
          ? "text-slate-400 hover:bg-red-50 hover:text-red-600"
          : "text-slate-400 hover:bg-slate-100 hover:text-navy-900"
      )}
    >
      {children}
    </button>
  );
}
