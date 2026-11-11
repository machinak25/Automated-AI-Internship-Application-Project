"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  ClipboardList,
  Compass,
  FileText,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  LogOut,
  Menu,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ProgressBar } from "@/components/ui/progress-bar";
import { displayName } from "@/lib/profile";
import { getCompletion, needsOnboarding } from "@/lib/setup";
import { cn } from "@/lib/utils";
import { useSession } from "./session-provider";
import { SetupNotice } from "./setup-notice";

type NavItem = { href: string; label: string; icon: LucideIcon };

const NAV_GROUPS: Array<{ label?: string; items: NavItem[] }> = [
  {
    items: [{ href: "/dashboard", label: "Overview", icon: LayoutDashboard }],
  },
  {
    label: "Discover",
    items: [
      { href: "/dashboard/explore", label: "Explore Opportunities", icon: Compass },
      { href: "/dashboard/research", label: "Research", icon: FlaskConical },
      { href: "/dashboard/fellowships", label: "Fellowships", icon: Award },
    ],
  },
  {
    label: "Apply",
    items: [{ href: "/dashboard/applications", label: "Applications", icon: ClipboardList }],
  },
  {
    label: "Your profile",
    items: [
      { href: "/profile", label: "Profile", icon: UserRound },
      { href: "/dashboard/questionnaire", label: "Questionnaire", icon: ListChecks },
      { href: "/dashboard/resume", label: "Resume", icon: FileText },
    ],
  },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const session = useSession();
  const { email, profile, signOut } = session;
  const [signingOut, setSigningOut] = useState(false);
  const completion = getCompletion(session);
  const name = displayName(profile, email);
  const initial = name.charAt(0).toUpperCase() || "A";

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Logo href="/dashboard" />
      </div>

      <nav aria-label="Dashboard" className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
        {NAV_GROUPS.map((group, index) => (
          <div key={group.label ?? index}>
            {group.label && (
              <p className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
                        active
                          ? "bg-slate-100 text-navy-900"
                          : "text-slate-600 hover:bg-slate-100/70 hover:text-navy-900"
                      )}
                    >
                      <item.icon
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-colors",
                          active
                            ? "text-brand-600"
                            : "text-slate-400 group-hover:text-slate-600"
                        )}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-3 border-t border-slate-200 p-3">
        {completion.next && (
          <Link
            href={completion.next.href}
            onClick={onNavigate}
            className="block rounded-lg border border-slate-200 bg-white p-3 outline-none transition-colors hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-navy-900">Profile completion</span>
              <span className="tabular-nums text-slate-500">{completion.percent}%</span>
            </div>
            <ProgressBar value={completion.percent} label="Profile completion" className="mt-2" />
            <p className="mt-2 truncate text-[12px] text-slate-500">
              Next: {completion.next.label}
            </p>
          </Link>
        )}

        <div className="flex items-center gap-2.5 px-1">
          <div
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[12px] font-semibold text-white"
          >
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-navy-900">{name}</p>
            {name !== email && <p className="truncate text-[12px] text-slate-500">{email}</p>}
          </div>
          <button
            type="button"
            title="Log out"
            aria-label="Log out"
            disabled={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut();
            }}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-50"
          >
            <LogOut className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { profile, loadError } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);

  // New accounts, and accounts midway through onboarding, finish that first.
  // Skipped when the account couldn't be loaded, so a database problem can
  // never turn into a redirect.
  const mustOnboard = !loadError && needsOnboarding(profile);

  useEffect(() => {
    if (mustOnboard) router.replace("/onboarding");
  }, [mustOnboard, router]);

  if (mustOnboard) {
    return (
      <div
        role="status"
        className="flex min-h-screen flex-1 items-center justify-center gap-2.5 text-sm text-slate-500"
      >
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Taking you to setup…
      </div>
    );
  }

  return (
    <div className="min-h-screen flex-1 bg-canvas">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200 bg-white lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
        <Logo href="/dashboard" />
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
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Close navigation"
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
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <main className="lg:pl-60">
        <div className="mx-auto w-full max-w-5xl animate-fade-in px-4 py-8 sm:px-8 sm:py-10">
          <SetupNotice className="mb-6" />
          {children}
        </div>
      </main>
    </div>
  );
}
