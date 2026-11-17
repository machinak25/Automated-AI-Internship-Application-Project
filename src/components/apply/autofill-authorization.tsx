"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { AUTOFILL_PERMISSION_TEXT, DISCOVERY_SOURCES, resumeShareText } from "@/lib/application-options";
import { createAutofillSession, grantAutofillPermission } from "@/lib/application-preferences";
import { describeDbError } from "@/lib/db-errors";
import { formatBytes, resumeKind } from "@/lib/resumes";

type Props = {
  employerName: string;
  jobTitle: string;
  applicationUrl: string;
  jobLocation?: string | null;
  /** Called with the new application_autofill_sessions id once the student has authorized. */
  onAuthorized?: (sessionId: string) => void;
};

const NO_RESUME = "none";

/**
 * The screen shown before Aplyvio fills an employer's application. The student chooses which saved
 * résumé (if any) may be sent to this employer, sees exactly where it goes, and explicitly authorizes.
 * Nothing is filled or uploaded until this is saved.
 */
export function AutofillAuthorization({ employerName, jobTitle, applicationUrl, jobLocation = null, onAuthorized }: Props) {
  const { userId, resumes } = useSession();
  const primary = resumes.find((r) => r.is_default) ?? resumes[0];
  const [resumeId, setResumeId] = useState<string>(primary?.id ?? NO_RESUME);
  const [source, setSource] = useState("applyra");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  let host = "";
  try { host = new URL(applicationUrl).host; } catch { /* invalid URL: shown below */ }
  const resume = resumes.find((r) => r.id === resumeId) ?? null;

  async function authorize() {
    if (!agreed) return setError("Tick the box to authorize autofill for this application.");
    setBusy(true);
    setError("");
    const created = await createAutofillSession(userId, {
      application_url: applicationUrl, employer_name: employerName, job_title: jobTitle, job_location: jobLocation,
      discovery_source: source, discovery_detail: null,
    });
    if (created.error || !created.id) {
      setBusy(false);
      return setError(created.error ? describeDbError(created.error) : "Could not start this application.");
    }
    const granted = await grantAutofillPermission(created.id, { applicationUrl, resume: resume ? { id: resume.id, storage_path: resume.storage_path } : null });
    setBusy(false);
    if (granted.error) return setError(describeDbError(granted.error));
    onAuthorized?.(created.id);
  }

  if (!host) return <Notice tone="error">This application link is not valid.</Notice>;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-navy-900">Let Aplyvio fill this application</h2>
        <p className="mt-1 text-sm text-slate-600">{jobTitle} at {employerName} · {host}</p>
      </div>

      <fieldset>
        <legend className="text-sm font-medium text-navy-900">Résumé to send to {employerName}</legend>
        <div className="mt-2 space-y-2">
          {resumes.map((r) => (
            <label key={r.id} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 has-[:checked]:border-brand-500">
              <input type="radio" name="resume" value={r.id} checked={resumeId === r.id} onChange={() => setResumeId(r.id)} />
              <FileText className="size-4 text-slate-500" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium text-navy-900">{r.file_name}</span>
                <span className="block text-[12px] text-slate-500">
                  {[resumeKind(r), formatBytes(r.file_size), r.label, r.is_default ? "Primary" : null].filter(Boolean).join(" · ")}
                </span>
              </span>
            </label>
          ))}
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 has-[:checked]:border-brand-500">
            <input type="radio" name="resume" value={NO_RESUME} checked={resumeId === NO_RESUME} onChange={() => setResumeId(NO_RESUME)} />
            <span className="text-sm text-slate-700">Don&apos;t send a résumé (I&apos;ll attach one myself)</span>
          </label>
        </div>
        {!resumes.length && <p className="mt-2 text-[13px] text-slate-500">You have no saved résumé yet. Add one in your profile to have it attached for you.</p>}
      </fieldset>

      <Select id="discovery_source" label="How did you find this opportunity?" options={DISCOVERY_SOURCES} value={source}
        onChange={(e) => setSource(e.target.value)} hint="Used only to answer “How did you hear about us?” truthfully." />

      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-[13px] leading-6 text-slate-700">
        <p>{AUTOFILL_PERMISSION_TEXT}</p>
        {resume && <p className="mt-2 font-medium text-navy-900">{resumeShareText(resume.file_name, host)}</p>}
        <p className="mt-2">Legal, consent and demographic questions, and any AI-written answers, still wait for your decision.</p>
      </div>

      <label className="flex items-start gap-3 text-sm text-navy-900">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>I authorize Aplyvio to fill this application on {host}{resume ? ` and to send my résumé “${resume.file_name}” to it` : ""}.</span>
      </label>

      {error && <Notice tone="error">{error}</Notice>}
      <Button type="button" onClick={authorize} loading={busy} disabled={!agreed}>Authorize and continue</Button>
    </div>
  );
}
