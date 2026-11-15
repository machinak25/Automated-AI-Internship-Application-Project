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
        description="Browse published internships while personalized opportunity matching is being built."
      />
      <EmptyState
        icon={<Compass aria-hidden="true" />}
        badge="Internship discovery"
        title="Start with internships"
        description="Internship discovery is available now. Search employer listings and save the roles you want to pursue. Personalized matching is coming later."
        action={
          <ButtonLink href="/internships" variant="secondary" size="sm">
            Browse internships
          </ButtonLink>
        }
      />
    </>
  );
}
