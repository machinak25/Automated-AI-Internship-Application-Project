import type { Metadata } from "next";
import { FlaskConical } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Research" };

export default function ResearchPage() {
  return (
    <>
      <PageHeader
        eyebrow="For the endlessly curious"
        title="Research"
        description="Labs, faculty-led projects, and research programs relevant to your field."
      />
      <EmptyState
        icon={<FlaskConical aria-hidden="true" />}
        badge="Coming soon"
        title="No research opportunities yet"
        description="Research matching is still being built. Your major and university will be used to surface relevant labs and programs here."
        action={
          <ButtonLink href="/profile" variant="secondary" size="sm">
            Review profile
          </ButtonLink>
        }
      />
    </>
  );
}
