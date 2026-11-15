"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { supabase } from "@/lib/supabase";

const MIN_PASSWORD_LENGTH = 6;

type Phase = "checking" | "ready" | "invalid";

/**
 * Landing page for the link in the password-reset email. Supabase signs the
 * user in from the link; we then let them choose a new password.
 */
export function ResetPasswordForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        setPhase("ready");
      }
    });

    // Give the client a moment to process the tokens in the URL.
    const timer = window.setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setPhase(data.session ? "ready" : "invalid");
    }, 1500);

    return () => {
      active = false;
      window.clearTimeout(timer);
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    }
    if (confirm !== password) nextErrors.confirm = "Passwords don't match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setFormError("");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setFormError(error.message);
      setSaving(false);
      return;
    }
    router.replace("/dashboard");
  }

  if (phase === "checking") {
    return (
      <div role="status" className="flex items-center justify-center gap-2.5 py-6 text-sm text-slate-500">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Checking your reset link…
      </div>
    );
  }

  if (phase === "invalid") {
    return (
      <div className="text-center">
        <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">
          This link isn&apos;t valid
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Reset links expire after a short time and can only be used once. Request a new one
          and open it from the same browser.
        </p>
        <Link
          href="/forgot-password"
          className="mt-6 inline-block text-[13px] font-medium text-brand-600 hover:text-brand-700"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  const toggle = (
    <button
      type="button"
      aria-label={showPassword ? "Hide password" : "Show password"}
      aria-pressed={showPassword}
      onClick={() => setShowPassword((shown) => !shown)}
      className="flex size-8 items-center justify-center rounded-md text-slate-400 outline-none transition-colors hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-brand-500/40"
    >
      {showPassword ? (
        <EyeOff className="size-4" aria-hidden="true" />
      ) : (
        <Eye className="size-4" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div>
      <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-slate-500">You&apos;ll stay logged in after saving.</p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
        <Field
          id="password"
          label="New password"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          trailing={toggle}
        />
        <Field
          id="confirm"
          label="Confirm new password"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          value={confirm}
          error={errors.confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setErrors((prev) => ({ ...prev, confirm: undefined }));
          }}
        />
        {formError && <Notice tone="error">{formError}</Notice>}
        <Button type="submit" loading={saving} className="w-full">
          {saving ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </div>
  );
}
