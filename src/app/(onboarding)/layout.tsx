import type { ReactNode } from "react";
import { SessionProvider } from "@/components/app/session-provider";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";

/** Focused, sidebar-free layout for first-time setup. */
export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <OnboardingShell>{children}</OnboardingShell>
    </SessionProvider>
  );
}
