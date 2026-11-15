"use client";

import { useMemo, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { ArrowUpRight, Banknote, CalendarDays, CircleCheck, MapPin, Monitor } from "lucide-react";
import { findRequirements, parseDescription, statedPay } from "@/lib/internship-description";
import { OPPORTUNITY_TYPE_LABELS, categoryLabel } from "@/lib/internship-view";
import { WORK_MODE_LABELS, internshipDate, type Internship } from "@/lib/internships";
import { cn } from "@/lib/utils";
import { companyLogo } from "@/lib/company-logos";
import { ApplyLink, Badge, CompanyMark, SaveControl, type SaveState } from "./listing-parts";

function Fact({ icon, label, children, muted = false }: { icon: ReactNode; label: string; children: ReactNode; muted?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-start gap-2 text-[12px] leading-5 @xl:text-[13px]", muted ? "text-slate-400" : "text-[#4c5c53]")}>
      <span className="mt-0.5 shrink-0 text-[#7e9485] [&_svg]:size-4" aria-hidden="true">{icon}</span>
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
  job: Internship;
  href: string;
  selected: boolean;
  save: SaveState;
  onToggleSave: () => void;
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** Wide employer-led cards adapt to the feed's width, including split-view mode. */
export function InternshipCard({ job, href, selected, save, onToggleSave, onOpen }: InternshipCardProps) {
  const { requirements, pay } = useMemo(() => ({
    requirements: findRequirements(parseDescription(job.description)),
    pay: statedPay(job.description),
  }), [job.description]);
  const category = categoryLabel(job.category);
  const deadline = internshipDate(job.application_deadline);
  const checked = internshipDate(job.last_verified_at);
  const workMode = job.work_mode ? WORK_MODE_LABELS[job.work_mode] : null;
  const brand = companyLogo(job.company, job.board_id);

  return (
    <article data-job-card={job.id} className={cn(
      "internship-listing group relative overflow-hidden rounded-[24px] border bg-white shadow-[0_3px_18px_-12px_#173c2d24] transition-[border-color,box-shadow] duration-200",
      selected ? "border-[#438764] ring-2 ring-[#438764]/10" : "border-[#e3e9df] hover:border-[#bfcfbe] hover:shadow-[0_12px_32px_-18px_#244a3438]"
    )} style={{ "--company-accent": brand?.accent ?? "#3e8064", "--company-wash": brand?.wash ?? "#eef5ee" } as CSSProperties}>
      <div aria-hidden="true" className="company-card-accent" />
      <div className="flex items-start gap-3.5 px-4 pb-4 pt-5 @xl:gap-5 @xl:px-6 @xl:pb-5 @xl:pt-6">
        <div className="company-identity flex shrink-0 items-center justify-center rounded-[22px] p-1.5 @xl:p-2" style={{ backgroundColor: brand?.wash ?? "#eef5ee" }}>
          <CompanyMark company={job.company} boardId={job.board_id} className="size-[58px] rounded-[16px] text-xl @xl:size-[76px] @xl:rounded-[18px] @3xl:size-[84px]" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[#5e6d60] @xl:text-[14px]">{job.company}</p>
          <h2 className="mt-1.5 break-words text-[18px] font-extrabold leading-[1.35] tracking-[-0.035em] text-[#1f3328] @xl:text-[23px] @2xl:text-[25px]">
            <a href={href} onClick={onOpen} data-job-link={job.id} aria-current={selected ? "true" : undefined}
              className="outline-none transition-colors after:absolute after:inset-0 after:rounded-[24px] group-hover:text-brand-700 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand-500/60">
              {job.title}
            </a>
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Badge tone="mint">{OPPORTUNITY_TYPE_LABELS[job.opportunity_type]}</Badge>
            {category && <span title="Category inferred from the role title and department"><Badge tone="brand">{category}</Badge></span>}
            {deadline && <Badge tone="amber">Apply by {deadline}</Badge>}
          </div>
        </div>
      </div>

      <dl className="mx-4 flex flex-wrap gap-x-5 gap-y-2 rounded-xl bg-[#f7f9f5] px-3.5 py-3 @xl:mx-6 @xl:px-4">
        <Fact icon={<MapPin />} label="Location" muted={!job.location}>{job.location || "Location not listed"}</Fact>
        {workMode && <Fact icon={<Monitor />} label="Work arrangement">{workMode}</Fact>}
        {pay && <Fact icon={<Banknote />} label="Pay stated in the posting"><span title="Quoted from the employer's posting">{pay}</span></Fact>}
        {deadline && <Fact icon={<CalendarDays />} label="Application deadline">{deadline}</Fact>}
      </dl>

      {requirements && (
        <div className="mx-6 hidden border-b border-[#eef0f4] py-4 @3xl:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">{requirements.heading}{requirements.items.length > 2 && ` · First 2 of ${requirements.items.length}`}</p>
          <ul className="mt-2 space-y-1">
            {requirements.items.slice(0, 2).map(item => <li key={item} className="line-clamp-1 text-[13px] leading-5 text-slate-500">{item}</li>)}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 @xl:px-6">
        <div className="hidden min-w-0 @xl:block">
          <p className="text-[11px] font-medium text-[#83907f]">{publicationLabel(job.published_at, job.first_seen_at)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-[#9aa594]">
            <CircleCheck className="size-3 text-[#7a9d7d]" aria-hidden="true" />{checked ? `Checked ${checked}` : "Employer listing"}
          </p>
        </div>
        <div className="relative z-10 flex min-w-0 flex-1 flex-wrap items-center gap-2 @xl:ml-auto @xl:flex-none">
          <SaveControl job={job} save={save} onToggle={onToggleSave} compact />
          <a href={href} onClick={onOpen} tabIndex={-1} aria-hidden="true"
            className="relative hidden min-h-10 items-center justify-center gap-1.5 rounded-full border border-[#e7eaf0] bg-[#f7f8fa] px-3.5 text-[12px] font-semibold text-slate-600 transition-colors hover:bg-[#edf0f4] @xl:inline-flex">
            View details<ArrowUpRight className="size-3.5" />
          </a>
          <ApplyLink job={job} className="min-w-0 flex-1 @xl:flex-none @xl:px-5" />
        </div>
      </div>
    </article>
  );
}

export function InternshipCardSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-[20px] border border-[#e7eaf0] bg-[#fff] p-5 @xl:p-6">
      <div className="flex animate-pulse items-start gap-5">
        <div className="size-14 shrink-0 rounded-2xl bg-[#f0f2f6] @xl:size-[76px]" />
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
