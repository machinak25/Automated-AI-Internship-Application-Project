import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { ResumeWorkspace } from "@/components/resume/resume-workspace";

export const metadata: Metadata = { title: "Resume" };

export default function ResumePage() {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Resume"
        description="Upload and manage your private PDF or DOCX files. Choose a primary resume and review any extracted information before saving it."
      />
      <ResumeWorkspace />
    </div>
  );
}
