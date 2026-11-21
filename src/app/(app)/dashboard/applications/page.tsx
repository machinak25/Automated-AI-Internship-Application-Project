
import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { ApplicationHistory } from "@/components/apply/application-history";

export const metadata: Metadata = {
  title: "Applications",
};

export default function ApplicationsPage() {
  return (
    <>
      <PageHeader
        title="Applications"
        description="Track your application attempts, review employer confirmation evidence, and see which applications need your attention."
        action={
          <ButtonLink href="/internships" size="sm">
            Explore internships
          </ButtonLink>
        }
      />

      <ApplicationHistory />
    </>
  );
}
