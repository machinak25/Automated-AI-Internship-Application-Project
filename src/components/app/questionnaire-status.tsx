"use client";

import { CircleCheck, CircleDashed } from "lucide-react";
import { isQuestionnaireComplete } from "@/lib/questionnaire";
import { useSession } from "./session-provider";

export function QuestionnaireStatus() {
  const { questionnaire } = useSession();
  const complete = isQuestionnaireComplete(questionnaire);

  return (
    <span
      className={
        complete
          ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[12px] font-medium text-emerald-700"
          : "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-500"
      }
    >
      {complete ? (
        <CircleCheck className="size-3.5" aria-hidden="true" />
      ) : (
        <CircleDashed className="size-3.5" aria-hidden="true" />
      )}
      {complete ? "Complete" : "Not finished"}
    </span>
  );
}
