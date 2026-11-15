import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Applications" };

export default function ApplicationsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Every next step, together"
        title="Applications"
        description="Track every application and its status in one list."
      />
      <EmptyState
        icon={<ClipboardList aria-hidden="true" />}
        badge="Coming soon"
        title="No applications yet"
        description="Application tracking is still being built. When it launches, anything you apply to will be listed here."
      />
    </>
  );
}
