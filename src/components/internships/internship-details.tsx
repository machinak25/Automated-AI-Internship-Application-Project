"use client";

import type { MatchResult } from "@/lib/internship-matching";
import { MatchSummary } from "./match-summary";


import { useMemo, useState, type ReactNode, type Ref } from "react";
import { ArrowLeft, BriefcaseBusiness, Check, ExternalLink, Link2, ListChecks, LoaderCircle, X } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { parseDescription, statedPay, type DescriptionSection } from "@/lib/internship-description";
import { OPPORTUNITY_TYPE_LABELS, PROVIDER_LABELS, categoryLabel } from "@/lib/internship-view";
import { WORK_MODE_LABELS, employerUrl, internshipDate, type Internship } from "@/lib/internships";
import { cn } from "@/lib/utils";
import { ApplyLink, Badge, CompanyMark, SaveControl, type SaveState } from "./listing-parts";
import { ApplyWithApplyra } from '@/components/auto-apply/apply-button';

function DetailFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-navy-900">{children}</dd>
    </div>
  );
}

const unknown = <span className="font-normal text-slate-400">Not specified</span>;

function Section({ section, children }: { section: DescriptionSection; children?: ReactNode }) {
  return (
    <section
      className={cn(
        section.requirements && "rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-4 sm:px-5"
      )}
    >
      {section.overline && (
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {section.overline}
        </p>
      )}
      {section.heading && (
        <h4 className="flex items-center gap-2 text-[15px] font-semibold text-navy-900">
          {section.requirements && (
            <ListChecks className="size-4 shrink-0 text-brand-600" aria-hidden="true" />
          )}
          {section.heading}
        </h4>
      )}
      <div className={cn("space-y-3", (section.heading || section.overline) && "mt-2.5")}>
        {section.blocks.map((block, index) =>
          block.type === "list" ? (
            <ul key={index} className="space-y-2">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-[9px] size-1.5 shrink-0 rounded-full bg-slate-300"
                  />
                  <span className="min-w-0">{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p key={index}>{block.text}</p>
          )
        )}
        {children}
      </div>
    </section>
  );
}

function PostingLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex items-center gap-1.5 rounded text-[13px] font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 outline-none hover:decoration-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500/40"
    >
      {children}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * The same section layout as a full description, for listings whose source
 * only permits metadata. Every line comes from the listing's own structured
 * fields; nothing is written on the employer's behalf. The complete
 * description and requirements stay on the employer's original posting.
 */
function MetadataSections({ job, postingUrl }: { job: Internship; postingUrl: string | null }) {
  const type = OPPORTUNITY_TYPE_LABELS[job.opportunity_type];
  const posting = `${job.company}'s original posting`;
  const published = internshipDate(job.published_at);
  const added = internshipDate(job.first_seen_at);
  const checked = internshipDate(job.last_verified_at);
  const deadline = internshipDate(job.application_deadline);

  const listing: string[] = [`Listed on ${job.company}'s careers board, hosted on ${PROVIDER_LABELS[job.provider]}`];
  if (published) listing.push(`Published by ${job.company} on ${published}`);
  else if (added) listing.push(`Added to Aplyvio on ${added}`);
  if (checked) listing.push(`Last checked by Aplyvio on ${checked}`);
  listing.push(deadline ? `Apply by ${deadline} (UTC)` : "No application deadline listed");

  return (
    <div className="mt-4 space-y-6 break-words text-[13px] leading-6 text-slate-600">
      <Section
        section={{
          overline: "The role",
          heading: `${type} at ${job.company}`,
          requirements: false,
          blocks: [
            {
              type: "paragraph",
              text: `Aplyvio shows the key details ${job.company} publishes for this listing above. The complete description of the role is on ${posting}${postingUrl ? ", linked below" : ""}.`,
            },
          ],
        }}
      />
      <Section
        section={{
          overline: null,
          heading: "Requirements and qualifications",
          requirements: true,
          blocks: [
            {
              type: "paragraph",
              text: `${job.company} lists the requirements for this role on its original posting. Review them there before you apply.`,
            },
          ],
        }}
      >
        {postingUrl && <PostingLink href={postingUrl}>Read the full posting on {job.company}&apos;s site</PostingLink>}
      </Section>
      <Section
        section={{
          overline: "Listing details",
          heading: "Where this listing comes from",
          requirements: false,
          blocks: [{ type: "list", items: listing }],
        }}
      />
    </div>
  );
}

function CopyLinkButton() {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard access can be blocked; the address bar still holds the link. */
    }
  }

  return (
    <Button type="button" variant="ghost" onClick={copy}>
      {copied ? (
        <Check className="size-4 text-emerald-600" aria-hidden="true" />
      ) : (
        <Link2 className="size-4" aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
    </Button>
  );
}

type InternshipDetailsProps = {
  match?: MatchResult | null;
  job: Internship | null;
  loading: boolean;
  error: string | null;
  save: SaveState | null;
  onToggleSave: () => void;
  /** True when the panel covers the page (phones and tablets) instead of sitting beside the feed. */
  overlay: boolean;
  /** Link back to the current results without a listing selected. */
  closeHref: string;
  panelRef: Ref<HTMLElement>;
  onClose: () => void;
  onRetry: () => void;
};

/**
 * Listing details. Beside the feed on wide screens; a full-screen sheet on
 * phones and a right-hand drawer on tablets, so the feed underneath keeps its
 * scroll position.
 */
export function InternshipDetails({
  match,
  job,
  loading,
  error,
  save,
  onToggleSave,
  overlay,
  closeHref,
  panelRef,
  onClose,
  onRetry,
}: InternshipDetailsProps) {
  const sections = useMemo(() => (job ? parseDescription(job.description) : []), [job]);
  const pay = useMemo(() => (job ? statedPay(job.description) : null), [job]);
  const sourceUrl = job ? employerUrl(job.source_url) : null;
  const titleId = "internship-details-title";

  return (
    <>
      {/* Backdrop for the tablet drawer */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 hidden animate-fade-in bg-navy-950/30 md:block lg:hidden"
      />
      <section
        ref={panelRef}
        tabIndex={-1}
        role={overlay ? "dialog" : "region"}
        aria-modal={overlay || undefined}
        aria-labelledby={job ? titleId : undefined}
        aria-label={job ? undefined : "Internship details"}
        className="fixed inset-0 z-50 flex animate-fade-in flex-col border-l border-slate-200 bg-white outline-none md:left-auto md:w-[42rem] md:max-w-full md:border-l md:border-slate-200 md:shadow-2xl md:shadow-navy-950/20 lg:static lg:z-auto lg:w-auto lg:min-h-0 lg:max-w-none lg:shadow-none"
      >
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-3 sm:px-5">
          <a
            href={closeHref}
            onClick={(event) => {
              event.preventDefault();
              onClose();
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-slate-600 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40 lg:hidden"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to results
          </a>
          <p className="hidden text-[13px] font-medium text-slate-500 lg:block">Internship details</p>
          <button
            type="button"
            aria-label="Close details"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-md text-slate-500 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div role="status" className="flex h-64 items-center justify-center gap-2 text-sm text-slate-500">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading internship…
            </div>
          ) : error ? (
            <div className="p-5 sm:p-7">
              <Notice tone="error">{error}</Notice>
              <div className="mt-4 flex gap-2">
                <Button variant="secondary" size="sm" onClick={onRetry}>
                  Try again
                </Button>
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Back to results
                </Button>
              </div>
            </div>
          ) : !job || !save ? (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <span className="flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                <BriefcaseBusiness className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-5 text-[15px] font-semibold text-navy-900">
                This listing is no longer available
              </h2>
              <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">
                It may have closed or be under review. Browse the current listings for other
                opportunities.
              </p>
              <ButtonLink href="/internships" variant="secondary" size="sm" className="mt-5">
                Browse internships
              </ButtonLink>
            </div>
          ) : (
            <article className="@container mx-auto w-full max-w-3xl px-5 py-5 sm:px-6 sm:py-6">
              <div className="flex items-start gap-4">
                <div className="shrink-0">
                  <CompanyMark company={job.company} boardId={job.board_id} className="size-12 rounded-lg text-lg" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="mb-2 break-words text-sm font-semibold text-slate-500">{job.company}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="brand">{OPPORTUNITY_TYPE_LABELS[job.opportunity_type]}</Badge>
                    {internshipDate(job.application_deadline) && (
                      <Badge tone="amber">Apply by {internshipDate(job.application_deadline)}</Badge>
                    )}
                  </div>
                  <h2
                    id={titleId}
                    className="mt-2.5 break-words text-[21px] font-semibold leading-[1.35] tracking-[-0.03em] text-navy-900"
                  >
                    {job.title}
                  </h2>
                  {job.location && <p className="mt-2 break-words text-sm text-slate-500">{job.location}</p>}
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <ApplyWithApplyra job={job}/>
                <ApplyLink job={job} size="md" />
                <SaveControl job={job} save={save} onToggle={onToggleSave} size="md" />
                <CopyLinkButton />
              </div>
              <p className="mt-3 text-[12px] leading-5 text-slate-500">
                You apply on the employer&apos;s site. Saving a role keeps it on your shortlist and
                does not submit an application.
              </p>

              <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                <DetailFact label="Location">{job.location || unknown}</DetailFact>
                <DetailFact label="Work arrangement">
                  {job.work_mode ? WORK_MODE_LABELS[job.work_mode] : unknown}
                </DetailFact>
                <DetailFact label="Category">{categoryLabel(job.category) ?? unknown}</DetailFact>
                <DetailFact label={job.published_at ? "Published" : "Added to Aplyvio"}>
                  {internshipDate(job.published_at || job.first_seen_at) ?? unknown}
                </DetailFact>
                <DetailFact label="Application deadline">
                  {internshipDate(job.application_deadline) ? (
                    `${internshipDate(job.application_deadline)} (UTC)`
                  ) : (
                    <span className="font-normal text-slate-400">None listed</span>
                  )}
                </DetailFact>
                {pay && <DetailFact label="Pay (quoted from posting)">{pay}</DetailFact>}
              </dl>

              {match && (
                <div className="mt-6">
                  <MatchSummary match={match} detailed />
                </div>
              )}

              <h3 className="mt-6 text-[14px] font-semibold text-navy-900">
                About this opportunity
              </h3>
              {sections.length > 0 ? (
                <div className="mt-4 space-y-6 break-words text-[13px] leading-6 text-slate-600">
                  {sections.map((section, index) => (
                    <Section key={index} section={section} />
                  ))}
                </div>
              ) : (
                <MetadataSections job={job} postingUrl={sourceUrl ?? employerUrl(job.application_url)} />
              )}

              <div className="mt-8 rounded-xl border border-slate-200 p-4 sm:p-5">
                <p className="text-sm font-semibold text-navy-900">Ready to apply?</p>
                <p className="mt-1 text-[13px] leading-5 text-slate-500">
                  Applications for this role are completed on {job.company}&apos;s own site.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ApplyWithApplyra job={job}/>
                  <ApplyLink job={job} size="md" />
                  <SaveControl job={job} save={save} onToggle={onToggleSave} size="md" />
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 text-[12px] text-slate-500">
                <span>
                  Source: {job.company} careers board ({PROVIDER_LABELS[job.provider]}) · Last
                  checked {internshipDate(job.last_verified_at)}
                </span>
                {sourceUrl && (
                  <a
                    href={sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="rounded font-medium text-brand-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand-500/40"
                  >
                    Original posting<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </div>
            </article>
          )}
        </div>
      </section>
    </>
  );
}
