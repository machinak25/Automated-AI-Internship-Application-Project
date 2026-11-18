"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from 'next/navigation';
import {
  Award,
  Bookmark,
  BriefcaseBusiness,
  ClipboardList,
  FileText,
  FlaskConical,
  House,
  ListTodo,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MonitorPlay,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { INTERNSHIPS_PATH, SAVED_INTERNSHIPS_HREF } from "@/lib/internship-view";
import { cn } from "@/lib/utils";
import { betaEndpoint } from "@/lib/auto-apply";
import { useApplyAccess } from "@/lib/one-click-apply";
import { WorkspaceHeader } from './workspace-header';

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
    label: "Workspace",
    items: [
      { href: INTERNSHIPS_HREF, label: "Explore internships", icon: BriefcaseBusiness },
      { href: SAVED_INTERNSHIPS_HREF, label: "Saved internships", icon: Bookmark },
      { href: "/dashboard/applications", label: "Applications", icon: ClipboardList, soon: true },
      // Live Browser needs the Auto-Apply backend; without one the link would only lead to an "unavailable" page.
      ...(betaEndpoint() ? [{ href: "/live-browser", label: "Live Browser", icon: MonitorPlay }] : []),
      { href: "/dashboard/fellowships", label: "Fellowships", icon: Award, soon: true },
    ],
  },
  {
    label: "Your information",
    items: [
      { href: "/dashboard/resume", label: "Resume", icon: FileText },
      { href: "/profile", label: "Profile", icon: UserRound },
      { href: "/dashboard/questionnaire", label: "Questionnaire", icon: ListChecks },
    ],
  },
  {
    label: "More",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/dashboard/research", label: "Research", icon: FlaskConical, soon: true },
    ],
  },
];

/** Signed-out visitors only see pages they can actually open. */
const GUEST_NAV: NavGroup[] = [
  {
    items: [
      { href: "/", label: "Home", icon: House },
      { href: INTERNSHIPS_HREF, label: "Explore internships", icon: BriefcaseBusiness },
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
  // "In Progress" appears only for accounts the one-click apply beta is enabled for.
  const oneClick = useApplyAccess();
  const memberNav = oneClick?.allowed
    ? MEMBER_NAV.map((group, i) => i !== 0 ? group : { ...group, items: [...group.items.slice(0, 2),
        { href: "/in-progress", label: "In Progress", icon: ListTodo }, ...group.items.slice(2)] })
    : MEMBER_NAV;
  const groups = account === "loading" ? [] : member ? memberNav : GUEST_NAV;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center border-b border-slate-100 px-5">
        <Logo href={member ? "/dashboard" : "/"} />
      </div>

      <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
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
              <p className="mb-2 px-2.5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = activeHref === item.href || (activeHref === '/auto-apply' && item.href === '/dashboard/applications');
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex h-10 items-center gap-2.5 rounded-lg border px-2.5 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
                        active
                          ? "border-brand-200/50 bg-brand-50 font-semibold text-brand-700"
                          : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-navy-900"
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
                        <span className="rounded border border-slate-200 px-1 text-[9px] font-medium leading-4 text-slate-400">
                          Planned<span className="sr-only">: not available yet</span>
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
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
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
              className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[12px] font-semibold text-slate-600"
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
  const drawerRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const pageNames: Record<string,string> = {applications:'Applications',resume:'Resume',questionnaire:'Questionnaire',fellowships:'Fellowships',research:'Research',pipeline:'Pipeline',explore:'Explore opportunities'};
  const pageName = pathname === '/live-browser' ? 'Live Browser' : pathname === '/internships' ? 'Explore internships' : pathname === '/auto-apply' ? 'Apply with Aplyvio' :
    pathname === '/profile' ? 'Profile' : pathname === '/dashboard' ? 'Overview' :
    (pageNames[pathname.split('/').at(-1) ?? ''] ?? 'Workspace');

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const resize = (event: MediaQueryListEvent) => { if (event.matches) setMenuOpen(false); };
    desktop.addEventListener('change', resize);
    return () => desktop.removeEventListener('change', resize);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    drawerRef.current?.querySelector<HTMLElement>('[data-nav-close]')?.focus();
    document.body.classList.add('overflow-hidden');
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
      if (event.key !== 'Tab') return;
      const controls = [...(drawerRef.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled)') ?? [])];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); document.body.classList.remove('overflow-hidden'); previous?.focus(); };
  }, [menuOpen]);

  return (
    <div className="min-h-screen flex-1 bg-canvas">
      {/* Desktop sidebar */}
      <aside
        inert={navigationInert}
        className="fixed inset-y-0 left-0 z-30 hidden w-56 border-r border-slate-200 bg-white lg:block"
      >
        {sidebar()}
      </aside>

      {/* Mobile top bar */}
      <header
        inert={navigationInert || menuOpen}
        className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 lg:hidden"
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
          <aside ref={drawerRef} className="relative h-full w-64 max-w-[85%] animate-fade-in border-r border-slate-200 bg-white shadow-lg">
            <button
              type="button"
              data-nav-close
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

      <div className="lg:pl-56">
        <WorkspaceHeader title={pageName} inert={navigationInert || menuOpen}/>
        <main inert={menuOpen} id="main-content">{children}</main>
      </div>
    </div>
  );
}
