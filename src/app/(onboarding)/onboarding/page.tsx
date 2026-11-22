import type { Metadata } from "next";
import { OnboardingEntry } from "@/components/onboarding/onboarding-entry";

export const metadata: Metadata = { title: "Set up your account" };

export default function OnboardingPage() {
  return <OnboardingEntry />;
}
