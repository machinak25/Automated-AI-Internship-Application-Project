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
        "flex size-12 shrink-0 select-none items-center justify-center overflow-hidden rounded-2xl border border-[#e8eae6] bg-[#fff] text-lg font-semibold text-navy-900 shadow-[0_2px_8px_-4px_#18281f20]",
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
  neutral: "border border-[#e9ece6] bg-[#f5f6f2] text-[#687065]",
  brand: "border border-[#e9e1f8] bg-[#f3eefb] text-[#77519b]",
  amber: "border border-[#f4e9cb] bg-[#fcf6e8] text-[#927032]",
  mint: "border border-[#e1eddf] bg-[#f0f7ed] text-[#54794a]",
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
        "inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold leading-4 @xl:min-h-7 @xl:text-[11px] [&_svg]:size-3",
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
  const label = compact ? "sr-only @xl:not-sr-only" : undefined;
  const className = buttonStyles({
    variant: save.signedIn && save.saved ? "selected" : "secondary",
    size,
    className: cn("relative rounded-full", compact && "size-10 px-0 @xl:h-10 @xl:w-auto @xl:px-3.5"),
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
}: {
  job: Internship;
  size?: "sm" | "md";
  className?: string;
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
      className={cn(
        "relative inline-flex items-center justify-center gap-2 rounded-full bg-[#163f32] px-4 text-[12px] font-bold text-[#fff] outline-none transition-[background-color,box-shadow] hover:bg-[#245d48] hover:shadow-[0_4px_12px_-4px_#163f3245] focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2",
        size === "md" ? "min-h-11 px-5 text-[13px]" : "min-h-10",
        className
      )}
    >
      Apply on Employer Site
      <ExternalLink className="size-3.5" aria-hidden="true" />
      <span className="sr-only"> for {job.title} (opens in a new tab)</span>
    </a>
  );
}
