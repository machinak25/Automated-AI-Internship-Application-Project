"use client";

import { useRef, useState, type DragEvent } from "react";
import { Download, FileText, LoaderCircle, Star, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { isSchemaError, SCHEMA_HELP } from "@/lib/db-errors";
import {
  MAX_RESUMES,
  MAX_RESUME_BYTES,
  RESUME_ACCEPT,
  deleteResume,
  formatBytes,
  getResumeUrl,
  resumeKind,
  setDefaultResume,
  uploadResume,
  validateResumeFile,
  type Resume,
} from "@/lib/resumes";
import { cn } from "@/lib/utils";
import { useSession } from "./session-provider";

type Status = { tone: "success" | "error"; text: string } | null;

function describe(error: { message: string; code?: string | null }) {
  if (isSchemaError(error)) return `${error.message}. ${SCHEMA_HELP}`;
  if (/row-level security|violates/i.test(error.message)) {
    return "Your account isn't allowed to do that. Check the Supabase policies in supabase/schema.sql.";
  }
  return error.message;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function ResumeManager({ compact = false }: { compact?: boolean }) {
  const { userId, resumes, reload } = useSession();
  const inputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);

  const atLimit = resumes.length >= MAX_RESUMES;

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;

    const problem = validateResumeFile(file);
    if (problem) {
      setStatus({ tone: "error", text: problem });
      return;
    }
    if (atLimit) {
      setStatus({ tone: "error", text: `You can keep up to ${MAX_RESUMES} resumes. Delete one first.` });
      return;
    }

    setUploading(true);
    setStatus(null);
    const { error } = await uploadResume(userId, file, resumes.length === 0);
    if (error) {
      setStatus({ tone: "error", text: describe(error) });
    } else {
      await reload();
      setStatus({ tone: "success", text: `${file.name} uploaded.` });
    }
    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (!uploading) void handleFiles(e.dataTransfer.files);
  }

  async function open(resume: Resume) {
    setBusyId(resume.id);
    const { url, error } = await getResumeUrl(resume);
    setBusyId(null);
    if (error || !url) {
      setStatus({ tone: "error", text: error ? describe(error) : "Couldn't open that file." });
      return;
    }
    window.open(url, "_blank", "noopener");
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
      await reload();
      setStatus({ tone: "success", text: `${resume.file_name} deleted.` });
    }
    setConfirmDeleteId(null);
    setBusyId(null);
  }

  return (
    <div className="space-y-4">
      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center rounded-xl border border-dashed px-6 text-center transition-colors duration-150",
          compact ? "py-8" : "py-10",
          dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white",
          atLimit && "opacity-60"
        )}
      >
        <span className="flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
          <Upload className="size-4.5" aria-hidden="true" />
        </span>
        <p className="mt-4 text-sm font-medium text-navy-900">
          {dragging ? "Drop to upload" : "Drag a file here, or"}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={RESUME_ACCEPT}
          className="sr-only"
          id="resume-upload"
          disabled={uploading || atLimit}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mt-3"
          loading={uploading}
          disabled={atLimit}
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
              const confirming = confirmDeleteId === resume.id;
              return (
                <li key={resume.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-navy-900">
                        {resume.file_name}
                      </p>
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
                        onClick={() => void remove(resume)}
                        className="bg-red-600 hover:bg-red-700"
                      >
                        Delete
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-0.5">
                      {busy && (
                        <LoaderCircle
                          className="mr-1 size-4 animate-spin text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                      {!resume.is_default && (
                        <IconButton
                          label="Make default"
                          disabled={busy}
                          onClick={() => void makeDefault(resume)}
                        >
                          <Star className="size-4" aria-hidden="true" />
                        </IconButton>
                      )}
                      <IconButton label="Open" disabled={busy} onClick={() => void open(resume)}>
                        <Download className="size-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        label="Delete"
                        disabled={busy}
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
