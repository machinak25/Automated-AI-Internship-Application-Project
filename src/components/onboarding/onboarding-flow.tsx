"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { ResumeManager } from "@/components/app/resume-manager";
import {
  InterestsFields,
  LinksFields,
  LookingForField,
  PreferenceFields,
} from "@/components/app/profile-fields";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { describeDbError } from "@/lib/db-errors";
import { ACADEMIC_YEARS } from "@/lib/options";
import { saveProfile, type Profile } from "@/lib/profile";
import {
  MAX_AGE,
  MAX_GRAD_YEAR,
  MIN_AGE,
  MIN_GRAD_YEAR,
  draftToProfile,
  toDraft,
  validateDraft,
  type DraftErrors,
  type ProfileDraft,
  type ProfileGroup,
} from "@/lib/profile-draft";
import { ONBOARDING_STEP_COUNT } from "@/lib/setup";
import { cn } from "@/lib/utils";

type Step = {
  key: "about" | "looking" | "interests" | "links" | "preferences" | "resume";
  title: string;
  heading: string;
  description: string;
  groups: ProfileGroup[];
  /** Nonessential steps can be skipped. */
  skippable: boolean;
  /** True when the profile already has what this step asks for. */
  isAnswered: (profile: Profile | null, hasResume: boolean) => boolean;
};

const STEPS: Step[] = [
  {
    key: "about",
    title: "Personal information",
    heading: "Tell us about yourself",
    description: "The basics every application asks for. You'll never have to type them again.",
    groups: ["full_name", "age", "education_core"],
    skippable: false,
    isAnswered: (p) =>
      Boolean(p?.full_name && p.school && p.academic_year && p.major && p.graduation_year),
  },
  {
    key: "looking",
    title: "What you're looking for",
    heading: "What are you looking for?",
    description: "This decides which parts of Aplyvio matter for you. You can change it any time.",
    groups: ["looking"],
    skippable: false,
    isAnswered: (p) => (p?.opportunity_types.length ?? 0) > 0,
  },
  {
    key: "interests",
    title: "Fields of interest",
    heading: "Which fields interest you?",
    description: "Pick the areas you'd like to work or do research in.",
    groups: ["interests"],
    skippable: true,
    isAnswered: (p) => (p?.fields_of_interest.length ?? 0) > 0,
  },
  {
    key: "links",
    title: "Professional profiles",
    heading: "Add your professional profiles",
    description: "Applications often ask for these. Add what you have and skip the rest.",
    groups: ["links"],
    skippable: true,
    isAnswered: (p) => Boolean(p?.linkedin_url || p?.github_url || p?.portfolio_url),
  },
  {
    key: "preferences",
    title: "Preferences",
    heading: "Where and how do you want to work?",
    description: "All optional. A few words here makes what we show you more relevant.",
    groups: ["preferences"],
    skippable: true,
    isAnswered: (p) =>
      Boolean(p?.preferred_locations || p?.target_roles || (p?.work_modes.length ?? 0) > 0),
  },
  {
    key: "resume",
    title: "Resume",
    heading: "Add your resume",
    description: "Keep your resume ready for applications. Not ready yet? Skip this step and add it from your dashboard later.",
    groups: [],
    skippable: true,
    isAnswered: (_profile, hasResume) => hasResume,
  },
];

