import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ResumeWorkspace } from "@/components/resume/resume-workspace";

export const metadata: Metadata = { title: "Resume" };

export default function ResumePage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Put your experience forward"
        title="Resume"
        description="Keep up to five resumes on file, for example one for internships and one for research. The default is the one Applyra attaches unless you pick another."
      />
      <ResumeWorkspace />
    </div>
  );
}
