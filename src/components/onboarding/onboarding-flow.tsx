"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { QuestionnaireForm } from "@/components/app/questionnaire-form";
import { ResumeManager } from "@/components/app/resume-manager";
import { useSession } from "@/components/app/session-provider";
import {
  BasicsFields,
  EducationFields,
  InterestFields,
  LinksFields,
  OpportunityFields,
} from "@/components/app/profile-fields";
import { isSchemaError, SCHEMA_HELP } from "@/lib/db-errors";
import { saveProfile } from "@/lib/profile";
import {
  draftToProfile,
  toDraft,
  validateDraft,
  type DraftErrors,
  type ProfileDraft,
  type ProfileSection,
} from "@/lib/profile-draft";
import { isQuestionnaireComplete } from "@/lib/questionnaire";
import { cn } from "@/lib/utils";

type StepKey = "about" | "looking" | "preferences" | "resume" | "questions";

const STEPS: Array<{ key: StepKey; title: string; sections: ProfileSection[] }> = [
  { key: "about", title: "About you", sections: ["basics", "education"] },
  { key: "looking", title: "What you're looking for", sections: ["preferences"] },
  { key: "preferences", title: "Preferences", sections: ["preferences", "links"] },
  { key: "resume", title: "Resume", sections: [] },
  { key: "questions", title: "Application questions", sections: [] },
];

