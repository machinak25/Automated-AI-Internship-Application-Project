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
        title="Fellowships"
        description="A place for funded programs, scholarships and academic opportunities."
      />
      <EmptyState
        icon={<Award aria-hidden="true" />}
        badge="Not available yet"
        title="Fellowship discovery is being prepared"
        description="There isn’t a connected fellowship feed yet. Keep your interests and education up to date, or browse the internship listings available now."
        action={
          <div className="flex flex-wrap justify-center gap-2"><ButtonLink href="/internships" size="sm">Explore internships</ButtonLink><ButtonLink href="/profile#preferences" variant="secondary" size="sm">Edit interests</ButtonLink></div>
        }
      />
    </>
  );
}
