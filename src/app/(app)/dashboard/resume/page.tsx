import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ResumeManager } from "@/components/app/resume-manager";

export const metadata: Metadata = { title: "Resume" };

export default function ResumePage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Resume"
        description="Keep up to five resumes on file, for example one for internships and one for research. The default is the one Applyra attaches unless you pick another."
      />
      <ResumeManager />
    </div>
  );
}