export function OnboardingFlow() {
  const router = useRouter();
  const { userId, profile, resumes, questionnaire, setProfile } = useSession();

  // Resume where the student left off.
  const initialStep = (() => {
    if (!profile?.full_name || !profile.school || !profile.major || !profile.graduation_year) return 0;
    if (profile.opportunity_types.length === 0) return 1;
    if (resumes.length === 0) return 3;
    if (!isQuestionnaireComplete(questionnaire)) return 4;
    return 0;
  })();

  const [stepIndex, setStepIndex] = useState(initialStep);
  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const step = STEPS[stepIndex];
  const isLast = stepIndex === STEPS.length - 1;

  function update(patch: Partial<ProfileDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    const touched = Object.keys(patch) as Array<keyof ProfileDraft>;
    if (touched.some((key) => errors[key])) {
      setErrors((current) => {
        const next = { ...current };
        for (const key of touched) delete next[key];
        return next;
      });
    }
    if (error) setError("");
  }

  function describe(err: { message: string; code?: string | null }) {
    return isSchemaError(err) ? `${err.message}. ${SCHEMA_HELP}` : err.message;
  }

  /** Validates and saves the current step's profile fields, then advances. */
  async function saveAndContinue() {
    const nextErrors = validateDraft(draft, step.sections, {
      requireOpportunityTypes: step.key === "looking",
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = Object.keys(nextErrors)[0];
      document.getElementById(first)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (step.sections.length > 0) {
      setSaving(true);
      setError("");
      const { profile: saved, error: saveError } = await saveProfile(
        userId,
        draftToProfile(draft, step.sections)
      );
      setSaving(false);
      if (saveError || !saved) {
        setError(saveError ? describe(saveError) : "Something went wrong.");
        return;
      }
      setProfile(saved);
    }

    goTo(stepIndex + 1);
  }

  async function finish() {
    setSaving(true);
    setError("");
    const { profile: saved, error: saveError } = await saveProfile(userId, {
      onboarding_completed_at: profile?.onboarding_completed_at ?? new Date().toISOString(),
    });
    setSaving(false);
    if (saveError || !saved) {
      setError(saveError ? describe(saveError) : "Something went wrong.");
      return;
    }
    setProfile(saved);
    router.replace("/dashboard");
  }

  function goTo(index: number) {
    if (index >= STEPS.length) {
      void finish();
      return;
    }
    setStepIndex(index);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const fieldProps = { draft, errors, onChange: update };

  return (
    <div className="mx-auto w-full max-w-2xl">
      {/* Stepper */}
      <ol className="mb-8 flex items-center gap-2" aria-label="Setup progress">
        {STEPS.map((item, index) => {
          const done = index < stepIndex;
          const current = index === stepIndex;
          return (
            <li key={item.key} className="flex flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => index < stepIndex && goTo(index)}
                disabled={index > stepIndex}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40",
                  done && "border-navy-900 bg-navy-900 text-white hover:bg-navy-800",
                  current && "border-brand-600 bg-brand-50 text-brand-700",
                  !done && !current && "border-slate-200 bg-white text-slate-400"
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : index + 1}
                <span className="sr-only">{item.title}</span>
              </button>
              {index < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn("h-px flex-1", done ? "bg-navy-900" : "bg-slate-200")}
                />
              )}
            </li>
          );
        })}
      </ol>

      <p className="text-[13px] font-medium text-brand-600">
        Step {stepIndex + 1} of {STEPS.length}
      </p>

      {step.key === "about" && (
        <StepFrame
          title="Tell us about yourself"
          description="The basics every application asks for. You can add more detail later from your profile."
        >
          <Card className="grid gap-5 p-6 sm:grid-cols-2">
            <BasicsFields {...fieldProps} compact />
            <EducationFields {...fieldProps} compact />
          </Card>
          <StepActions
            onBack={stepIndex > 0 ? () => goTo(stepIndex - 1) : undefined}
            onNext={saveAndContinue}
            saving={saving}
            error={error}
          />
        </StepFrame>
      )}

      {step.key === "looking" && (
        <StepFrame
          title="What are you looking for?"
          description="Choose everything that applies. This decides which sections of Applyra matter for you."
        >
          <Card className="grid gap-5 p-6 sm:grid-cols-2">
            <OpportunityFields {...fieldProps} />
          </Card>
          <StepActions
            onBack={() => goTo(stepIndex - 1)}
            onNext={saveAndContinue}
            saving={saving}
            error={error}
          />
        </StepFrame>
      )}

      {step.key === "preferences" && (
        <StepFrame
          title="Personalize your matches"
          description="All optional, but a sentence or two here makes matching noticeably better."
        >
          <Card className="grid gap-5 p-6 sm:grid-cols-2">
            <InterestFields {...fieldProps} />
            <div className="sm:col-span-2 border-t border-slate-200 pt-5">
              <p className="mb-4 text-[13px] font-medium text-slate-500">Links</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <LinksFields {...fieldProps} />
              </div>
            </div>
          </Card>
          <StepActions
            onBack={() => goTo(stepIndex - 1)}
            onNext={saveAndContinue}
            onSkip={() => goTo(stepIndex + 1)}
            saving={saving}
            error={error}
          />
        </StepFrame>
      )}

      {step.key === "resume" && (
        <StepFrame
          title="Upload your resume"
          description="Kept private to your account and attached to applications you choose. You can add or replace it any time."
        >
          <ResumeManager compact />
          <StepActions
            onBack={() => goTo(stepIndex - 1)}
            onNext={() => goTo(stepIndex + 1)}
            nextLabel={resumes.length > 0 ? "Continue" : "Continue without a resume"}
            saving={saving}
            error={error}
          />
        </StepFrame>
      )}

      {step.key === "questions" && (
        <StepFrame
          title="Answer the application questions"
          description="These are the questions nearly every application repeats. Answer them once and Applyra reuses them, never guessing on your behalf."
        >
          {error && <Notice tone="error">{error}</Notice>}
          <QuestionnaireForm
            submitLabel={isLast ? "Save and finish" : "Save and continue"}
            onSaved={() => void finish()}
            secondaryAction={
              <>
                <Button type="button" variant="ghost" onClick={() => goTo(stepIndex - 1)}>
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Back
                </Button>
                <Button type="button" variant="secondary" loading={saving} onClick={() => void finish()}>
                  Skip for now
                </Button>
              </>
            }
          />
        </StepFrame>
      )}
    </div>
  );
}

function StepFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-2 animate-fade-in space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900">{title}</h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-500">{description}</p>
      </div>
      {children}
    </div>
  );
}

function StepActions({
  onBack,
  onNext,
  onSkip,
  nextLabel = "Continue",
  saving,
  error,
}: {
  onBack?: () => void;
  onNext: () => void;
  onSkip?: () => void;
  nextLabel?: string;
  saving: boolean;
  error: string;
}) {
  return (
    <div className="space-y-3">
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {onBack && (
            <Button type="button" variant="ghost" onClick={onBack} disabled={saving}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onSkip && (
            <Button type="button" variant="secondary" onClick={onSkip} disabled={saving}>
              Skip for now
            </Button>
          )}
          <Button type="button" onClick={onNext} loading={saving}>
            {nextLabel}
            {!saving && <ArrowRight className="size-4" aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
