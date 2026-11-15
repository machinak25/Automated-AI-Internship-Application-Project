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
        <aside className="hidden rounded-[32px] border border-[#dce5cc] bg-[#eaf0de] p-10 lg:block">
          <span className="inline-flex size-12 -rotate-6 items-center justify-center rounded-2xl bg-white text-brand-700">
            <Sparkles className="size-6" aria-hidden="true" />
          </span>
          <p className="mt-8 text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">Your next chapter starts here</p>
          <h2 className="mt-4 text-[42px] font-extrabold leading-[1.12] tracking-[-0.04em] text-navy-900">Big ambitions.<br />A little less busywork.</h2>
          <p className="mt-5 text-sm leading-7 text-slate-600">A place to find your next internship, keep your shortlist, and put your experience into one profile.</p>
          <ul className="mt-8 space-y-3">
            {[
              { icon: UserRound, label: "One profile, all your experience", color: "bg-white" },
              { icon: Bookmark, label: "A shortlist worth getting excited about", color: "bg-[#eee9fa]" },
              { icon: FileText, label: "Your resume, kept private", color: "bg-[#f8ecdb]" },
            ].map((item) => (
              <li key={item.label} className="flex items-center gap-3 text-[13px] font-semibold text-navy-900">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${item.color}`}><item.icon className="size-4" aria-hidden="true" /></span>
                {item.label}
              </li>
            ))}
          </ul>
        </aside>
        <div className="mx-auto w-full max-w-md animate-fade-up">
          <div className="rounded-[28px] border border-slate-200 bg-white p-7 shadow-[0_8px_36px_-24px_rgb(36_59_43/0.25)] sm:p-9">
            {children}
          </div>
          <p className="mx-auto mt-5 max-w-xs text-center text-[12px] leading-5 text-slate-500">
            A small step toward your next big thing.
          </p>
        </div>
      </div>
    </main>
  );
}
