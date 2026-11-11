"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { SetupNotice } from "@/components/app/setup-notice";
import { useSession } from "@/components/app/session-provider";

export function OnboardingShell({ children }: { children: ReactNode }) {
  const { email, profile, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-canvas">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
        <Logo href={profile ? "/dashboard" : "/"} />
        <div className="flex items-center gap-4 text-[13px]">
          <span className="hidden truncate text-slate-500 sm:inline">{email}</span>
          {profile && (
            <Link
              href="/dashboard"
              className="font-medium text-slate-600 hover:text-navy-900"
            >
              Finish later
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

      <main className="flex-1 px-4 py-10 sm:px-8">
        <div className="mx-auto w-full max-w-2xl">
          <SetupNotice className="mb-6" />
        </div>
        {children}
      </main>
    </div>
  );
}
