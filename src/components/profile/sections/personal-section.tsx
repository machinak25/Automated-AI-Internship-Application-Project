"use client";

import { RESUME_PREFILL_ENABLED } from "@/lib/resume-prefill";

import { LinksFields } from "@/components/app/profile-fields";
import { useSession } from "@/components/app/session-provider";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { PHONE_TYPES } from "@/lib/options";
import { saveProfile } from "@/lib/profile";
import {
  MAX_AGE,
  MIN_AGE,
  draftToProfile,
  toDraft,
  validateDraft,
  type ProfileDraft,
  type ProfileGroup,
} from "@/lib/profile-draft";
import { FormFooter, Subheading } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

const GROUPS: ProfileGroup[] = ["legal_name", "age", "contact", "links"];

export function PersonalSection({ onDirtyChange, onSaved, onCancel, submitLabel }: SectionFormProps) {
  const { userId, email, profile, setProfile } = useSession();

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
  const { draft, errors, update } = form;

  return (
    <form onSubmit={form.submit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Subheading hint="As it appears on official documents. Applications ask for this exactly.">
          Legal name
        </Subheading>
        <Field
          id="first_name"
          label="First name"
          autoComplete="given-name"
          value={draft.first_name}
          error={errors.first_name}
          onChange={(e) => update({ first_name: e.target.value })}
        />
        <Field
          id="last_name"
          label="Last name"
          autoComplete="family-name"
          value={draft.last_name}
          error={errors.last_name}
          onChange={(e) => update({ last_name: e.target.value })}
        />
        <Field
          id="preferred_name"
          label="Preferred name"
          optional
          placeholder="What should people call you?"
          value={draft.preferred_name}
          onChange={(e) => update({ preferred_name: e.target.value })}
        />
        <Field
          id="age"
          label="Age"
          optional
          type="number"
          inputMode="numeric"
          min={MIN_AGE}
          max={MAX_AGE}
          hint="Some programs have age requirements. We never ask for a birthdate."
          value={draft.age}
          error={errors.age}
          onChange={(e) => update({ age: e.target.value })}
        />

        <Subheading>Contact</Subheading>
        {RESUME_PREFILL_ENABLED && <Field id="contact_email" label="Resume contact email" type="email" optional
          value={draft.contact_email} onChange={e => update({ contact_email: e.target.value })}
          error={errors.contact_email} hint="Optional application contact. This never changes your login email." className="sm:col-span-2" />}
        <Field
          id="email"
          label="Email"
          type="email"
          value={email}
          disabled
          readOnly
          hint={RESUME_PREFILL_ENABLED ? "Your sign-in email. Your resume contact email is separate." : "Your login email. It's used on applications too."}
          className="sm:col-span-2"
        />
        <Select
          id="phone_type"
          label="Phone type"
          optional
          options={PHONE_TYPES}
          value={draft.phone_type}
          onChange={(e) => update({ phone_type: e.target.value })}
        />
        <div className="grid grid-cols-[5.5rem_1fr] gap-2">
          <Field
            id="phone_country_code"
            label="Code"
            inputMode="tel"
            autoComplete="tel-country-code"
            placeholder="+1"
            value={draft.phone_country_code}
            onChange={(e) => update({ phone_country_code: e.target.value })}
          />
          <Field
            id="phone"
            label="Phone number"
            type="tel"
            autoComplete="tel-national"
            placeholder="(555) 123-4567"
            value={draft.phone}
            error={errors.phone}
            onChange={(e) => update({ phone: e.target.value })}
          />
        </div>

        <Subheading>Address</Subheading>
        <Field
          id="address_line1"
          label="Address line 1"
          optional
          autoComplete="address-line1"
          placeholder="Street address"
          value={draft.address_line1}
          onChange={(e) => update({ address_line1: e.target.value })}
          className="sm:col-span-2"
        />
        <Field
          id="city"
          label="City"
          autoComplete="address-level2"
          placeholder="Irvine"
          value={draft.city}
          onChange={(e) => update({ city: e.target.value })}
        />
        <Field
          id="state"
          label="State / region"
          optional
          autoComplete="address-level1"
          placeholder="California"
          value={draft.state}
          onChange={(e) => update({ state: e.target.value })}
        />
        <Field
          id="postal_code"
          label="Postal code"
          optional
          autoComplete="postal-code"
          placeholder="92617"
          value={draft.postal_code}
          onChange={(e) => update({ postal_code: e.target.value })}
        />
        <Field
          id="country"
          label="Country"
          optional
          autoComplete="country-name"
          placeholder="United States"
          value={draft.country}
          onChange={(e) => update({ country: e.target.value })}
        />

        <Subheading>Professional links</Subheading>
        <LinksFields draft={draft} errors={errors} onChange={update} />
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
