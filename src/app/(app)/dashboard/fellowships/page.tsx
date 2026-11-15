import type { Metadata } from "next";
import { Award } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Fellowships" };

export default function FellowshipsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Make space for bigger ideas"
        title="Fellowships"
        description="Funded programs, scholarships, and academic awards you may be eligible for."
      />
      <EmptyState
        icon={<Award aria-hidden="true" />}
        badge="Coming soon"
        title="No fellowships yet"
        description="Fellowship matching is still being built. Programs that fit your profile and graduation year will appear here."
        action={
          <ButtonLink href="/profile" variant="secondary" size="sm">
            Review profile
          </ButtonLink>
        }
      />
    </>
  );
}
