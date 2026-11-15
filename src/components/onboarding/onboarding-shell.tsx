"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { SetupNotice } from "@/components/app/setup-notice";
import { useSession } from "@/components/app/session-provider";
import { LogoMark } from "@/components/ui/logo";
import { needsOnboarding } from "@/lib/setup";

export function OnboardingShell({ children }: { children: ReactNode }) {
  const { email, profile, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);

  // Accounts that must finish setup first get no dashboard link, which would
  // only bounce them straight back here.
  const canLeave = !needsOnboarding(profile);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-canvas">
      <header className="flex h-20 items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
        <span className="inline-flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-navy-900">
          <LogoMark />
          Applyra
        </span>
        <div className="flex items-center gap-4 text-[13px]">
          <span className="hidden max-w-56 truncate text-slate-500 sm:inline">{email}</span>
          {canLeave && (
            <Link href="/dashboard" className="font-medium text-slate-600 hover:text-navy-900">
              Back to dashboard
            </Link>
          )}
          <button
            type="button"
            disabled={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut();
            }}
            className="font-medium text-slate-600 hover:text-navy-900 disabled:opacity-50"
          >
            Log out
          </button>
        </div>
      </header>

      <main className="flex-1 px-5 py-10 sm:px-8 sm:py-14">
        <div className="mx-auto w-full max-w-2xl">
          <SetupNotice className="mb-6" />
        </div>
        {children}
      </main>
    </div>
  );
}
