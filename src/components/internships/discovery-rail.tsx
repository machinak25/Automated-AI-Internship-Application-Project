"use client";

import type { MouseEvent } from "react";
import { Bookmark, MousePointer2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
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

const card = "mx-5 mb-5 rounded-xl border border-slate-200 bg-white p-4";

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
    <aside aria-label="Your shortlist and listing information" className={className}>
      <div className="flex h-12 shrink-0 items-center border-b border-slate-200 px-5 text-[12px] font-medium text-slate-500">Job details</div>
      <div className="flex min-h-64 flex-1 flex-col items-center justify-center px-8 py-10 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400"><MousePointer2 className="size-5" aria-hidden="true"/></span>
        <h2 className="mt-4 text-base font-semibold tracking-tight text-navy-900">Select an internship</h2>
        <p className="mt-2 max-w-xs text-[13px] leading-6 text-slate-500">Review the role, employer details and application options here without losing your place in the results.</p>
      </div>
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-navy-900">
            <Bookmark className="size-4 text-slate-400" aria-hidden="true" />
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

      <p className="px-5 pb-5 text-[11px] leading-5 text-slate-400">Listings come from employer career boards. Pay and deadlines are shown only when provided. Saving a role does not submit an application.</p>
    </aside>
  );
}
