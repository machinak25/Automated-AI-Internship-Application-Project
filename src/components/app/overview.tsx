"use client";

import Link from "next/link";
import {
  ArrowRight,
  Award,
  ClipboardList,
  Compass,
  FileText,
  FlaskConical,
  type LucideIcon,
} from "lucide-react";
import { StatusBadge, StatusDot } from "@/components/profile/status-badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ACADEMIC_YEARS, OPPORTUNITY_TYPES, labelFor, labelsFor } from "@/lib/options";
import { displayName, fullNameOf } from "@/lib/profile";
import {
  SECTION_META,
  SECTION_ORDER,
  getCompletion,
  isOnboardingComplete,
  statusOf,
} from "@/lib/setup";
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
    href: "/internships",
    title: "Internships",
    description: "Search published roles and save your shortlist.",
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

export function Overview() {
  const session = useSession();
  const { email, profile, resumes } = session;
  const completion = getCompletion(session);
  const onboarded = isOnboardingComplete(profile);
  const firstName = displayName(profile, "").split(/\s+/)[0];
  const types = profile?.opportunity_types ?? [];

  const summary = [
    profile?.school,
    profile?.major,
    [
      labelFor(ACADEMIC_YEARS, profile?.academic_year),
      profile?.graduation_year ? `Class of ${profile.graduation_year}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  ].filter(Boolean) as string[];

  return (
    <>
      <PageHeader
        eyebrow="A little progress, every day"
        title={firstName ? `Welcome back, ${firstName}` : "Welcome to Applyra"}
        description={
          completion.next
            ? "Finish your profile so Applyra has everything it needs to work for you."
            : "Your profile has every essential in place. Opportunity matching is the next thing we're building."
        }
        action={
          <ButtonLink href="/internships">
            Find internships
            <ArrowRight className="size-4" aria-hidden="true" />
          </ButtonLink>
        }
      />

      {!onboarded && (
        <Card tone="sage" className="mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-navy-900">Finish the quick setup</p>
            <p className="mt-0.5 text-[13px] text-slate-600">
              Five short steps about what you&apos;re looking for. Anything you&apos;ve already
              entered is filled in for you.
            </p>
          </div>
          <ButtonLink href="/onboarding" size="sm">
            Continue setup
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </ButtonLink>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* Completion by section */}
        <Card className="p-5 sm:p-7 lg:col-span-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Profile completion</h2>
              <p className="mt-1 text-sm text-slate-500">
                {completion.next
                  ? `${completion.completed} of ${completion.total} essentials done.`
                  : "Every essential is in place."}
              </p>
            </div>
            <span className="text-3xl font-extrabold tabular-nums tracking-tight text-navy-900">
              {completion.percent}%
            </span>
          </div>

          <ProgressBar value={completion.percent} label="Profile completion" className="mt-5" />

          <ul className="mt-4 divide-y divide-slate-100">
            {SECTION_ORDER.map((key) => {
              const meta = SECTION_META[key];
              return (
                <li key={key}>
                  <Link
                    href={`/dashboard/questionnaire#${key}`}
                    className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                  >
                    <StatusDot status={statusOf(completion.checks[key])} optional={meta.optional} />
                    <span className="min-w-0 flex-1 text-sm font-medium text-navy-900">
                      {meta.title}
                    </span>
                    <StatusBadge status={statusOf(completion.checks[key])} optional={meta.optional} />
                    <ArrowRight
                      className="size-4 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
            <li>
              <Link
                href="/dashboard/resume"
                className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 outline-none transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <StatusDot status={resumes.length > 0 ? "complete" : "empty"} />
                <span className="min-w-0 flex-1 text-sm font-medium text-navy-900">Resume</span>
                <StatusBadge status={resumes.length > 0 ? "complete" : "empty"} />
                <ArrowRight
                  className="size-4 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600"
                  aria-hidden="true"
                />
              </Link>
            </li>
          </ul>

          {completion.next && (
            <div className="mt-4">
              <ButtonLink href={completion.next.href} size="sm">
                Continue: {completion.next.label}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </ButtonLink>
            </div>
          )}
        </Card>

        {/* Profile snapshot */}
        <Card tone="sage" className="p-5 sm:p-7 lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Your profile</h2>
            <Link
              href="/profile"
              className="text-[13px] font-medium text-brand-600 hover:text-brand-700"
            >
              View and edit
            </Link>
          </div>

          <p className="mt-5 text-xl font-extrabold tracking-tight text-navy-900">
            {fullNameOf(profile) || displayName(profile, email)}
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
            <SnapshotRow label="Setup" value={onboarded ? ["Complete"] : []} empty="Not finished" />
            <SnapshotRow label="Looking for" value={labelsFor(OPPORTUNITY_TYPES, types)} />
            <SnapshotRow
              label="Resume"
              value={
                resumes.length > 0
                  ? [resumes.find((r) => r.is_default)?.file_name ?? resumes[0].file_name]
                  : []
              }
              empty="None uploaded"
            />
          </dl>

          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href="/dashboard/questionnaire" variant="secondary" size="sm">
              <ClipboardList className="size-3.5" aria-hidden="true" />
              Questionnaire
            </ButtonLink>
            <ButtonLink href="/dashboard/resume" variant="secondary" size="sm">
              <FileText className="size-3.5" aria-hidden="true" />
              Resume
            </ButtonLink>
          </div>
        </Card>
      </div>

      {/* Opportunities */}
      <section className="mt-10">
        <h2 className="text-lg font-extrabold tracking-tight text-navy-900">Opportunities</h2>
        <p className="mt-1 text-sm text-slate-500">
          Browse published internships now. Personalized matching, research discovery,
          and fellowship discovery are still being built.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {SECTIONS.map((section) => {
            const selected = types.includes(section.key);
            return (
              <Link
                key={section.href}
                href={section.href}
                className="group rounded-3xl border border-slate-200 bg-white p-6 shadow-xs outline-none transition-colors duration-150 hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-[#eee9fa] text-[#6b5891]">
                    <section.icon className="size-4" aria-hidden="true" />
                  </span>
                  {selected && (
                    <span className="rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                      Selected
                    </span>
                  )}
                </div>
                <h3 className="mt-5 text-lg font-extrabold tracking-tight text-navy-900">{section.title}</h3>
                <p className="mt-1 text-[13px] leading-5 text-slate-500">{section.description}</p>
                <p className="mt-5 text-[12px] font-semibold text-brand-700">{section.key === "internship" ? "Browse internships" : "Matching coming soon"}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="mb-4 text-lg font-extrabold tracking-tight text-navy-900">Applications</h2>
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

function SnapshotRow({
  label,
  value,
  empty = "Not set",
}: {
  label: string;
  value: string[];
  empty?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-navy-900">
        {value.length > 0 ? value.join(", ") : <span className="font-normal text-slate-400">{empty}</span>}
      </dd>
    </div>
  );
}