export function OnboardingFlow({ skipResume = false, onFinished }: { skipResume?: boolean; onFinished?: () => void } = {}) {
  const steps = skipResume ? STEPS.slice(0, -1) : STEPS;
  const router = useRouter();
  const { userId, profile, setProfile, resumes } = useSession();

  // Decided once, when the flow opens:
  //  - `tracked`: new accounts record their progress so they're brought back
  //    here until they finish. Accounts that already had a profile are only
  //    visiting, so leaving midway never traps them.
  //  - the starting step: someone who already finished is reviewing, so start
  //    at the beginning. Otherwise skip what's already answered, and never go
  //    back before a step that was already passed (e.g. one that was skipped).
  const [tracked] = useState(() => profile === null || profile.onboarding_step != null);
  const [stepIndex, setStepIndex] = useState(() => {
    // Inside resume-first onboarding (onFinished), always open at the first question still unanswered.
    if (profile?.onboarding_completed_at && !onFinished) return 0;
    const resumeAt = Math.min(profile?.onboarding_step ?? 0, steps.length - 1);
    const firstUnanswered = steps.findIndex((step) => !step.isAnswered(profile, resumes.length > 0));
    if (onFinished && firstUnanswered !== -1) return firstUnanswered;
    return firstUnanswered === -1 ? resumeAt : Math.max(firstUnanswered, resumeAt);
  });
  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [busy, setBusy] = useState<"save" | "skip" | null>(null);
  const [resumeUploading, setResumeUploading] = useState(false);
  const [error, setError] = useState("");

  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const hasResume = resumes.length > 0;
  const navigationBusy = busy !== null || resumeUploading;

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

  function show(index: number) {
    if (navigationBusy) return;
    setStepIndex(index);
    setErrors({});
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Saves `fields` plus onboarding progress, then moves on or finishes. */
  async function advance(fields: Partial<Profile>, kind: "save" | "skip") {
    if (navigationBusy) return;
    const patch: Partial<Profile> = { ...fields };
    // Inside resume-first onboarding, steps the student (or their reviewed resume) already answered are skipped,
    // so nobody answers the same question twice. Standalone onboarding keeps its fixed order.
    const merged = onFinished && profile ? ({ ...profile, ...fields } as Profile) : null;
    const nextIndex = merged ? steps.findIndex((s, i) => i > stepIndex && !s.isAnswered(merged, hasResume)) : isLast ? -1 : stepIndex + 1;
    const finishing = nextIndex === -1;
    if (finishing) {
      patch.onboarding_step = ONBOARDING_STEP_COUNT;
      if (!onFinished) patch.onboarding_completed_at =
        profile?.onboarding_completed_at ?? new Date().toISOString();
    } else if (tracked) {
      patch.onboarding_step = Math.max(profile?.onboarding_step ?? 0, stepIndex + 1);
    }

    if (Object.keys(patch).length > 0) {
      setBusy(kind);
      setError("");
      const { profile: saved, error: saveError } = await saveProfile(userId, patch);
      if (saveError || !saved) {
        setBusy(null);
        setError(saveError ? describeDbError(saveError) : "Something went wrong. Try again.");
        return;
      }
      setProfile(saved);
    }

    if (finishing) {
      // Keep the button in its loading state while the dashboard loads.
      if (onFinished) onFinished();
      else router.replace("/dashboard");
      return;
    }
    setBusy(null);
    show(nextIndex);
  }

  function handleContinue(event: React.FormEvent) {
    event.preventDefault();
    if (navigationBusy) return;
    if (step.key === "resume" && !hasResume) {
      setError("Upload a resume or choose Skip for now.");
      return;
    }

    const nextErrors = validateDraft(draft, step.groups, { requireOpportunityTypes: true });
    setErrors(nextErrors);
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    void advance(draftToProfile(draft, step.groups), "save");
  }

  const fieldProps = { draft, errors, onChange: update };

  return (
    <div className="mx-auto w-full max-w-2xl">
      {/* Progress */}
      <div className="mb-8 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-medium text-brand-600">
            Step {stepIndex + 1} of {steps.length}
          </span>
          <span className="text-slate-500">{step.title}</span>
        </div>
        <ol className="mt-3 flex items-center gap-1.5 sm:gap-2" aria-label="Setup progress">
          {steps.map((item, index) => {
            const done = index < stepIndex;
            const current = index === stepIndex;
            return (
              <li key={item.key} className="flex flex-1 items-center gap-1.5 last:flex-none sm:gap-2">
                <button
                  type="button"
                  onClick={() => done && show(index)}
                  disabled={!done || navigationBusy}
                  aria-current={current ? "step" : undefined}
                  aria-label={`Step ${index + 1}: ${item.title}${done ? " (done)" : ""}`}
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40",
                    done && "border-navy-900 bg-navy-900 text-white hover:bg-navy-800",
                    current && "border-brand-600 bg-brand-50 text-brand-700",
                    !done && !current && "border-slate-200 bg-white text-slate-400"
                  )}
                >
                  {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : index + 1}
                </button>
                {index < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn("h-px flex-1", done ? "bg-navy-900" : "bg-slate-200")}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <form key={step.key} onSubmit={handleContinue} noValidate className="animate-fade-in">
        <h1 className="text-2xl font-semibold tracking-[-0.04em] text-navy-900 sm:text-4xl">{step.heading}</h1>
        <p className="mt-3 text-sm leading-7 text-slate-500">{step.description}</p>

        <Card className="mt-6 grid gap-6 p-5 sm:grid-cols-2 sm:p-7">
          {step.key === "about" && (
            <>
              <Field
                id="full_name"
                label="Full name"
                autoComplete="name"
                placeholder="Jordan Lee"
                value={draft.full_name}
                error={errors.full_name}
                onChange={(e) => update({ full_name: e.target.value })}
              />
              <Field
                id="age"
                label="Age"
                optional
                type="number"
                inputMode="numeric"
                min={MIN_AGE}
                max={MAX_AGE}
                value={draft.age}
                error={errors.age}
                onChange={(e) => update({ age: e.target.value })}
              />
              <Field
                id="school"
                label="University or college"
                autoComplete="organization"
                placeholder="e.g. University of California, Irvine"
                value={draft.school}
                error={errors.school}
                onChange={(e) => update({ school: e.target.value })}
                className="sm:col-span-2"
              />
              <Select
                id="academic_year"
                label="Current academic year"
                options={ACADEMIC_YEARS}
                value={draft.academic_year}
                error={errors.academic_year}
                onChange={(e) => update({ academic_year: e.target.value })}
              />
              <Field
                id="graduation_year"
                label="Expected graduation year"
                type="number"
                inputMode="numeric"
                placeholder="e.g. 2028"
                min={MIN_GRAD_YEAR}
                max={MAX_GRAD_YEAR}
                value={draft.graduation_year}
                error={errors.graduation_year}
                onChange={(e) => update({ graduation_year: e.target.value })}
              />
              <Field
                id="major"
                label="Major or field of study"
                placeholder="e.g. Computer Science"
                value={draft.major}
                error={errors.major}
                onChange={(e) => update({ major: e.target.value })}
                className="sm:col-span-2"
              />
            </>
          )}
          {step.key === "looking" && <LookingForField {...fieldProps} />}
          {step.key === "interests" && <InterestsFields {...fieldProps} />}
          {step.key === "links" && <LinksFields {...fieldProps} />}
          {step.key === "preferences" && (
            <PreferenceFields {...fieldProps} showAvailability={false} />
          )}
          {step.key === "resume" && (
            <div className="min-w-0 sm:col-span-2">
              <ResumeManager
                compact
                disabled={busy !== null}
                onUploadingChange={setResumeUploading}
              />
            </div>
          )}
        </Card>

        {error && (
          <Notice tone="error" className="mt-4">
            Couldn&apos;t save: {error}
          </Notice>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            {stepIndex > 0 && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => show(stepIndex - 1)}
                disabled={navigationBusy}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step.skippable && !(step.key === "resume" && hasResume) && (
              <Button
                type="button"
                variant="secondary"
                loading={busy === "skip"}
                disabled={navigationBusy}
                onClick={() => void advance({}, "skip")}
              >
                Skip for now
              </Button>
            )}
            <Button
              type="submit"
              loading={busy === "save"}
              disabled={navigationBusy || (step.key === "resume" && !hasResume)}
            >
              {isLast ? "Finish" : "Continue"}
              {busy !== "save" && <ArrowRight className="size-4" aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </form>

      <p className="mt-8 text-center text-[12px] text-slate-400">
        Your progress is saved after every step. You can close this page and pick up where you
        left off.
      </p>
    </div>
  );
}
