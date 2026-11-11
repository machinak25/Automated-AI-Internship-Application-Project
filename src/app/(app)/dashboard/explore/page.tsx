import type { Metadata } from "next";
import { Compass } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Explore Opportunities" };

export default function ExplorePage() {
  return (
    <>
      <PageHeader
        title="Explore Opportunities"
        description="Internships and other openings matched to your major, university, and graduation year."
      />
      <EmptyState
        icon={<Compass aria-hidden="true" />}
        badge="Coming soon"
        title="No opportunities to show yet"
        description="Opportunity matching is still being built. Keep your profile up to date so your matches are ready when it launches."
        action={
          <ButtonLink href="/profile" variant="secondary" size="sm">
            Review profile
          </ButtonLink>
        }
      />
    </>
  );
}
