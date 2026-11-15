"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Award,
  Bookmark,
  BriefcaseBusiness,
  ClipboardList,
  FileText,
  FlaskConical,
  House,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { INTERNSHIPS_PATH, SAVED_INTERNSHIPS_HREF } from "@/lib/internship-view";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** The page exists but the feature behind it isn't built yet. */
  soon?: boolean;
};
type NavGroup = { label?: string; items: NavItem[] };

const INTERNSHIPS_HREF = INTERNSHIPS_PATH;

const MEMBER_NAV: NavGroup[] = [
  {
    items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Discover",
    items: [
      { href: INTERNSHIPS_HREF, label: "Discover internships", icon: BriefcaseBusiness },
      { href: SAVED_INTERNSHIPS_HREF, label: "Saved internships", icon: Bookmark },
      { href: "/dashboard/research", label: "Research", icon: FlaskConical, soon: true },
      { href: "/dashboard/fellowships", label: "Fellowships", icon: Award, soon: true },
    ],
  },
  {
    label: "Apply",
    items: [
      { href: "/dashboard/applications", label: "My applications", icon: ClipboardList, soon: true },
    ],
  },
  {
    label: "Your profile",
    items: [
      { href: "/profile", label: "My profile", icon: UserRound },
      { href: "/dashboard/questionnaire", label: "Questionnaire", icon: ListChecks },
      { href: "/dashboard/resume", label: "Resume", icon: FileText },
    ],
  },
];

/** Signed-out visitors only see pages they can actually open. */
const GUEST_NAV: NavGroup[] = [
  {
    items: [
      { href: "/", label: "Home", icon: House },
      { href: INTERNSHIPS_HREF, label: "Discover internships", icon: BriefcaseBusiness },
    ],
  },
];

export type SidebarAccount = {
  name: string;
  email: string;
  signOut: () => void | Promise<void>;
};

type AppSidebarProps = {
  /** The nav entry to highlight. Includes the query string for saved internships. */
  activeHref: string;
  /** Signed-in account, `null` for a signed-out visitor, "loading" while unknown. */
  account: SidebarAccount | null | "loading";
  /** Optional content above the account row, e.g. profile completion. */
  extra?: ReactNode;
  /** Called after a link is chosen, so the mobile drawer can close. */
  onNavigate?: () => void;
};

export function AppSidebar({ activeHref, account, extra, onNavigate }: AppSidebarProps) {
  const [signingOut, setSigningOut] = useState(false);
  const member = account !== null && account !== "loading";
  const groups = account === "loading" ? [] : member ? MEMBER_NAV : GUEST_NAV;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-20 shrink-0 items-center px-5">
        <Logo href={member ? "/dashboard" : "/"} />
      </div>

      <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-3">
        {account === "loading" && (
          <div aria-hidden="true" className="space-y-2 px-2.5 pt-1.5">
            {[72, 88, 64, 80].map((width) => (
              <div
                key={width}
                className="h-4 animate-pulse rounded bg-slate-100"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        )}
        {groups.map((group, index) => (
          <div key={group.label ?? index}>
            {group.label && (
              <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = activeHref === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex h-10 items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
                        active
                          ? "bg-brand-50 font-semibold text-brand-700"
                          : "text-slate-600 hover:bg-slate-100/70 hover:text-navy-900"
                      )}
                    >
                      <item.icon
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600"
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.soon && (
                        <span className="rounded-full border border-slate-200 px-1.5 text-[10px] font-medium leading-4 text-slate-400">
                          Soon<span className="sr-only">: not available yet</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-3 border-t border-slate-200 p-3">
        {extra}

        {account === null && (
          <div className="rounded-2xl border border-brand-100 bg-brand-50/50 p-3.5">
            <p className="text-[13px] font-medium text-navy-900">Build your shortlist</p>
            <p className="mt-1 text-[12px] leading-5 text-slate-500">
              Create an account to save internships and keep one profile for every application.
            </p>
            <div className="mt-3 flex gap-2">
              <ButtonLink href="/login?mode=signup" size="sm" className="flex-1">
                Get started
              </ButtonLink>
              <ButtonLink href="/login" variant="secondary" size="sm" className="flex-1">
                Log in
              </ButtonLink>
            </div>
          </div>
        )}

        {member && (
          <div className="flex items-center gap-2.5 px-1">
            <div
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#eee9fa] text-[12px] font-bold text-[#6b5891]"
            >
              {account.name.charAt(0).toUpperCase() || "A"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-navy-900">{account.name}</p>
              {account.name !== account.email && (
                <p className="truncate text-[12px] text-slate-500">{account.email}</p>
              )}
            </div>
            <button
              type="button"
              title="Log out"
              aria-label="Log out"
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                try {
                  await account.signOut();
                } finally {
                  setSigningOut(false);
                }
              }}
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50"
            >
              <LogOut className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

type ShellFrameProps = {
  /** Renders the sidebar; `close` is passed when it sits inside the mobile drawer. */
  sidebar: (close?: () => void) => ReactNode;
  logoHref?: string;
  /** Takes the navigation out of the tab order while a full-screen panel is open. */
  navigationInert?: boolean;
  children: ReactNode;
};

/**
 * Page frame shared by every screen with the app navigation: a fixed sidebar
 * on large screens, and a top bar with a slide-in menu on small ones.
 */
export function ShellFrame({
  sidebar,
  logoHref = "/dashboard",
  navigationInert = false,
  children,
}: ShellFrameProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <div className="min-h-screen flex-1 bg-canvas">
      {/* Desktop sidebar */}
      <aside
        inert={navigationInert}
        className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200 bg-white lg:block"
      >
        {sidebar()}
      </aside>

      {/* Mobile top bar */}
      <header
        inert={navigationInert}
        className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden"
      >
        <Logo href={logoHref} />
        <button
          type="button"
          aria-label="Open navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
          className="flex size-9 items-center justify-center rounded-md text-slate-600 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <Menu className="size-5" aria-hidden="true" />
        </button>
      </header>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            tabIndex={-1}
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 animate-fade-in bg-navy-950/30"
          />
          <aside className="relative h-full w-64 max-w-[85%] animate-fade-in border-r border-slate-200 bg-white shadow-lg">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMenuOpen(false)}
              className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-md text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            {sidebar(() => setMenuOpen(false))}
          </aside>
        </div>
      )}

      <main className="lg:pl-60">{children}</main>
    </div>
  );
}
