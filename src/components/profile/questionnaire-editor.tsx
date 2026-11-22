"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, CircleCheck } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { useSession } from "@/components/app/session-provider";
import { Card } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import {
  SECTION_META,
  SECTION_ORDER,
  getCompletion,
  statusOf,
  type SectionKey,
} from "@/lib/setup";
import { confirmDiscard, useUnsavedGuard } from "@/lib/use-unsaved-guard";
import { cn } from "@/lib/utils";
import { SECTION_FORMS } from "./sections";
import { VoiceQuestionnaire } from "./voice-questionnaire";
import { voiceAvailableFor } from "@/lib/voice-onboarding";
import { StatusDot } from "./status-badge";
import { AnswerSources } from "@/components/resume/answer-sources";
import { RESUME_PREFILL_ENABLED } from "@/lib/resume-prefill";

function sectionFromHash(): SectionKey | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash.replace("#", "");
  return (SECTION_ORDER as string[]).includes(hash) ? (hash as SectionKey) : null;
}

/**
 * The universal questionnaire: one section at a time, each saved on its own,
 * so a student can stop anywhere and come back later.
 */
export function QuestionnaireEditor() {
  const session = useSession();
  const completion = getCompletion(session);

  // Open on the section named in the URL (#skills), else the first unfinished one.
  const [active, setActive] = useState<SectionKey>(
    () =>
      sectionFromHash() ??
      SECTION_ORDER.find(
        (key) => !SECTION_META[key].optional && statusOf(completion.checks[key]) !== "complete"
      ) ??
      "personal"
  );
  const [dirty, setDirty] = useState(false);
  const [flash, setFlash] = useState("");

  useUnsavedGuard(dirty);

  useEffect(() => {
    function onHashChange() {
      const next = sectionFromHash();
      if (next) setActive(next);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  function show(key: SectionKey, message = "") {
    setActive(key);
    setDirty(false);
    setFlash(message);
    window.history.replaceState(null, "", `#${key}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goTo(key: SectionKey) {
    if (key === active) return;
    if (dirty && !confirmDiscard()) return;
    show(key);
  }

  const index = SECTION_ORDER.indexOf(active);
  const previous = SECTION_ORDER[index - 1];
  const next = SECTION_ORDER[index + 1];
  const meta = SECTION_META[active];
  const Form = SECTION_FORMS[active];

  function handleSaved() {
    const message = `${meta.title} saved.`;
    if (next) show(next, message);
    else setFlash(message);
  }

  return (
    <>
      <PageHeader
        title="Universal questionnaire"
        description="Save the details commonly requested on applications. Work through one section at a time; unanswered questions stay yours to decide."
      />

      <AnswerSources />
      {voiceAvailableFor(session.userId) && <VoiceQuestionnaire />}
      {RESUME_PREFILL_ENABLED && <Card tone="sage" className="mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="max-w-xl">
          <h2 className="text-sm font-semibold text-navy-900">Start with your resume</h2>
          <p className="mt-1 text-[13px] leading-6 text-slate-600">Use your saved resume to suggest education, experience and skills, then review what goes into your profile. Eligibility, sponsorship and personal preferences still need your answers.</p>
        </div>
        <ButtonLink href={session.resumes.length ? "/dashboard/resume#extract" : "/dashboard/resume"} variant="secondary" size="sm">
          {session.resumes.length ? "Fill answers from resume" : "Upload a resume"}
        </ButtonLink>
      </Card>}
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        {/* Section navigation */}
        {/* min-w-0 lets the pill row scroll inside the column instead of widening the page. */}
        <nav
          aria-label="Questionnaire sections"
          className="min-w-0 lg:sticky lg:top-20 lg:self-start"
        >
          <Card tone="sage" className="p-5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-navy-900">Essentials complete</span>
              <span className="tabular-nums text-slate-500">{completion.percent}%</span>
            </div>
            <ProgressBar value={completion.percent} label="Essentials complete" className="mt-2" />
          </Card>

          <ul className="mt-3 flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
            {SECTION_ORDER.map((key) => {
              const current = key === active;
              const optional = SECTION_META[key].optional;
              return (
                <li key={key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => goTo(key)}
                    aria-current={current ? "step" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40 lg:border-transparent",
                      current
                        ? "border-brand-200 bg-brand-50 font-semibold text-brand-700 lg:border-brand-200"
                        : "border-slate-200 bg-white/60 text-slate-600 hover:bg-white hover:text-navy-900 lg:bg-transparent"
                    )}
                  >
                    <StatusDot status={statusOf(completion.checks[key])} optional={optional} />
                    <span className="whitespace-nowrap lg:whitespace-normal">
                      {SECTION_META[key].title}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Active section */}
        <div className="min-w-0">
          {flash && (
            <div
              role="status"
              className="mb-4 flex animate-fade-in items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-800"
            >
              <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
              {flash}
            </div>
          )}

          <Card>
            <div className="rounded-t-xl border-b border-slate-100 bg-slate-50/60 px-5 py-5 sm:px-6">
              <p className="text-[12px] font-medium text-brand-600">
                Section {index + 1} of {SECTION_ORDER.length}
                {meta.optional && " · Optional"}
              </p>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-navy-900">
                {meta.title}
              </h2>
              <p className="mt-1 text-[13px] leading-6 text-slate-500">{meta.description}</p>
            </div>
            <div className="p-5 sm:p-6">
              <Form
                key={active}
                onDirtyChange={setDirty}
                onSaved={handleSaved}
                submitLabel={next ? "Save and continue" : "Save"}
              />
            </div>
          </Card>

          {previous && (
            <button
              type="button"
              onClick={() => goTo(previous)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-slate-500 outline-none transition-colors hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to {SECTION_META[previous].title}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
