"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { QuestionnaireEditor } from "@/components/profile/questionnaire-editor";
import { ResumeWorkspace } from "@/components/resume/resume-workspace";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { saveProfile } from "@/lib/profile";
import { ONBOARDING_STEP_COUNT, SECTION_META, missingAnswers } from "@/lib/setup";
import { voiceAvailableFor } from "@/lib/voice-onboarding";
import { GuidedQuestions } from "./guided-questions";
import { OnboardingFlow } from "./onboarding-flow";

export function ResumeFirstOnboarding() {
  const session = useSession(), router = useRouter();
  const voiceOn = voiceAvailableFor(session.userId);
  const [stage, setStage] = useState<"resume" | "basics" | "questions" | "ready">(() =>
    session.resumes.length > 0 && session.profile?.onboarding_step === ONBOARDING_STEP_COUNT && !session.profile.onboarding_completed_at ? "questions" : "resume");
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  // Every required answer the resume did not supply must be answered here (or explicitly declined where offered).
  const missing = missingAnswers(session);
  const [phase, setPhase] = useState<"upload" | "extract" | "review" | "missing">("upload");
  const activePhase = stage === "ready" ? 4 : stage !== "resume" ? 3 : ["upload", "extract", "review", "missing"].indexOf(phase);
  async function finish() {
    if (saving || missing.length > 0 || session.resumes.length === 0) return;
    setSaving(true); setError("");
    try {
      const { profile, error } = await saveProfile(session.userId, { onboarding_step: ONBOARDING_STEP_COUNT,
        onboarding_completed_at: session.profile?.onboarding_completed_at ?? new Date().toISOString() });
      if (error || !profile) throw new Error("Couldn’t save your progress. Try again; your answers are safe.");
      session.setProfile(profile); setStage("ready");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t finish setup."); }
    finally { setSaving(false); }
  }
  return <div className="mx-auto w-full max-w-3xl space-y-7">
    <ol aria-label="Resume setup steps" className="grid grid-cols-5 gap-1 rounded-2xl border border-slate-200 bg-white p-4 text-center text-[10px] font-semibold text-slate-500 sm:text-xs">
      {["Upload", "Extract", "Review", "Missing questions", "Ready"].map((name, i) => <li key={name} aria-current={activePhase === i ? "step" : undefined} className="min-w-0 break-words px-1"><span className={`mx-auto mb-2 flex size-6 items-center justify-center rounded-full ${activePhase === i ? "bg-navy-900 text-white" : "bg-brand-50 text-brand-700"}`}>{i + 1}</span>{name}</li>)}
    </ol>
    {(stage === "resume" || session.resumes.length === 0) && <ResumeWorkspace requireResume onContinue={() => { if(session.resumes.length > 0) setStage(voiceOn ? "questions" : "basics"); }} onPhaseChange={setPhase} />}
    {stage === "basics" && session.resumes.length > 0 && <OnboardingFlow skipResume onFinished={() => setStage("questions")} />}
    {stage === "questions" && session.resumes.length > 0 && <>
      <Notice tone="info">Resume-reviewed answers are already saved in these same sections. Answer every remaining question below. Eligibility, sponsorship and availability always need your own answers; where “Prefer not to answer” is offered, choosing it counts as an answer.</Notice>
      {voiceOn ? <GuidedQuestions /> : <QuestionnaireEditor />}
      {!voiceOn && missing.length > 0 ? <Notice tone="info"><span className="block font-semibold">Still needed before you finish ({missing.length})</span>
        <ul className="mt-2 space-y-1">{missing.map(item => <li key={`${item.section}:${item.label}`}>
          <a href={item.href.slice(item.href.indexOf("#"))} className="underline">{SECTION_META[item.section].title}: {item.label}</a></li>)}</ul></Notice>
        : missing.length === 0 ? <Notice tone="success">Every required question is answered.</Notice> : null}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end"><Button type="button" loading={saving} disabled={missing.length > 0} onClick={() => void finish()}>Finish setup</Button></div>
    </>}
    {stage === "ready" && <div className="rounded-3xl border border-brand-200 bg-white p-8 text-center sm:p-12">
      <CheckCircle2 className="mx-auto size-14 text-brand-700" /><h1 className="mt-5 text-2xl font-semibold tracking-tight text-navy-900">Your profile is ready to grow</h1>
      <p className="mt-3 text-sm leading-7 text-slate-500">Your reviewed information is saved. You can edit it, replace your resume or finish unanswered questions from your dashboard.</p>
      <Button type="button" className="mt-6" onClick={() => router.replace("/dashboard")}>Explore opportunities</Button>
    </div>}
  </div>;
}
