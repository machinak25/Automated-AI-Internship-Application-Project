"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck, FileText, LogOut, Pencil } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { useSession } from "@/components/app/session-provider";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ACADEMIC_YEARS, labelFor } from "@/lib/options";
import { displayName, fullNameOf } from "@/lib/profile";
import {
  SECTION_META,
  SECTION_ORDER,
  getCompletion,
  isOnboardingComplete,
  statusOf,
  type SectionKey,
} from "@/lib/setup";
import { confirmDiscard, useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { SectionSummary } from "./section-summary";
import { SECTION_FORMS } from "./sections";
import { StatusBadge } from "./status-badge";
import { AnswerSources } from "@/components/resume/answer-sources";
import { RESUME_PREFILL_ENABLED } from "@/lib/resume-prefill";

/**
 * The student's whole profile on one page: every saved answer, grouped into
 * sections that each show their status and open for editing in place.
 */
export function ProfileOverview() {
  const session = useSession();
  const { email, profile, resumes, signOut } = session;
  const completion = getCompletion(session);

  const [editing, setEditing] = useState<SectionKey | null>(null);
  const [dirty, setDirty] = useState(false);
  const [savedKey, setSavedKey] = useState<SectionKey | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useUnsavedGuard(dirty);

  // Support links such as /profile#preferences once the content has rendered.
  useEffect(() => {
    const hash = window.location.hash.replace("#", "");
    if (hash) document.getElementById(hash)?.scrollIntoView({ block: "start" });
  }, []);

  function startEditing(key: SectionKey) {
    if (editing && editing !== key && dirty && !confirmDiscard()) return;
    setEditing(key);
    setDirty(false);
    setSavedKey(null);
  }

  function stopEditing(saved: boolean) {
    if (!saved && dirty && !confirmDiscard()) return;
    setSavedKey(saved ? editing : null);
    setEditing(null);
    setDirty(false);
  }

  const name = fullNameOf(profile) || displayName(profile, email);
  const subtitle = [
    profile?.school,
    profile?.major,
    labelFor(ACADEMIC_YEARS, profile?.academic_year),
    profile?.graduation_year ? `Class of ${profile.graduation_year}` : "",
  ].filter(Boolean);
  const defaultResume = resumes.find((resume) => resume.is_default) ?? resumes[0];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Profile"
        description="Manage the saved information used to prepare your applications. Each section can be reviewed and edited separately."
      />

      <AnswerSources />
      <nav aria-label="Profile sections" className="mb-5 flex flex-wrap gap-1.5">
        {SECTION_ORDER.map(key=><a key={key} href={`#${key}`} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500 outline-none hover:border-brand-200 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500/40">{SECTION_META[key].title}</a>)}
        <a href="#application-preferences" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500 hover:text-brand-700">Application preferences</a>
      </nav>
      {/* Identity and completion */}
      <Card tone="sage" className="p-5 sm:p-7">
        <div className="flex flex-wrap items-start gap-4">
          <div
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-xl font-semibold text-brand-700"
          >
            {name.charAt(0).toUpperCase() || "A"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-semibold tracking-tight text-navy-900">{name}</p>
            <p className="truncate text-sm text-slate-500">{email}</p>
            {subtitle.length > 0 && (
              <p className="mt-1 text-[13px] text-slate-500">{subtitle.join(" · ")}</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-2xl font-semibold tabular-nums tracking-tight text-navy-900">
              {completion.percent}%
            </p>
            <p className="text-[12px] text-slate-500">
              {completion.completed} of {completion.total} essentials
            </p>
          </div>
        </div>
        <ProgressBar value={completion.percent} label="Profile completion" className="mt-5" />
        <p className="mt-3 text-[13px] text-slate-500">
          {completion.next ? (
            <>
              Next: <span className="font-medium text-slate-700">{completion.next.label}</span>.
              Optional and self-identification questions never count toward this.
            </>
          ) : (
            "All essentials are in place. Optional sections are there if you want to add more."
          )}
        </p>

        {!isOnboardingComplete(profile) && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50 px-4 py-3">
            <p className="text-[13px] text-navy-900">
              You haven&apos;t finished the quick setup yet. It takes about two minutes and uses
              what you&apos;ve already entered.
            </p>
            <ButtonLink href="/onboarding" size="sm">
              Continue setup
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </ButtonLink>
          </div>
        )}
      </Card>

      {/* Sections */}
      <div className="mt-6 space-y-6">
        {SECTION_ORDER.map((key) => {
          const meta = SECTION_META[key];
          const isEditing = editing === key;
          const Form = SECTION_FORMS[key];

          return (
            <Card key={key} id={key} className="scroll-mt-20">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-t-xl border-b border-slate-100 bg-slate-50/60 px-5 py-5 sm:px-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-navy-900">{meta.title}</h2>
                    <StatusBadge
                      status={statusOf(completion.checks[key])}
                      optional={meta.optional}
                    />
                    {savedKey === key && (
                      <span
                        role="status"
                        className="inline-flex animate-fade-in items-center gap-1 text-[12px] font-medium text-emerald-700"
                      >
                        <CircleCheck className="size-3.5" aria-hidden="true" />
                        Saved
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[13px] leading-6 text-slate-500">{meta.description}</p>
                </div>
                {!isEditing && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => startEditing(key)}
                    aria-label={`Edit ${meta.title}`}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Edit
                  </Button>
                )}
              </div>

              <div className="p-5 sm:p-6">
                {isEditing ? (
                  <Form
                    onDirtyChange={setDirty}
                    onSaved={() => stopEditing(true)}
                    onCancel={() => stopEditing(false)}
                  />
                ) : (
                  <SectionSummary sectionKey={key} />
                )}
              </div>
            </Card>
          );
        })}

        {/* Resume */}
        <Card id="resume" className="scroll-mt-20">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-t-xl border-b border-slate-100 bg-slate-50/60 px-5 py-5 sm:px-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-navy-900">Resume</h2>
                <StatusBadge status={resumes.length > 0 ? "complete" : "empty"} />
              </div>
              <p className="mt-1 text-[13px] leading-6 text-slate-500">
                {RESUME_PREFILL_ENABLED ? "Use your saved resume to suggest profile details, skills and experience. Review before saving."
                  : "Keep your resume ready for applications."}
              </p>
            </div>
            {/* Only offer Fill from Resume where the backend for it is switched on. */}
            <ButtonLink href={defaultResume && RESUME_PREFILL_ENABLED ? "/dashboard/resume#extract" : "/dashboard/resume"} variant="secondary" size="sm">
              {!defaultResume ? "Upload resume" : RESUME_PREFILL_ENABLED ? "Fill profile from resume" : "Manage resume"}
            </ButtonLink>
          </div>
          <div className="p-5 sm:p-6">
            {defaultResume ? (
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                  <FileText className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-navy-900">
                    {defaultResume.file_name}
                  </p>
                  <p className="text-[13px] text-slate-500">
                    Default resume
                    {resumes.length > 1 && ` · ${resumes.length - 1} more on file`}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-400">No resume uploaded yet.</p>
            )}
          </div>
        </Card>

        {/* Account */}
        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-navy-900">Account</h2>
            <p className="mt-1 truncate text-sm text-slate-500">
              Signed in as <span className="font-medium text-slate-700">{email}</span>
            </p>
            <p className="mt-1 text-[13px] text-slate-500">
              <Link
                href="/forgot-password"
                className="font-medium text-brand-600 hover:text-brand-700"
              >
                Change password
              </Link>
              {" · "}
              <Link href="/onboarding" className="font-medium text-brand-600 hover:text-brand-700">
                Revisit setup
              </Link>
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            loading={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut();
            }}
          >
            {!signingOut && <LogOut className="size-4" aria-hidden="true" />}
            Log out
          </Button>
        </Card>
      </div>
    </div>
  );
}
