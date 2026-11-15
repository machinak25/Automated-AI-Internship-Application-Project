import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { ResumeFirstOnboarding } from "@/components/onboarding/resume-first-onboarding";
import { RESUME_PREFILL_ENABLED } from "@/lib/resume-prefill";

export const metadata: Metadata = { title: "Set up your account" };

export default function OnboardingPage() {
  return RESUME_PREFILL_ENABLED ? <ResumeFirstOnboarding /> : <OnboardingFlow />;
}
