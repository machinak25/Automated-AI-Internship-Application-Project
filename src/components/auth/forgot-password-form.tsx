"use client";

import { useState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { supabase } from "@/lib/supabase";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setFieldError("Enter a valid email address.");
      return;
    }

    setLoading(true);
    setFormError("");
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);

    if (error) {
      setFormError(error.message);
      return;
    }
    setSentTo(trimmed);
  }

  if (sentTo) {
    return (
      <div className="animate-fade-in text-center">
        <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-brand-100 bg-brand-50 text-brand-600">
          <MailCheck className="size-5" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">Check your email</h1>
        <p role="status" className="mt-2 text-sm leading-6 text-slate-500">
          If an account exists for{" "}
          <span className="font-medium text-slate-700">{sentTo}</span>, we sent a link to
          reset your password. It expires after a short time.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-block text-[13px] font-medium text-brand-600 hover:text-brand-700"
        >
          Back to log in
        </Link>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-navy-900">Reset your password</h1>
      <p className="mt-1.5 text-sm text-slate-500">
        Enter the email you signed up with and we&apos;ll send you a reset link.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@university.edu"
          value={email}
          error={fieldError || undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setFieldError("");
          }}
        />
        {formError && <Notice tone="error">{formError}</Notice>}
        <Button type="submit" loading={loading} className="w-full">
          {loading ? "Sending…" : "Send reset link"}
        </Button>
      </form>

      <p className="mt-6 text-center text-[13px] text-slate-500">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:text-brand-700">
          Log in
        </Link>
      </p>
    </div>
  );
}
