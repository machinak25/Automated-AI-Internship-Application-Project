import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/ui/logo";

/** Shared frame for the login, forgot-password and reset-password pages. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-1 flex-col bg-canvas">
      <div className="flex h-14 items-center justify-between px-5 sm:px-8">
        <Logo />
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-slate-500 outline-none transition-colors hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to home
        </Link>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 pb-20 pt-8">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8">
            {children}
          </div>
          <p className="mt-5 text-center text-[12px] leading-5 text-slate-400">
            Internships, research opportunities, and fellowships — from one profile.
          </p>
        </div>
      </div>
    </main>
  );
}
