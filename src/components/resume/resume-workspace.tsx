"use client";

import { useState } from "react";
import { FileCheck2, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";
import { ResumeManager } from "@/components/app/resume-manager";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { RESUME_PREFILL_ENABLED, loadReviewContext, processResume, type JobStatus, type ResumeDraft } from "@/lib/resume-prefill";
import { describeSaveResult, type ReviewContext } from "@/lib/resume-review";
import type { Resume } from "@/lib/resumes";
import { useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { ResumeReview } from "./resume-review";

export function ResumeWorkspace({ onContinue, onPhaseChange, requireResume = false }: { onContinue?: () => void; requireResume?: boolean; onPhaseChange?: (phase: "upload" | "extract" | "review" | "missing") => void }) {
  const { userId, resumes, reload } = useSession();
  const [selected, setSelected] = useState<Resume | null>(null);
  const [consentedFile, setConsentedFile] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");
  const [review, setReview] = useState<{ jobId: string; draft: ResumeDraft; status: JobStatus; context: ReviewContext } | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  useUnsavedGuard(busy || uploading);
  const active = resumes.find(r => r.id === selected?.id) ?? resumes.find(r => r.is_default) ?? resumes[0];
  // Consent belongs to this exact saved object, not whichever file becomes the next default.
  const fileIdentity = active ? `${active.id}:${active.storage_path}` : null;
  const consent = fileIdentity !== null && consentedFile === fileIdentity;
  const setConsent = (checked: boolean) => setConsentedFile(checked ? fileIdentity : null);
  async function process() {
    if (!RESUME_PREFILL_ENABLED || !active || !consent || busy || uploading) return;
    setBusy(true); setError(""); setSaved(null); setProgress("Reading your resume and extracting information…");
    onPhaseChange?.("extract");
    try {
      const result = await processResume(active.id, crypto.randomUUID(), setProgress);
      const context = await loadReviewContext(userId);
      setReview({ ...result, context });
      onPhaseChange?.("review");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t process this resume. Try again."); onPhaseChange?.("upload"); }
    finally { setBusy(false); }
  }
  if (review) return <ResumeReview key={review.jobId} {...review} onCancel={() => { setReview(null); onPhaseChange?.("upload"); }} onSaved={async result => {
    await reload();
    setReview(null);
    setSaved(describeSaveResult(result));
    onPhaseChange?.("missing");
  }} />;
  return <div className="space-y-5">
    {onContinue && <div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">A head start, in your own words</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-navy-900">Start with your resume</h1>
      <p className="mt-3 text-sm leading-7 text-slate-500">Upload once. Review what we find. Then fill in only what’s missing.</p></div>}
    <ResumeManager compact={!!onContinue} disabled={busy} onUploadingChange={setUploading}
      onUploaded={resume => { setSelected(resume); setConsent(false); setReview(null); setSaved(null); setError(""); onPhaseChange?.("upload"); }} />
    <Card id="extract" tone="sage" className="scroll-mt-24 p-5 sm:p-7">
      <div className="flex items-center gap-2"><Sparkles className="size-4 text-brand-700" /><h2 className="text-sm font-semibold text-navy-900">Fill your profile from your resume</h2></div>
      <p className="mt-2 text-sm leading-6 text-slate-600">Uploading saves the file. To fill your profile and questions, extract its information, review the suggested answers, then save them. We can suggest contact details, education, experience and skills. Existing answers stay unchanged unless you approve replacing them.</p>
      {active ? <p className="mt-3 break-words text-xs font-medium text-navy-900">Selected resume: {active.file_name}. You can use this saved file without uploading it again.</p>
        : <p className="mt-3 text-xs text-slate-500">Upload a readable PDF or DOCX above to get started.</p>}
      {!RESUME_PREFILL_ENABLED ? <Notice tone="info" className="mt-4">Resume extraction is not available on this website yet. Uploading still saves your file privately, but it does not fill your profile. You can keep editing your profile and questions manually.</Notice> : <>
      {resumes.length > 1 && <div className="mt-4"><label htmlFor="resume-to-parse" className="text-xs font-semibold text-slate-600">Choose a resume to process</label>
        <select id="resume-to-parse" className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm" value={active?.id ?? ""} disabled={busy || uploading}
          onChange={e => { setSelected(resumes.find(r => r.id === e.target.value) ?? null); setConsent(false); setSaved(null); setError(""); }}>
          {resumes.map(r => <option value={r.id} key={r.id}>{r.file_name}</option>)}
        </select></div>}
      <label className="mt-4 flex items-start gap-3 rounded-2xl border border-brand-200 bg-white p-4 text-xs leading-6 text-slate-600">
        <input type="checkbox" className="mt-1.5 size-4 shrink-0 accent-emerald-700" checked={consent} disabled={busy || uploading} onChange={e => setConsent(e.target.checked)} />
        <span>I agree to send the text of my selected resume, including contact details, to OpenAI to suggest profile answers. This is optional. OpenAI API data is not used for training by default; abuse-monitoring logs may retain content for up to 30 days. Suggestions are kept privately in Aplyvio for review for 7 days. I can fill in my profile manually instead. <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener noreferrer" className="font-semibold underline">Read OpenAI’s data policy</a>.</span>
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3"><Button type="button" disabled={!active || !consent || uploading || busy} loading={busy} onClick={() => void process()}>Extract my information</Button>
        <span className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="size-4" />Private · Review before saving</span></div>
      {busy && <div role="status" aria-live="polite" className="mt-4 flex items-center gap-3 rounded-xl bg-white p-4 text-sm text-navy-900"><LoaderCircle className="size-5 animate-spin" />{progress}</div>}
      <p className="mt-3 text-xs leading-5 text-slate-500">Up to 3 processing attempts per day. Scanned images and locked PDFs need a readable PDF or DOCX export. Resume parsing never sends applications.</p>
      <p className="mt-2 text-xs leading-5 text-slate-500">Eligibility, sponsorship, availability, consent and demographic answers always need your own input.</p>
      </>}
    </Card>
    {error && <Notice tone="error">{error}</Notice>}
    {saved && <Notice tone={saved.tone}><span className="flex items-start gap-2"><FileCheck2 className="size-5 shrink-0" />{saved.text} You can edit these answers in your profile and questionnaire.</span></Notice>}
    {onContinue && requireResume && !active && <Notice tone="info">A resume is required before you can continue. Upload a PDF or DOCX above.</Notice>}
    {onContinue && <div className="flex flex-wrap justify-end gap-3"><Button type="button" variant="secondary" disabled={busy || uploading || (requireResume && !active)} onClick={onContinue}>
      {saved ? "Complete missing questions" : requireResume ? "Continue without extraction" : "Continue manually"}</Button></div>}
  </div>;
}
