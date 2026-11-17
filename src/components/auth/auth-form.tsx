"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { GOOGLE_AUTH_ENABLED, GOOGLE_AUTH_LIMITED, startGoogleSignIn } from "@/lib/google-auth";
import { LEGAL } from "@/lib/legal";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

type Mode = "login" | "signup";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;
const AFTER_LOGIN = "/dashboard";

/** Google's standard multicolour "G" mark, as required by its sign-in branding guidelines. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Turns common Supabase auth errors into clearer wording. */
function describeError(err: unknown) {
  const message = err instanceof Error ? err.message : "";
  if (/invalid login credentials/i.test(message)) {
    return "Incorrect email or password.";
  }
  if (/email not confirmed/i.test(message)) {
    return "Please verify your email before logging in. Check your inbox for the verification link.";
  }
  return message || "Something went wrong. Please try again.";
}

export function AuthForm({ initialMode, afterLogin = AFTER_LOGIN }: { initialMode: Mode; afterLogin?: string }) {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [verificationSentTo, setVerificationSentTo] = useState("");
  const [googleLoading, setGoogleLoading] = useState(false);

  async function continueWithGoogle() {
    if (googleLoading || loading) return;
    setGoogleLoading(true);
    setFormError("");
    try {
      await startGoogleSignIn(afterLogin); // navigates to Google; the page unloads on success
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "We couldn't start Google sign-in. Please try again.");
      setGoogleLoading(false);
    }
  }

  const isSignup = mode === "signup";

  // Send anyone with an active session (including users arriving from the
  // email verification link) straight to the dashboard.
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
        router.replace(afterLogin);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, [router, afterLogin]);

  function switchMode(next: Mode) {
    setMode(next);
    setFieldErrors({});
    setFormError("");
    setVerificationSentTo("");
  }

  function validate() {
    const errors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = "Enter your email address.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }

    if (!password) {
      errors.password = "Enter your password.";
    } else if (isSignup && password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || !validate()) return;

    const trimmedEmail = email.trim();
    setLoading(true);
    setFormError("");

    try {
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/login`,
          },
        });

        if (error) throw error;

        if (data.session) {
          router.replace(afterLogin);
          return;
        }

        // With email confirmation on, Supabase returns a user with no
        // identities when the address is already registered.
        if (data.user && data.user.identities?.length === 0) {
          setFormError("An account with this email already exists. Try logging in instead.");
          setLoading(false);
          return;
        }

        setVerificationSentTo(trimmedEmail);
        setPassword("");
        setLoading(false);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) throw error;

        // Keep the loading state while the dashboard loads.
        router.replace(afterLogin);
      }
    } catch (err) {
      setFormError(describeError(err));
      setLoading(false);
    }
  }

  if (verificationSentTo) {
    return (
      <div className="animate-fade-in text-center">
        <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-brand-100 bg-brand-50 text-brand-600">
          <MailCheck className="size-5" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">
          Check your email
        </h1>
        <p role="status" className="mt-2 text-sm leading-6 text-slate-500">
          We sent a verification link to{" "}
          <span className="font-medium text-slate-700">{verificationSentTo}</span>. Open
          it to verify your account, then log in.
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-6 w-full"
          onClick={() => switchMode("login")}
        >
          Back to log in
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">
        {isSignup ? "Create your account" : "Welcome back"}
      </h1>
      <p className="mt-1.5 text-sm text-slate-500">
        {isSignup
          ? "Start building your career profile."
          : "Log in to your Aplyvio account."}
      </p>

      <div
        role="tablist"
        aria-label="Authentication mode"
        className="mt-6 grid grid-cols-2 rounded-2xl bg-slate-100 p-1.5"
      >
        {(["login", "signup"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={mode === option}
            onClick={() => switchMode(option)}
            className={cn(
              "h-10 rounded-xl text-[13px] font-semibold outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
              mode === option
                ? "bg-white text-navy-900 shadow-xs"
                : "text-slate-500 hover:text-navy-900"
            )}
          >
            {option === "login" ? "Log in" : "Sign up"}
          </button>
        ))}
      </div>

      {GOOGLE_AUTH_ENABLED && (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => void continueWithGoogle()}
            disabled={googleLoading || loading}
            className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-navy-900 shadow-xs outline-none transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60"
          >
            <GoogleMark />
            {googleLoading ? "Opening Google…" : "Continue with Google"}
          </button>
          <p className="mt-2 text-center text-[12px] leading-5 text-slate-500">
            Already have an account? Choose the Google account with that same email to keep your saved information.
          </p>
          {GOOGLE_AUTH_LIMITED && (
            <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-center text-[12px] leading-5 text-slate-600">
              Google sign-in is in early access. If Google says access is blocked, please sign up with your email below.
            </p>
          )}
          <div className="mt-5 flex items-center gap-3 text-[12px] text-slate-400" aria-hidden="true">
            <span className="h-px flex-1 bg-slate-200" />or use email<span className="h-px flex-1 bg-slate-200" />
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className={GOOGLE_AUTH_ENABLED ? "mt-5 space-y-4" : "mt-6 space-y-4"}>
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@university.edu"
          value={email}
          error={fieldErrors.email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
        />

        <Field
          id="password"
          label="Password"
          type={showPassword ? "text" : "password"}
          autoComplete={isSignup ? "new-password" : "current-password"}
          placeholder={isSignup ? `At least ${MIN_PASSWORD_LENGTH} characters` : "Your password"}
          value={password}
          error={fieldErrors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password)
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          trailing={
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
          }
        />

        {!isSignup && (
          <div className="-mt-1 text-right">
            <Link
              href="/forgot-password"
              className="rounded text-[13px] font-medium text-slate-500 outline-none hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              Forgot password?
            </Link>
          </div>
        )}

        {formError && <Notice tone="error">{formError}</Notice>}

        <Button type="submit" loading={loading} className="w-full">
          {loading ? "Please wait…" : isSignup ? "Create account" : "Log in"}
        </Button>
        {isSignup && LEGAL.reviewed && (
          <p className="text-center text-[12px] leading-5 text-slate-500">
            By creating an account, you agree to the{" "}
            <Link href="/terms" className="font-medium text-brand-700 underline">Terms of Service</Link> and{" "}
            <Link href="/privacy" className="font-medium text-brand-700 underline">Privacy Policy</Link>.
          </p>
        )}
      </form>

      <p className="mt-6 text-center text-[13px] text-slate-500">
        {isSignup ? "Already have an account?" : "Don't have an account?"}{" "}
        <button
          type="button"
          onClick={() => switchMode(isSignup ? "login" : "signup")}
          className="rounded font-medium text-brand-600 outline-none hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          {isSignup ? "Log in" : "Sign up"}
        </button>
      </p>
    </div>
  );
}
