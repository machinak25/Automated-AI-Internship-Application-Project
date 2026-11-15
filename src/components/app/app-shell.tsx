"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { ProgressBar } from "@/components/ui/progress-bar";
import { displayName } from "@/lib/profile";
import { getCompletion, needsOnboarding } from "@/lib/setup";
import { AppSidebar, ShellFrame } from "./app-sidebar";
import { useSession } from "./session-provider";
import { SetupNotice } from "./setup-notice";

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const session = useSession();
  const { email, profile, signOut } = session;
  const completion = getCompletion(session);

  return (
    <AppSidebar
      activeHref={pathname}
      account={{ name: displayName(profile, email), email, signOut }}
      onNavigate={onNavigate}
      extra={
        completion.next && (
          <Link
            href={completion.next.href}
            onClick={onNavigate}
            className="block rounded-2xl border border-[#dce5cc] bg-[#f1f5e9] p-3.5 outline-none transition-colors hover:border-slate-300 focus-visible:ring-2 focus-visible:ring-brand-500/40"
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
        )
      }
    />
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { profile, loadError } = useSession();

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
    <ShellFrame sidebar={(close) => <SidebarContent onNavigate={close} />}>
      <div className="mx-auto w-full max-w-5xl animate-fade-in px-5 py-8 sm:px-8 sm:py-12">
        <SetupNotice className="mb-6" />
        {children}
      </div>
    </ShellFrame>
  );
}
