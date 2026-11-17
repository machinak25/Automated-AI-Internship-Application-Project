import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ButtonLink } from '@/components/ui/button';
import { SAVED_INTERNSHIPS_HREF } from '@/lib/internship-view';

export const metadata: Metadata = { title: "Applications" };

export default function ApplicationsPage() {
  return (
    <>
      <PageHeader
        title="Applications"
        description="Application preparation and employer submissions are different steps. Only confirmed activity should appear in your history."
        action={<ButtonLink href="/internships" size="sm">Explore internships</ButtonLink>}
      />
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4"><h2 className="text-sm font-semibold text-navy-900">Application history</h2><span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] text-slate-500">Tracking not available</span></div>
        <div className="hidden grid-cols-[2fr_1fr_1fr] border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-medium text-slate-500 sm:grid" aria-hidden="true"><span>Company and role</span><span>Submission status</span><span>Next action</span></div>
        <EmptyState icon={<ClipboardList aria-hidden="true"/>} title="Submission history isn’t connected yet" description="Aplyvio does not currently confirm submissions made on employer websites. Preparing or saving a role does not mean you have applied." className="rounded-none border-0 shadow-none"
          action={<ButtonLink href={SAVED_INTERNSHIPS_HREF} variant="secondary" size="sm">View saved internships</ButtonLink>}/>
      </div>
    </>
  );
}
