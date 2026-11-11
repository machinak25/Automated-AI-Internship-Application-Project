import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/components/auth/auth-page";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <AuthPage>
      <Suspense
        fallback={
          <p role="status" className="text-sm text-slate-500">
            Loading sign-in form…
          </p>
        }
      >
        <LoginForm />
      </Suspense>
    </AuthPage>
  );
}
