import type { Metadata } from "next";
import { QuestionnaireEditor } from "@/components/profile/questionnaire-editor";

export const metadata: Metadata = { title: "Universal questionnaire" };

export default function QuestionnairePage() {
  return <QuestionnaireEditor />;
}
