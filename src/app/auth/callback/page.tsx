import type { Metadata } from "next";
import { AuthPage } from "@/components/auth/auth-page";
import { AuthCallback } from "@/components/auth/auth-callback";

export const metadata: Metadata = { title: "Signing in", robots: { index: false, follow: false } };

export default function AuthCallbackPage() {
  return (
    <AuthPage>
      <AuthCallback />
    </AuthPage>
  );
}
