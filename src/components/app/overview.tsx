"use client";

import Link from "next/link";
import {
  ArrowRight,
  Award,
  Check,
  ClipboardList,
  Compass,
  FlaskConical,
  type LucideIcon,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { AVAILABILITY, DEGREE_LEVELS, OPPORTUNITY_TYPES, WORK_MODES, labelFor } from "@/lib/options";
import { displayName } from "@/lib/profile";
import { getSetupProgress } from "@/lib/setup";
import { cn } from "@/lib/utils";
import { PageHeader } from "./page-header";
import { useSession } from "./session-provider";

const SECTIONS: Array<{
  key: string;
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    key: "internship",
    href: "/dashboard/explore",
    title: "Internships",
    description: "Roles that fit your major and graduation timeline.",
    icon: Compass,
  },
  {
    key: "research",
    href: "/dashboard/research",
    title: "Research",
    description: "Labs, faculty projects, and summer research programs.",
    icon: FlaskConical,
  },
  {
    key: "fellowship",
    href: "/dashboard/fellowships",
    title: "Fellowships",
    description: "Funded programs and academic awards.",
    icon: Award,
  },
];

function StepMarker({ done }: { done: boolean }) {
  return (
    <span
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full border",
        done ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white"
      )}
    >
      {done && <Check className="size-3" strokeWidth={3} aria-hidden="true" />}
    </span>
  );
}

export function Overview() {
  const { email, profile, resumes, questionnaire } = useSession();
  const setup = getSetupProgress({ profile, resumes, questionnaire });
  const firstName = displayName(profile, "").split(/\s+/)[0];
  const types = profile?.opportunity_types ?? [];

  const summary = [
    profile?.school,
    [profile?.degree_level && labelFor(DEGREE_LEVELS, profile.degree_level), profile?.major]
      .filter(Boolean)
      .join(" in "),
    profile?.graduation_year && `Class of ${profile.graduation_year}`,
  ].filter(Boolean) as string[];

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : "Welcome to Applyra"}
        description={
          setup.percent === 100
            ? "Your account is fully set up. Opportunity matching is the next thing we're building."
            : "Finish setting up your account so Applyra has what it needs to work for you."
        }
      />

      <div className="grid gap-5 lg:grid-cols-5">
        {/* Setup checklist */}
        <Card className="p-6 lg:col-span-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-navy-900">Account setup</h2>
              <p className="mt-1 text-sm text-slate-500">
                {setup.percent === 100
                  ? "Everything Applyra needs is in place."
                  : `${setup.total - setup.completed} step${setup.total - setup.completed === 1 ? "" : "s"} left.`}
              </p>
            </div>
            <span className="text-2xl font-semibold tabular-nums tracking-tight text-navy-900">
              {setup.percent}%
            </span>
          </div>

          <ProgressBar value={setup.percent} label="Account setup" className="mt-5" />

          <ol className="mt-5 divide-y divide-slate-100">
            {setup.steps.map((step) => (
              <li key={step.key}>
                <Link
                  href={step.href}
                  className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  <StepMarker done={step.done} />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block text-sm font-medium",
                        step.done ? "text-slate-500" : "text-navy-900"
                      )}
                    >
                      {step.label}
                    </span>
                    <span className="block text-[13px] text-slate-500">{step.description}</span>
                  </span>
                  <ArrowRight
                    className="size-4 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ol>

          {setup.nextStep && (
            <div className="mt-4">
              <ButtonLink href={setup.nextStep.href} size="sm">
                {setup.nextStep.label}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </ButtonLink>
            </div>
          )}
        </Card>

        {/* Profile snapshot */}
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-navy-900">Your profile</h2>
            <Link
              href="/profile"
              className="text-[13px] font-medium text-brand-600 hover:text-brand-700"
            >
              Edit
            </Link>
          </div>

          <p className="mt-3 text-sm font-medium text-navy-900">
            {displayName(profile, email)}
          </p>
          {summary.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-[13px] text-slate-500">
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[13px] text-slate-500">
              Add your university, major, and graduation year.
            </p>
          )}

          <dl className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-[13px]">
            <SnapshotRow
              label="Looking for"
              value={types.map((type) => labelFor(OPPORTUNITY_TYPES, type))}
            />
            <SnapshotRow
              label="Work style"
              value={(profile?.work_modes ?? []).map((mode) => labelFor(WORK_MODES, mode))}
            />
            <SnapshotRow
              label="Available"
              value={(profile?.availability ?? []).map((item) => labelFor(AVAILABILITY, item))}
            />
            <SnapshotRow
              label="Resume"
              value={
                resumes.length > 0
                  ? [resumes.find((r) => r.is_default)?.file_name ?? resumes[0].file_name]
                  : []
              }
            />
          </dl>
        </Card>
      </div>

      {/* Opportunities */}
      <section className="mt-10">
        <h2 className="text-[15px] font-semibold text-navy-900">Opportunities</h2>
        <p className="mt-1 text-sm text-slate-500">
          Matching isn&apos;t live yet, so there&apos;s nothing to show here for now. Your profile
          and preferences will drive these sections when it launches.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {SECTIONS.map((section) => {
            const selected = types.includes(section.key);
            return (
              <Link
                key={section.href}
                href={section.href}
                className="group rounded-xl border border-slate-200 bg-white p-5 shadow-xs outline-none transition-colors duration-150 hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                    <section.icon className="size-4" aria-hidden="true" />
                  </span>
                  {selected && (
                    <span className="rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                      Selected
                    </span>
                  )}
                </div>
                <h3 className="mt-4 text-sm font-semibold text-navy-900">{section.title}</h3>
                <p className="mt-1 text-[13px] leading-5 text-slate-500">{section.description}</p>
                <p className="mt-4 text-[12px] font-medium text-slate-400">No matches yet</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-4 text-[15px] font-semibold text-navy-900">Applications</h2>
        <EmptyState
          icon={<ClipboardList aria-hidden="true" />}
          title="No applications yet"
          description="Once application tracking is available, everything you apply to will be listed here with its status."
          className="py-10"
        />
      </section>
    </>
  );
}

function SnapshotRow({ label, value }: { label: string; value: string[] }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-navy-900">
        {value.length > 0 ? value.join(", ") : <span className="font-normal text-slate-400">Not set</span>}
      </dd>
    </div>
  );
}
