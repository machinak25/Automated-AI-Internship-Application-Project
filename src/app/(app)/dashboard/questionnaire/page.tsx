import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { QuestionnaireForm } from "@/components/app/questionnaire-form";
import { QuestionnaireStatus } from "@/components/app/questionnaire-status";

export const metadata: Metadata = { title: "Application questions" };

export default function QuestionnairePage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Application questions"
        description="The questions nearly every application repeats. Answer them once here; Applyra reuses your answers and never fills in anything you haven't said."
        action={<QuestionnaireStatus />}
      />
      <QuestionnaireForm />
    </div>
  );
}
