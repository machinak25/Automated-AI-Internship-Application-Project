"use client";

import { useState } from "react";
import { FileCheck2, LoaderCircle, ShieldCheck, Sparkles } from "lucide-react";
import { ResumeManager } from "@/components/app/resume-manager";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { RESUME_PREFILL_ENABLED, loadReviewContext, processResume, type ResumeDraft } from "@/lib/resume-prefill";
import type { ReviewContext } from "@/lib/resume-review";
import type { Resume } from "@/lib/resumes";
import { useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { ResumeReview } from "./resume-review";

export function ResumeWorkspace({ onContinue, onPhaseChange }: { onContinue?: () => void; onPhaseChange?: (phase: "upload" | "extract" | "review" | "missing") => void }) {
  const { userId, resumes, reload } = useSession();
  const [selected, setSelected] = useState<Resume | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");
  const [review, setReview] = useState<{ jobId: string; draft: ResumeDraft; context: ReviewContext } | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  useUnsavedGuard(busy || uploading);
  const active = resumes.find(r => r.id === selected?.id) ?? resumes.find(r => r.is_default) ?? resumes[0];
  async function process() {
    if (!active || !consent || busy || uploading) return;
    setBusy(true); setError(""); setSaved(""); setProgress("Reading your resume and extracting information…");
    onPhaseChange?.("extract");
    try {
      const result = await processResume(active.id, crypto.randomUUID(), setProgress);
      const context = await loadReviewContext(userId);
      setReview({ ...result, context });
      onPhaseChange?.("review");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t process this resume. Try again."); onPhaseChange?.("upload"); }
    finally { setBusy(false); }
  }
  if (!RESUME_PREFILL_ENABLED) return <ResumeManager />;
  if (review) return <ResumeReview key={review.jobId} {...review} onCancel={() => { setReview(null); onPhaseChange?.("upload"); }} onSaved={async result => {
    await reload();
    setReview(null);
    setSaved(`Saved ${result.fields} reviewed answers and ${result.added} new entries. ${result.skipped} matching entries were preserved.`);
    onPhaseChange?.("missing");
  }} />;
  return <div className="space-y-5">
    {onContinue && <div><p className="text-xs font-bold uppercase tracking-widest text-brand-700">A head start, in your own words</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-navy-900">Start with your resume</h1>
      <p className="mt-3 text-sm leading-7 text-slate-500">Upload once. Review what we find. Then fill in only what’s missing.</p></div>}
    <ResumeManager compact={!!onContinue} disabled={busy} onUploadingChange={setUploading}
      onUploaded={resume => { setSelected(resume); setReview(null); setSaved(""); setError(""); onPhaseChange?.("upload"); }} />
    <Card tone="sage" className="p-5 sm:p-7">
      <div className="flex items-center gap-2"><Sparkles className="size-5 text-brand-700" /><h2 className="font-extrabold text-navy-900">Turn your resume into a head start</h2></div>
      <p className="mt-2 text-sm leading-6 text-slate-600">We’ll suggest contact details, education, experience and skills. Nothing is saved to your profile until you review and confirm it.</p>
      {resumes.length > 1 && <div className="mt-4"><label htmlFor="resume-to-parse" className="text-xs font-semibold text-slate-600">Choose a resume to process</label>
        <select id="resume-to-parse" className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm" value={active?.id ?? ""} disabled={busy || uploading}
          onChange={e => { setSelected(resumes.find(r => r.id === e.target.value) ?? null); setSaved(""); }}>
          {resumes.map(r => <option value={r.id} key={r.id}>{r.file_name}</option>)}
        </select></div>}
      <label className="mt-4 flex items-start gap-3 rounded-2xl border border-brand-200 bg-white p-4 text-xs leading-6 text-slate-600">
        <input type="checkbox" className="mt-1.5 size-4 shrink-0 accent-emerald-700" checked={consent} disabled={busy || uploading} onChange={e => setConsent(e.target.checked)} />
        <span>I agree to send the text of my selected resume, including contact details, to OpenAI to suggest profile answers. This is optional. OpenAI API data is not used for training by default; abuse-monitoring logs may retain content for up to 30 days. Suggestions are kept privately in Applyra for review for 7 days. I can fill in my profile manually instead. <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener noreferrer" className="font-semibold underline">Read OpenAI’s data policy</a>.</span>
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3"><Button type="button" disabled={!active || !consent || uploading || busy} loading={busy} onClick={() => void process()}>Extract my information</Button>
        <span className="flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="size-4" />Private · Review before saving</span></div>
      {busy && <div role="status" aria-live="polite" className="mt-4 flex items-center gap-3 rounded-xl bg-white p-4 text-sm text-navy-900"><LoaderCircle className="size-5 animate-spin" />{progress}</div>}
      <p className="mt-3 text-xs leading-5 text-slate-500">Up to 3 processing attempts per day. Scanned images and locked PDFs need a readable PDF or DOCX export. Resume parsing never sends applications.</p>
    </Card>
    {error && <Notice tone="error">{error}</Notice>}
    {saved && <Notice tone="success"><span className="flex items-start gap-2"><FileCheck2 className="size-5 shrink-0" />{saved} You can edit these answers in your profile and questionnaire.</span></Notice>}
    {onContinue && <div className="flex flex-wrap justify-end gap-3"><Button type="button" variant="secondary" disabled={busy || uploading} onClick={onContinue}>
      {saved ? "Complete missing questions" : "Continue manually"}</Button></div>}
  </div>;
}
