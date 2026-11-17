"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Bookmark, ExternalLink, LoaderCircle } from "lucide-react";
import { buttonStyles } from "@/components/ui/button";
import { employerUrl, type Internship } from "@/lib/internships";
import { cn } from "@/lib/utils";
import { companyLogo } from "@/lib/company-logos";

/** Recognizable, locally hosted marks with an accessible initial-letter fallback. */
export function CompanyMark({ company, boardId, className }: { company: string; boardId?: string; className?: string }) {
  const logo = companyLogo(company, boardId);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const showLogo = logo && failedLogo !== logo.file;
  const initials = company.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word.charAt(0)).join("").toUpperCase();
  return (
    <span
      aria-hidden="true"
      data-company-mark={company}
      data-company-logo={showLogo ? logo.file : undefined}
      style={{ backgroundColor: showLogo ? (logo.surface ?? "#ffffff") : (logo?.wash ?? "#eef5ee"), color: logo?.accent ?? "#36694e" }}
      className={cn(
        "flex size-12 shrink-0 select-none items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-base font-semibold text-navy-900",
        className
      )}
    >
      {showLogo ? (
        <Image
          src={`/company-logos/${logo.file}`}
          alt=""
          width={96}
          height={96}
          unoptimized
          draggable={false}
          className="size-full object-contain p-[10%]"
          style={logo.symbolOnly ? { objectFit: "cover", objectPosition: "left center" } : undefined}
          onError={() => setFailedLogo(logo.file)}
        />
      ) : initials || "?"}
    </span>
  );
}

type BadgeTone = "neutral" | "brand" | "amber" | "mint";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "border border-slate-200 bg-slate-50 text-slate-500",
  brand: "border border-slate-200 bg-slate-50 text-slate-600",
  amber: "border border-amber-200 bg-amber-50 text-amber-800",
  mint: "border border-brand-100 bg-brand-50 text-brand-700",
};

export function Badge({
  tone = "neutral",
  icon,
  children,
}: {
  tone?: BadgeTone;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-5 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-4 [&_svg]:size-3",
        badgeTones[tone]
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/** What a listing needs to know about the visitor's bookmark for it. */
export type SaveState = {
  signedIn: boolean;
  saved: boolean;
  /** This listing's bookmark is being written. */
  busy: boolean;
  /** Bookmarks are still loading or couldn't be loaded. */
  unavailable: boolean;
};

export function SaveControl({
  job,
  save,
  onToggle,
  size = "sm",
  compact = false,
}: {
  job: Internship;
  save: SaveState;
  onToggle: () => void;
  size?: "sm" | "md";
  /** Hide the label on narrow cards; it stays available to screen readers. */
  compact?: boolean;
}) {
  const label = compact ? "sr-only" : undefined;
  const className = compact ? cn('relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50',
    save.signedIn && save.saved ? 'border-brand-200 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50') : buttonStyles({
    variant: save.signedIn && save.saved ? "selected" : "secondary",
    size,
    className: 'relative rounded-lg',
  });

  if (!save.signedIn) {
    return (
      <Link href="/login" className={className}>
        <Bookmark className="size-4" aria-hidden="true" />
        <span className={label}>Sign in to save</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={className}
      onClick={onToggle}
      disabled={save.unavailable || save.busy}
      aria-busy={save.busy || undefined}
      aria-pressed={save.saved}
      aria-label={`${save.saved ? "Remove from saved" : "Save"}: ${job.title} at ${job.company}`}
    >
      {save.busy ? (
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <Bookmark className={cn("size-4", save.saved && "fill-current")} aria-hidden="true" />
      )}
      <span className={label}>{save.saved ? "Saved" : "Save"}</span>
    </button>
  );
}

/** The primary action: always the employer's own application page, in a new tab. */
export function ApplyLink({
  job,
  size = "sm",
  className,
  compact = false,
}: {
  job: Internship;
  size?: "sm" | "md";
  className?: string;
  compact?: boolean;
}) {
  const href = employerUrl(job.application_url);

  if (!href) {
    return (
      <span className={cn("text-[13px] text-slate-500", className)}>
        Application link unavailable
      </span>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(compact ? 'relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-slate-500 outline-none hover:bg-slate-50 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40' : buttonStyles({variant:'secondary',size,className}),className)}
    >
      {compact ? <><span className="sr-only">Apply on </span>Employer Site</> : 'Apply on Employer Site'}
      <ExternalLink className="size-3.5" aria-hidden="true" />
      <span className="sr-only"> for {job.title} (opens in a new tab)</span>
    </a>
  );
}
