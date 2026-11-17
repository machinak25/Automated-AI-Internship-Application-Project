import { LEGAL } from "@/lib/legal";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";

const linkClass =
  "rounded text-[13px] text-slate-500 outline-none transition-colors hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-14 sm:px-8 md:flex-row md:items-start md:justify-between">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-3 text-[13px] leading-5 text-slate-500">
            Internships, research opportunities, and fellowships for college
            students — from one profile.
          </p>
        </div>

        <div className="flex gap-16">
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider text-slate-500">
              Product
            </p>
            <ul className="mt-3 space-y-2">
              <li>
                <a href="#opportunities" className={linkClass}>
                  Opportunities
                </a>
              </li>
              <li>
                <a href="#how-it-works" className={linkClass}>
                  How it works
                </a>
              </li>
              <li>
                <a href="#features" className={linkClass}>
                  Features
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider text-slate-500">
              Account
            </p>
            <ul className="mt-3 space-y-2">
              <li>
                <Link href="/login" className={linkClass}>
                  Log in
                </Link>
              </li>
              <li>
                <Link href="/login?mode=signup" className={linkClass}>
                  Get started
                </Link>
              </li>
              {/* Linked only once the owner has reviewed the legal text (src/lib/legal.ts). */}
              {LEGAL.reviewed && (
                <>
                  <li>
                    <Link href="/privacy" className={linkClass}>
                      Privacy Policy
                    </Link>
                  </li>
                  <li>
                    <Link href="/terms" className={linkClass}>
                      Terms of Service
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>
      </div>
      <div className="border-t border-slate-100">
        <p className="mx-auto max-w-6xl px-5 py-5 text-[12px] text-slate-400 sm:px-8">
          © 2026 Aplyvio. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
