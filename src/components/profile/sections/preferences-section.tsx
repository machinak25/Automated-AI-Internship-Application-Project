"use client";

import {
  InterestsFields,
  LookingForField,
  PreferenceFields,
} from "@/components/app/profile-fields";
import { useSession } from "@/components/app/session-provider";
import { saveProfile } from "@/lib/profile";
import {
  draftToProfile,
  toDraft,
  validateDraft,
  type ProfileDraft,
  type ProfileGroup,
} from "@/lib/profile-draft";
import { FormFooter, Subheading } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

const GROUPS: ProfileGroup[] = ["looking", "interests", "preferences"];

export function PreferencesSection({
  onDirtyChange,
  onSaved,
  onCancel,
  submitLabel,
}: SectionFormProps) {
  const { userId, profile, setProfile } = useSession();

  const form = useSectionForm<ProfileDraft>({
    initial: () => toDraft(profile),
    validate: (draft) => validateDraft(draft, GROUPS),
    save: async (draft) => {
      const { profile: saved, error } = await saveProfile(userId, draftToProfile(draft, GROUPS));
      if (saved) setProfile(saved);
      return error;
    },
    onDirtyChange,
    onSaved,
  });
  const fieldProps = { draft: form.draft, errors: form.errors, onChange: form.update };

  return (
    <form onSubmit={form.submit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <LookingForField {...fieldProps} />
        <Subheading>Fields</Subheading>
        <InterestsFields {...fieldProps} />
        <Subheading>Where and how</Subheading>
        <PreferenceFields {...fieldProps} />
      </div>

      <FormFooter
        status={form.status}
        saving={form.saving}
        dirty={form.dirty}
        submitLabel={submitLabel}
        onCancel={onCancel}
      />
    </form>
  );
}
