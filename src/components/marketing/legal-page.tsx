import type { ReactNode } from "react";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { LEGAL } from "@/lib/legal";

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="text-lg font-semibold tracking-tight text-navy-900">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-7 text-slate-600 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-navy-900">{children}</div>
    </section>
  );
}

export function LegalPage({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <SiteHeader />
      <main className="flex-1 px-5 py-12 sm:px-8 sm:py-16">
        <article className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-10">
          {!LEGAL.reviewed && (
            <p role="note" className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Draft for owner review. Bracketed details are placeholders and this text is not yet in effect.
            </p>
          )}
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-navy-900">{title}</h1>
          <p className="mt-2 text-sm text-slate-500">Effective {LEGAL.effectiveDate} · Operated by {LEGAL.operator}</p>
          <p className="mt-5 text-[15px] leading-7 text-slate-600">{summary}</p>
          {children}
          <p className="mt-10 border-t border-slate-100 pt-6 text-sm text-slate-500">
            Questions? Contact {LEGAL.operator} at <strong className="text-navy-900">{LEGAL.contactEmail}</strong>.
          </p>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
