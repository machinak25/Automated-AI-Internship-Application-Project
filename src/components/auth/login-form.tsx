"use client";

import { useSearchParams } from "next/navigation";
import { AuthForm } from "./auth-form";

export function LoginForm() {
  const searchParams = useSearchParams();
  const mode = searchParams.get("mode") === "signup" ? "signup" : "login";

  // Reset the form when navigation changes the requested authentication mode.
  return <AuthForm key={mode} initialMode={mode} />;
}
