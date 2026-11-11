"use client";

import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { YesNo } from "@/components/ui/yes-no";
import { AVAILABILITY, DEGREE_LEVELS, OPPORTUNITY_TYPES, WORK_MODES } from "@/lib/options";
import {
  MAX_GRAD_YEAR,
  MIN_GRAD_YEAR,
  type DraftErrors,
  type ProfileDraft,
} from "@/lib/profile-draft";

export type FieldGroupProps = {
  draft: ProfileDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<ProfileDraft>) => void;
  /** Show only the essentials (used during onboarding). */
  compact?: boolean;
};

export function BasicsFields({ draft, errors, onChange, compact }: FieldGroupProps) {
  return (
    <>
      <Field
        id="full_name"
        label="Full name"
        autoComplete="name"
        placeholder="Jordan Lee"
        value={draft.full_name}
        error={errors.full_name}
        onChange={(e) => onChange({ full_name: e.target.value })}
      />
      <Field
        id="preferred_name"
        label="Preferred name"
        optional
        autoComplete="given-name"
        placeholder="What should we call you?"
        value={draft.preferred_name}
        onChange={(e) => onChange({ preferred_name: e.target.value })}
      />
      {!compact && (
        <>
          <Field
            id="phone"
            label="Phone"
            optional
            type="tel"
            autoComplete="tel"
            placeholder="(555) 123-4567"
            value={draft.phone}
            onChange={(e) => onChange({ phone: e.target.value })}
          />
          <Field
            id="city"
            label="City"
            optional
            autoComplete="address-level2"
            placeholder="Irvine"
            value={draft.city}
            onChange={(e) => onChange({ city: e.target.value })}
          />
          <Field
            id="state"
            label="State / region"
            optional
            autoComplete="address-level1"
            placeholder="California"
            value={draft.state}
            onChange={(e) => onChange({ state: e.target.value })}
          />
          <Field
            id="country"
            label="Country"
            optional
            autoComplete="country-name"
            placeholder="United States"
            value={draft.country}
            onChange={(e) => onChange({ country: e.target.value })}
          />
        </>
      )}
    </>
  );
}

export function EducationFields({ draft, errors, onChange, compact }: FieldGroupProps) {
  return (
    <>
      <Field
        id="school"
        label="University"
        autoComplete="organization"
        placeholder="e.g. University of California, Irvine"
        value={draft.school}
        error={errors.school}
        onChange={(e) => onChange({ school: e.target.value })}
        className="sm:col-span-2"
      />
      <Select
        id="degree_level"
        label="Degree level"
        optional
        options={DEGREE_LEVELS}
        value={draft.degree_level}
        onChange={(e) => onChange({ degree_level: e.target.value })}
      />
      <Field
        id="graduation_year"
        label="Expected graduation year"
        type="number"
        inputMode="numeric"
        placeholder="e.g. 2028"
        min={MIN_GRAD_YEAR}
        max={MAX_GRAD_YEAR}
        value={draft.graduation_year}
        error={errors.graduation_year}
        onChange={(e) => onChange({ graduation_year: e.target.value })}
      />
      <Field
        id="major"
        label="Major"
        placeholder="e.g. Computer Science"
        value={draft.major}
        error={errors.major}
        onChange={(e) => onChange({ major: e.target.value })}
      />
      {!compact && (
        <>
          <Field
            id="minor"
            label="Minor"
            optional
            placeholder="e.g. Statistics"
            value={draft.minor}
            onChange={(e) => onChange({ minor: e.target.value })}
          />
          <Field
            id="gpa"
            label="GPA"
            optional
            type="number"
            inputMode="decimal"
            step="0.01"
            min={0}
            max={10}
            placeholder="e.g. 3.70"
            hint="Only shared with applications when you choose to include it."
            value={draft.gpa}
            error={errors.gpa}
            onChange={(e) => onChange({ gpa: e.target.value })}
          />
        </>
      )}
    </>
  );
}

export function LinksFields({ draft, errors, onChange }: FieldGroupProps) {
  return (
    <>
      <Field
        id="linkedin_url"
        label="LinkedIn"
        optional
        type="text"
        inputMode="url"
        autoComplete="url"
        placeholder="linkedin.com/in/your-name"
        value={draft.linkedin_url}
        error={errors.linkedin_url}
        onChange={(e) => onChange({ linkedin_url: e.target.value })}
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
        label="Portfolio or personal site"
        optional
        type="text"
        inputMode="url"
        placeholder="yourname.com"
        value={draft.portfolio_url}
        error={errors.portfolio_url}
        onChange={(e) => onChange({ portfolio_url: e.target.value })}
        className="sm:col-span-2"
      />
    </>
  );
}

/** Opportunity types, work style and availability. */
export function OpportunityFields({ draft, errors, onChange }: FieldGroupProps) {
  return (
    <>
      <ChoiceGroup
        label="What are you looking for?"
        cards
        options={OPPORTUNITY_TYPES}
        value={draft.opportunity_types}
        error={errors.opportunity_types}
        onChange={(opportunity_types) => onChange({ opportunity_types })}
        className="sm:col-span-2"
      />
      <ChoiceGroup
        label="Work style"
        optional
        options={WORK_MODES}
        value={draft.work_modes}
        onChange={(work_modes) => onChange({ work_modes })}
      />
      <ChoiceGroup
        label="When are you available?"
        optional
        options={AVAILABILITY}
        value={draft.availability}
        onChange={(availability) => onChange({ availability })}
      />
      <YesNo
        label="Only show paid opportunities?"
        optional
        value={draft.paid_only}
        onChange={(paid_only) => onChange({ paid_only })}
        yesLabel="Paid only"
        noLabel="Paid or unpaid"
        className="sm:col-span-2"
      />
    </>
  );
}

/** Free-text interests, shown after opportunity types are known. */
export function InterestFields({ draft, onChange }: FieldGroupProps) {
  const wantsResearch = draft.opportunity_types.includes("research");
  const wantsWork =
    draft.opportunity_types.length === 0 ||
    draft.opportunity_types.some((type) => type !== "research");

  return (
    <>
      {wantsWork && (
        <Textarea
          id="target_roles"
          label="Target roles or industries"
          optional
          placeholder="e.g. Software engineering, product management, consulting"
          hint="A few words is enough. This helps rank opportunities for you."
          value={draft.target_roles}
          onChange={(e) => onChange({ target_roles: e.target.value })}
          className="sm:col-span-2"
        />
      )}
      {wantsResearch && (
        <Textarea
          id="research_interests"
          label="Research interests"
          optional
          placeholder="e.g. Neuroscience, machine learning for healthcare, behavioral economics"
          hint="Used to match you with labs and faculty working in these areas."
          value={draft.research_interests}
          onChange={(e) => onChange({ research_interests: e.target.value })}
          className="sm:col-span-2"
        />
      )}
      <Field
        id="preferred_locations"
        label="Preferred locations"
        optional
        placeholder="e.g. Los Angeles, Bay Area, New York, or anywhere"
        value={draft.preferred_locations}
        onChange={(e) => onChange({ preferred_locations: e.target.value })}
        className="sm:col-span-2"
      />
    </>
  );
}
