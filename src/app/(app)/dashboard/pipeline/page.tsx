import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { PipelineOverview } from "@/components/admin/pipeline-overview";

export const metadata: Metadata = { title: "Internship pipeline", robots: { index: false, follow: false } };

/** Read-only admin view. Data is returned only to accounts listed in pipeline_admins (migration 0006). */
export default function PipelinePage() {
  return (
    <>
      <PageHeader
        eyebrow="Admin · read only"
        title="Internship pipeline"
        description="Aggregate counts from the automated internship pipeline. Nothing on this page can change imports, permissions or listings."
      />
      <PipelineOverview />
    </>
  );
}
