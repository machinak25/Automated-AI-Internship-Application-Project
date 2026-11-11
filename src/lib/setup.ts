import { isProfileBasicsComplete, type Profile } from "./profile";
import { isQuestionnaireComplete, type Questionnaire } from "./questionnaire";
import type { Resume } from "./resumes";

export type SetupState = {
  profile: Profile | null;
  resumes: Resume[];
  questionnaire: Questionnaire | null;
};

export type SetupStep = {
  key: "profile" | "preferences" | "resume" | "questionnaire";
  label: string;
  description: string;
  href: string;
  done: boolean;
};

/** The four things a student does once so Applyra can work for them. */
export function getSetupSteps({ profile, resumes, questionnaire }: SetupState): SetupStep[] {
  return [
    {
      key: "profile",
      label: "Complete your profile",
      description: "Name, university, major, and graduation year.",
      href: "/profile",
      done: isProfileBasicsComplete(profile),
    },
    {
      key: "preferences",
      label: "Choose what you're looking for",
      description: "Internships, research, fellowships, or jobs.",
      href: "/profile#preferences",
      done: (profile?.opportunity_types.length ?? 0) > 0,
    },
    {
      key: "resume",
      label: "Upload your resume",
      description: "PDF or Word, kept private to your account.",
      href: "/dashboard/resume",
      done: resumes.length > 0,
    },
    {
      key: "questionnaire",
      label: "Answer the application questions",
      description: "Work eligibility, availability, and background.",
      href: "/dashboard/questionnaire",
      done: isQuestionnaireComplete(questionnaire),
    },
  ];
}

export function getSetupProgress(state: SetupState) {
  const steps = getSetupSteps(state);
  const completed = steps.filter((step) => step.done).length;
  return {
    steps,
    completed,
    total: steps.length,
    percent: Math.round((completed / steps.length) * 100),
    nextStep: steps.find((step) => !step.done) ?? null,
  };
}
