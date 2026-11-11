"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormSection } from "@/components/ui/form-section";
import { Notice } from "@/components/ui/notice";
import { isSchemaError, SCHEMA_HELP } from "@/lib/db-errors";
import { saveProfile } from "@/lib/profile";
import {
  draftToProfile,
  toDraft,
  validateDraft,
  type DraftErrors,
  type ProfileDraft,
  type ProfileSection,
} from "@/lib/profile-draft";
import { PageHeader } from "./page-header";
import {
  BasicsFields,
  EducationFields,
  InterestFields,
  LinksFields,
  OpportunityFields,
} from "./profile-fields";
import { useSession } from "./session-provider";

const ALL_SECTIONS: ProfileSection[] = ["basics", "education", "links", "preferences"];

type Status = { tone: "success" | "error"; text: string } | null;

export function ProfileForm() {
  const { userId, email, profile, setProfile, signOut } = useSession();

  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  function update(patch: Partial<ProfileDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    const touched = Object.keys(patch) as Array<keyof ProfileDraft>;
    if (touched.some((key) => errors[key])) {
      setErrors((current) => {
        const next = { ...current };
        for (const key of touched) delete next[key];
        return next;
      });
    }
    if (status) setStatus(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const nextErrors = validateDraft(draft, ALL_SECTIONS);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = Object.keys(nextErrors)[0];
      document.getElementById(first)?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById(first)?.focus({ preventScroll: true });
      return;
    }

    setSaving(true);
    setStatus(null);

    const { profile: saved, error } = await saveProfile(
      userId,
      draftToProfile(draft, ALL_SECTIONS)
    );

    setSaving(false);

    if (error || !saved) {
      const message = error
        ? isSchemaError(error)
          ? `${error.message}. ${SCHEMA_HELP}`
          : error.message
        : "Something went wrong.";
      setStatus({ tone: "error", text: "Error saving profile: " + message });
      return;
    }

    setProfile(saved);
    setDraft(toDraft(saved));
    setStatus({ tone: "success", text: "Profile saved." });
  }

  const fieldProps = { draft, errors, onChange: update };

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/dashboard"
        className="mb-6 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-slate-500 outline-none transition-colors hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        Back to dashboard
      </Link>

      <PageHeader
        title="Profile"
        description="Everything here is reused across your applications, so you only enter it once. Required fields are marked; the rest can be filled in any time."
      />

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormSection
          id="basics"
          title="About you"
          description="How employers and programs will address you and get in touch."
        >
          <BasicsFields {...fieldProps} />
        </FormSection>

        <FormSection
          id="education"
          title="Education"
          description="Used for eligibility checks, such as class year and major requirements."
        >
          <EducationFields {...fieldProps} />
        </FormSection>

        <FormSection
          id="links"
          title="Links"
          description="Added to applications that ask for them."
        >
          <LinksFields {...fieldProps} />
        </FormSection>

        <FormSection
          id="preferences"
          title="Opportunity preferences"
          description="Shapes what Applyra looks for on your behalf."
        >
          <OpportunityFields {...fieldProps} />
          <InterestFields {...fieldProps} />
        </FormSection>

        <div className="sticky bottom-0 -mx-4 border-t border-slate-200 bg-canvas/90 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
            <div className="min-h-10 flex-1">
              {status && <Notice tone={status.tone}>{status.text}</Notice>}
            </div>
            <Button type="submit" loading={saving}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      </form>

      <Card className="mt-8 flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-navy-900">Account</h2>
          <p className="mt-1 truncate text-sm text-slate-500">
            Signed in as <span className="font-medium text-slate-700">{email}</span>
          </p>
          <p className="mt-1 text-[13px] text-slate-500">
            Need to change your password?{" "}
            <Link
              href="/forgot-password"
              className="font-medium text-brand-600 hover:text-brand-700"
            >
              Send a reset link
            </Link>
            .
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={signingOut}
          onClick={() => {
            setSigningOut(true);
            void signOut();
          }}
        >
          {!signingOut && <LogOut className="size-4" aria-hidden="true" />}
          Log out
        </Button>
      </Card>
    </div>
  );
}
