"use client";

import { ChoiceGroup } from "@/components/ui/choice-group";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import { AVAILABILITY, FIELDS_OF_INTEREST, OPPORTUNITY_TYPES, WORK_MODES } from "@/lib/options";
import type { DraftErrors, ProfileDraft } from "@/lib/profile-draft";

/**
 * Field groups shared by onboarding and the profile sections, so each
 * question is defined once and looks the same everywhere.
 */
export type FieldGroupProps = {
  draft: ProfileDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<ProfileDraft>) => void;
};

export function LinksFields({ draft, errors, onChange }: FieldGroupProps) {
  return (
    <>
      <Field
        id="linkedin_url"
        label="LinkedIn"
        type="text"
        inputMode="url"
        autoComplete="url"
        placeholder="linkedin.com/in/your-name"
        value={draft.linkedin_url}
        error={errors.linkedin_url}
        onChange={(e) => onChange({ linkedin_url: e.target.value })}
        className="sm:col-span-2"
      />
      <Field
        id="github_url"
        label="GitHub"
        optional
        type="text"
        inputMode="url"
        placeholder="github.com/your-handle"
        value={draft.github_url}
        error={errors.github_url}
        onChange={(e) => onChange({ github_url: e.target.value })}
      />
      <Field
        id="portfolio_url"
        label="Personal website or portfolio"
        optional
        type="text"
        inputMode="url"
        placeholder="yourname.com"
        value={draft.portfolio_url}
        error={errors.portfolio_url}
        onChange={(e) => onChange({ portfolio_url: e.target.value })}
      />
    </>
  );
}

export function LookingForField({ draft, errors, onChange }: FieldGroupProps) {
  return (
    <ChoiceGroup
      id="opportunity_types"
      label="What are you looking for?"
      hint="Choose everything that applies."
      cards
      options={OPPORTUNITY_TYPES}
      value={draft.opportunity_types}
      error={errors.opportunity_types}
      onChange={(opportunity_types) => onChange({ opportunity_types })}
      className="sm:col-span-2"
    />
  );
}

export function InterestsFields({ draft, onChange }: FieldGroupProps) {
  return (
    <>
      <ChoiceGroup
        id="fields_of_interest"
        label="Fields of interest"
        hint="Choose as many as you like."
        options={FIELDS_OF_INTEREST}
        value={draft.fields_of_interest}
        onChange={(fields_of_interest) => onChange({ fields_of_interest })}
        className="sm:col-span-2"
      />
      {draft.fields_of_interest.includes("other") && (
        <Field
          id="fields_of_interest_other"
          label="Other field"
          placeholder="e.g. Architecture, journalism, environmental science"
          value={draft.fields_of_interest_other}
          onChange={(e) => onChange({ fields_of_interest_other: e.target.value })}
          className="sm:col-span-2"
        />
      )}
    </>
  );
}

export function PreferenceFields({
  draft,
  onChange,
  showAvailability = true,
}: FieldGroupProps & { showAvailability?: boolean }) {
  return (
    <>
      <Field
        id="preferred_locations"
        label="Preferred locations"
        optional
        placeholder="e.g. Los Angeles, Bay Area, New York, or anywhere"
        value={draft.preferred_locations}
        onChange={(e) => onChange({ preferred_locations: e.target.value })}
        className="sm:col-span-2"
      />
      <ChoiceGroup
        id="work_modes"
        label="Remote, hybrid, or in-person"
        optional
        options={WORK_MODES}
        value={draft.work_modes}
        onChange={(work_modes) => onChange({ work_modes })}
        className={showAvailability ? undefined : "sm:col-span-2"}
      />
      {showAvailability && (
        <ChoiceGroup
          id="availability"
          label="When are you available?"
          optional
          options={AVAILABILITY}
          value={draft.availability}
          onChange={(availability) => onChange({ availability })}
        />
      )}
      <Textarea
        id="target_roles"
        label="Industries and roles of interest"
        optional
        rows={2}
        placeholder="e.g. Fintech, biotech, product management, software engineering"
        value={draft.target_roles}
        onChange={(e) => onChange({ target_roles: e.target.value })}
        className="sm:col-span-2"
      />
      {showAvailability && (
        <YesNo
          id="paid_only"
          label="Only show paid opportunities?"
          optional
          value={draft.paid_only}
          onChange={(paid_only) => onChange({ paid_only })}
          yesLabel="Paid only"
          noLabel="Paid or unpaid"
          className="sm:col-span-2"
        />
      )}
      <Textarea
        id="additional_preferences"
        label="Anything else we should know?"
        optional
        rows={2}
        placeholder="e.g. Must be reachable by public transit, prefer small teams"
        value={draft.additional_preferences}
        onChange={(e) => onChange({ additional_preferences: e.target.value })}
        className="sm:col-span-2"
      />
    </>
  );
}
