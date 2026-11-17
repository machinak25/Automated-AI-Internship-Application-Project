import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Bookmark, FileText, Sparkles, UserRound } from "lucide-react";
import { Logo } from "@/components/ui/logo";

/** Shared frame for the login, forgot-password and reset-password pages. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-1 flex-col bg-canvas">
      <div className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-slate-500 outline-none transition-colors hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to home
        </Link>
      </div>

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-12 px-5 pb-16 pt-6 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:pb-24">
        <aside className="hidden rounded-xl border border-slate-200 bg-white p-8 lg:block">
          <span className="inline-flex size-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <p className="mt-6 text-[11px] font-medium text-brand-700">Your internship workspace</p>
          <h2 className="mt-3 text-[30px] font-semibold leading-[1.25] tracking-[-0.035em] text-navy-900">Find a role.<br />Prepare your next step.</h2>
          <p className="mt-4 text-[13px] leading-6 text-slate-500">Explore employer listings and keep your shortlist, profile and resumes together.</p>
          <ul className="mt-8 space-y-3">
            {[
              { icon: UserRound, label: "One profile, all your experience", color: "bg-white" },
              { icon: Bookmark, label: "Saved roles you can return to", color: "bg-slate-50" },
              { icon: FileText, label: "Your resume, kept private", color: "bg-slate-50" },
            ].map((item) => (
              <li key={item.label} className="flex items-center gap-3 text-[13px] font-semibold text-navy-900">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${item.color}`}><item.icon className="size-4" aria-hidden="true" /></span>
                {item.label}
              </li>
            ))}
          </ul>
        </aside>
        <div className="mx-auto w-full max-w-md animate-fade-up">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
            {children}
          </div>
          <p className="mx-auto mt-5 max-w-xs text-center text-[12px] leading-5 text-slate-500">
            Your account keeps your saved information together.
          </p>
        </div>
      </div>
    </main>
  );
}
