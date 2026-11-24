"use client";

import type { MatchResult } from "@/lib/internship-matching";
import { MatchSummary } from "./match-summary";


import { useMemo, type MouseEvent, type ReactNode } from "react";
import { ArrowUpRight, Banknote, CalendarDays, CircleCheck, MapPin, Monitor } from "lucide-react";
import { findRequirements, parseDescription, statedPay } from "@/lib/internship-description";
import { OPPORTUNITY_TYPE_LABELS, categoryLabel } from "@/lib/internship-view";
import { WORK_MODE_LABELS, internshipDate, type Internship } from "@/lib/internships";
import { cn } from "@/lib/utils";
import { ApplyLink, Badge, CompanyMark, SaveControl, type SaveState } from "./listing-parts";
import { ApplyWithApplyra } from '@/components/auto-apply/apply-button';

function Fact({ icon, label, children, muted = false }: { icon: ReactNode; label: string; children: ReactNode; muted?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-start gap-1.5 text-[12px] leading-5", muted ? "text-slate-400" : "text-slate-500")}>
      <span className="mt-0.5 shrink-0 text-slate-400 [&_svg]:size-3.5" aria-hidden="true">{icon}</span>
      <dt className="sr-only">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}

/** Relative age is used only when the employer supplied a publication date. */
function publicationLabel(value: string | null, firstSeen: string) {
  if (!value) return `Added ${internshipDate(firstSeen)}`;
  const elapsed = Date.now() - Date.parse(value);
  if (elapsed < 0 || !Number.isFinite(elapsed)) return `Published ${internshipDate(value)}`;
  const hours = Math.floor(elapsed / 3_600_000);
  if (hours < 1) return "Posted within the last hour";
  if (hours < 24) return `Posted ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `Posted ${days} ${days === 1 ? "day" : "days"} ago` : `Published ${internshipDate(value)}`;
}

type InternshipCardProps = {
  batchSelected?: boolean;
  batchDisabled?: boolean;
  onToggleBatch?: () => void;
  match?: MatchResult | null;
  job: Internship;
  href: string;
  selected: boolean;
  save: SaveState;
  onToggleSave: () => void;
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** Wide employer-led cards adapt to the feed's width, including split-view mode. */
export function InternshipCard({ job, href, selected, save, onToggleSave, onOpen, match, batchSelected, batchDisabled, onToggleBatch }: InternshipCardProps) {
  const { requirements, pay } = useMemo(() => ({
    requirements: findRequirements(parseDescription(job.description)),
    pay: statedPay(job.description),
  }), [job.description]);
  const category = categoryLabel(job.category);
  const deadline = internshipDate(job.application_deadline);
  const checked = internshipDate(job.last_verified_at);
  const workMode = job.work_mode ? WORK_MODE_LABELS[job.work_mode] : null;

  return (
    <article data-job-card={job.id} className={cn(
      "internship-listing group relative overflow-hidden rounded-xl border bg-white transition-[border-color,box-shadow] duration-150",
      selected ? "border-brand-500 shadow-[0_0_0_1px_var(--color-brand-500)]" : "border-slate-200 shadow-xs hover:border-slate-300"
    )}>
      {selected && <div aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-brand-600"/>}
      <div className="flex items-start gap-3 px-4 pt-4">
        {onToggleBatch && (
          <input
            type="checkbox"
            checked={Boolean(batchSelected)}
            disabled={batchDisabled}
            onChange={onToggleBatch}
            aria-label={`Select ${job.title} at ${job.company} for batch application`}
            className="relative z-10 mt-3 size-4 shrink-0 cursor-pointer accent-brand-600 disabled:cursor-not-allowed"
          />
        )}
        <CompanyMark company={job.company} boardId={job.board_id} className="size-10 rounded-lg text-sm" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[12px] font-medium leading-5 text-slate-500">{job.company}</p>
          <h2 className="mt-0.5 break-words text-[15px] font-semibold leading-[1.45] tracking-[-0.02em] text-navy-900">
            <a href={href} onClick={onOpen} data-job-link={job.id} aria-current={selected ? "true" : undefined}
              className="outline-none transition-colors after:absolute after:inset-0 after:rounded-xl group-hover:text-brand-700 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-500/60">
              {job.title}
            </a>
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone="mint">{OPPORTUNITY_TYPE_LABELS[job.opportunity_type]}</Badge>
            {category && <span title="Category inferred from the role title and department"><Badge tone="brand">{category}</Badge></span>}
            {deadline && <Badge tone="amber">Apply by {deadline}</Badge>}
          </div>
        </div>
        <div className="relative z-10 shrink-0"><SaveControl job={job} save={save} onToggle={onToggleSave} compact /></div>
      </div>

      <dl className="mx-4 mt-3 flex flex-wrap gap-x-4 gap-y-1 text-slate-500">
        <Fact icon={<MapPin />} label="Location" muted={!job.location}>{job.location || "Location not listed"}</Fact>
        {workMode && <Fact icon={<Monitor />} label="Work arrangement">{workMode}</Fact>}
        {pay && <Fact icon={<Banknote />} label="Pay stated in the posting"><span title="Quoted from the employer's posting">{pay}</span></Fact>}
        {deadline && <Fact icon={<CalendarDays />} label="Application deadline">{deadline}</Fact>}
      </dl>

      {match && (
        <div className="mx-4 mt-3">
          <MatchSummary match={match} />
        </div>
      )}

      {requirements && (
        <div className="mx-4 mt-3 hidden @3xl:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">{requirements.heading}{requirements.items.length > 2 && ` · First 2 of ${requirements.items.length}`}</p>
          <ul className="mt-2 space-y-1">
            {requirements.items.slice(0, 2).map(item => <li key={item} className="line-clamp-1 text-[13px] leading-5 text-slate-500">{item}</li>)}
          </ul>
        </div>
      )}

      <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-3">
        <div className="min-w-0 text-[10px] text-slate-500">
          <p>{publicationLabel(job.published_at, job.first_seen_at)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400">
            <CircleCheck className="size-3" aria-hidden="true" />{checked ? `Checked ${checked}` : "Employer listing"}
          </p>
        </div>
        <div className="relative z-10 flex min-w-0 flex-wrap items-center gap-2">
          <a href={href} onClick={onOpen} tabIndex={-1} aria-hidden="true"
            className="relative hidden items-center gap-1 text-[12px] font-medium text-slate-500 hover:text-brand-700 @2xl:inline-flex">
            View details<ArrowUpRight className="size-3.5" />
          </a>
          <ApplyWithApplyra job={job}/>
          <ApplyLink job={job} compact />
        </div>
      </div>
    </article>
  );
}

export function InternshipCardSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex animate-pulse items-start gap-3">
        <div className="size-10 shrink-0 rounded-lg bg-slate-100" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="h-6 w-40 max-w-full rounded-md bg-[#edf7f2]" />
          <div className="h-6 w-5/6 rounded-md bg-[#f0f2f6]" />
          <div className="h-4 w-2/5 rounded bg-[#f0f2f6]" />
        </div>
      </div>
      <div className="mt-5 grid animate-pulse grid-cols-2 gap-4 border-y border-[#eef0f4] py-5 @2xl:grid-cols-3">
        {[0, 1, 2].map(i => <div key={i} className="space-y-3"><div className="h-4 w-3/4 rounded bg-[#f0f2f6]" /><div className="h-4 w-3/5 rounded bg-[#f0f2f6]" /></div>)}
      </div>
      <div className="mt-4 flex justify-end gap-2"><div className="size-10 rounded-full bg-[#f0f2f6]" /><div className="h-10 w-44 max-w-[70%] rounded-full bg-[#e2f8ee]" /></div>
    </div>
  );
}
