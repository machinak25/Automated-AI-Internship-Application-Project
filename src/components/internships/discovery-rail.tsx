"use client";

import type { MouseEvent } from "react";
import { Bookmark, ShieldCheck } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CompanyMark } from "./listing-parts";

export type ShortlistItem = { id: string; title: string; company: string };

export type Shortlist =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; count: number; items: ShortlistItem[] };

type DiscoveryRailProps = {
  /** `null` while the session is still being checked. */
  signedIn: boolean | null;
  shortlist: Shortlist;
  hrefForJob: (id: string) => string;
  savedHref: string;
  onOpenJob: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
  onShowSaved: (event: MouseEvent<HTMLAnchorElement>) => void;
  className?: string;
};

const card = "rounded-[22px] border border-[#e4e8dc] bg-[#fff] p-5 shadow-[0_4px_16px_-12px_#223d2628]";

/** Right-hand column on wide screens: the visitor's own shortlist and how listings work. */
export function DiscoveryRail({
  signedIn,
  shortlist,
  hrefForJob,
  savedHref,
  onOpenJob,
  onShowSaved,
  className,
}: DiscoveryRailProps) {
  return (
    <aside aria-label="Your shortlist and listing information" className={cn("space-y-4", className)}>
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[14px] font-bold text-[#364a30]">
            <Bookmark className="size-4 text-[#859b76]" aria-hidden="true" />
            Your shortlist
          </h2>
          {shortlist.status === "ready" && signedIn && shortlist.count > 0 && (
            <span className="rounded-full bg-slate-100 px-2 text-[12px] font-medium tabular-nums leading-5 text-slate-600">
              {shortlist.count}
            </span>
          )}
        </div>

        {signedIn === null || (signedIn && shortlist.status === "loading") ? (
          <div aria-hidden="true" className="mt-4 animate-pulse space-y-2.5">
            <div className="h-4 w-4/5 rounded bg-slate-100" />
            <div className="h-4 w-3/5 rounded bg-slate-100" />
          </div>
        ) : !signedIn ? (
          <>
            <p className="mt-2 text-[13px] leading-5 text-slate-500">
              Sign in to save internships and come back to them later.
            </p>
            <ButtonLink href="/login" variant="secondary" size="sm" className="mt-3">
              Log in to save
            </ButtonLink>
          </>
        ) : shortlist.status === "error" ? (
          <p className="mt-2 text-[13px] leading-5 text-slate-500">
            Your saved internships couldn&apos;t be loaded right now.
          </p>
        ) : shortlist.status === "ready" && shortlist.count === 0 ? (
          <p className="mt-2 text-[13px] leading-5 text-slate-500">
            Nothing saved yet. Use <span className="font-medium text-navy-900">Save</span> on any
            listing to keep it here.
          </p>
        ) : shortlist.status === "ready" ? (
          <>
            <ul className="mt-3 divide-y divide-slate-100">
              {shortlist.items.map((item) => (
                <li key={item.id}>
                  <a
                    href={hrefForJob(item.id)}
                    onClick={(event) => onOpenJob(event, item.id)}
                    className="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-3 outline-none transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500/40"
                  >
                    <CompanyMark company={item.company} className="size-8 rounded-lg text-[13px]" />
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-[13px] font-medium leading-5 text-navy-900">{item.title}</span>
                      <span className="mt-0.5 block truncate text-[12px] text-slate-400">{item.company}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <a
              href={savedHref}
              onClick={onShowSaved}
              className="mt-2 inline-block rounded text-[13px] font-medium text-brand-600 outline-none hover:text-brand-700 hover:underline focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              {shortlist.count > shortlist.items.length
                ? `View all ${shortlist.count} saved`
                : "View saved internships"}
            </a>
          </>
        ) : null}
      </section>

      <section className="rounded-[22px] border border-[#e0e8c7] bg-[#eaf0d9] p-5 text-[#3c512e]">
        <span className="mb-5 flex size-11 -rotate-6 items-center justify-center rounded-[15px] border border-[#d6e1bb] bg-[#f7faee]">
          <ShieldCheck className="size-5 text-[#76944e]" aria-hidden="true" />
        </span>
        <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#899b6d]">A fresh perspective</p>
        <h2 className="mt-2 text-[24px] font-extrabold leading-[1.2] tracking-[-0.045em]">Great things<br />start somewhere.</h2>
        <p className="mt-3 text-[12px] leading-5 text-[#7b8968]">A first internship. A new interest. Your next chapter is yours to explore.</p>
        <ul className="mt-5 space-y-3.5 border-t border-[#d8e2c0] pt-4 text-[11px] leading-5 text-[#81906e]">
          <li>Listings come from employer careers boards and are reviewed before appearing here.</li>
          <li>Apply directly on the employer&apos;s site. Saving a role keeps it on your shortlist.</li>
          <li>
            Categories are inferred from role titles. Dates, pay, and work arrangements are only
            shown when the employer states them.
          </li>
        </ul>
      </section>
    </aside>
  );
}
