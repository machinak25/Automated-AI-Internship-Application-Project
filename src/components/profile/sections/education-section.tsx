"use client";

import { useSession } from "@/components/app/session-provider";
import { Field } from "@/components/ui/field";
import { MonthYear } from "@/components/ui/month-year";
import { Select } from "@/components/ui/select";
import { ACADEMIC_YEARS, DEGREE_LEVELS } from "@/lib/options";
import { saveProfile } from "@/lib/profile";
import {
  draftToProfile,
  toDraft,
  validateDraft,
  type ProfileDraft,
  type ProfileGroup,
} from "@/lib/profile-draft";
import { EntriesEditor } from "../entries-editor";
import { FormFooter, Subheading } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

const GROUPS: ProfileGroup[] = ["education_full"];

export function EducationSection({ onDirtyChange, onSaved, onCancel, submitLabel }: SectionFormProps) {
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
  const { draft, errors, update } = form;

  return (
    <div>
      <form onSubmit={form.submit} noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            id="school"
            label="University or college"
            autoComplete="organization"
            placeholder="e.g. University of California, Irvine"
            value={draft.school}
            error={errors.school}
            onChange={(e) => update({ school: e.target.value })}
            className="sm:col-span-2"
          />
          <Select
            id="degree_level"
            label="Degree type"
            optional
            options={DEGREE_LEVELS}
            value={draft.degree_level}
            onChange={(e) => update({ degree_level: e.target.value })}
          />
          <Select
            id="academic_year"
            label="Current academic standing"
            options={ACADEMIC_YEARS}
            value={draft.academic_year}
            error={errors.academic_year}
            onChange={(e) => update({ academic_year: e.target.value })}
          />
          <Field
            id="major"
            label="Major or field of study"
            placeholder="e.g. Computer Science"
            value={draft.major}
            error={errors.major}
            onChange={(e) => update({ major: e.target.value })}
          />
          <Field
            id="minor"
            label="Minor"
            optional
            placeholder="e.g. Statistics"
            value={draft.minor}
            onChange={(e) => update({ minor: e.target.value })}
          />
          <MonthYear
            id="graduation_year"
            label="Expected graduation"
            month={draft.graduation_month}
            year={draft.graduation_year}
            yearPlaceholder="e.g. 2028"
            error={errors.graduation_year}
            onChange={({ month, year }) => update({ graduation_month: month, graduation_year: year })}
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
            hint="Only included on applications that ask for it."
            value={draft.gpa}
            error={errors.gpa}
            onChange={(e) => update({ gpa: e.target.value })}
          />
        </div>

        <FormFooter
          status={form.status}
          saving={form.saving}
          dirty={form.dirty}
          submitLabel={submitLabel}
          onCancel={onCancel}
        />
      </form>

      <div className="mt-8 space-y-4 border-t border-slate-200 pt-6">
        <Subheading hint="Optional. Add any school you attended before your current one, such as a community college.">
          Previous colleges or universities
        </Subheading>
        <EntriesEditor types={["education"]} />
      </div>
    </div>
  );
}
