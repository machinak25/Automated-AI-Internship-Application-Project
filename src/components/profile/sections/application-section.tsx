"use client";

import { useSession } from "@/components/app/session-provider";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import { MONTHS, OPPORTUNITY_TYPES, labelsFor } from "@/lib/options";
import {
  MAX_HOURS,
  MIN_HOURS,
  saveQuestionnaire,
  type QuestionKey,
} from "@/lib/questionnaire";
import { EmployerAnswersEditor } from "../employer-answers-editor";
import { FormFooter, ReferenceRow, Subheading } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

type Draft = {
  authorized_to_work_us: boolean | null;
  requires_sponsorship: boolean | null;
  willing_to_relocate: boolean | null;
  /** Questions answered "Prefer not to answer". */
  declined: string[];
  work_authorization_notes: string;
  earliest_start_date: string;
  hours_per_week: string;
  available_full_term: boolean | null;
  currently_enrolled: boolean | null;
  prefers_paid: boolean | null;
};

type TriKey = "authorized_to_work_us" | "requires_sponsorship" | "willing_to_relocate";

const clean = (value: string) => (value.trim() ? value.trim() : null);

function validate(draft: Draft) {
  const errors: Partial<Record<keyof Draft, string>> = {};

  if (draft.earliest_start_date && Number.isNaN(Date.parse(draft.earliest_start_date))) {
    errors.earliest_start_date = "Enter a valid date.";
  }

  if (draft.hours_per_week.trim()) {
    const hours = Number(draft.hours_per_week);
    if (!Number.isInteger(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
      errors.hours_per_week = `Enter a whole number between ${MIN_HOURS} and ${MAX_HOURS}.`;
    }
  }

  return errors;
}

export function ApplicationSection({
  onDirtyChange,
  onSaved,
  onCancel,
  submitLabel,
}: SectionFormProps) {
  const { userId, profile, questionnaire, setQuestionnaire } = useSession();

  const form = useSectionForm<Draft>({
    initial: () => ({
      authorized_to_work_us: questionnaire?.authorized_to_work_us ?? null,
      requires_sponsorship: questionnaire?.requires_sponsorship ?? null,
      willing_to_relocate: questionnaire?.willing_to_relocate ?? null,
      declined: questionnaire?.declined_questions ?? [],
      work_authorization_notes: questionnaire?.work_authorization_notes ?? "",
      earliest_start_date: questionnaire?.earliest_start_date ?? "",
      hours_per_week: questionnaire?.hours_per_week?.toString() ?? "",
      available_full_term: questionnaire?.available_full_term ?? null,
      currently_enrolled: questionnaire?.currently_enrolled ?? null,
      prefers_paid: questionnaire?.prefers_paid ?? null,
    }),
    validate,
    save: async (draft) => {
      const { questionnaire: saved, error } = await saveQuestionnaire(
        userId,
        {
          authorized_to_work_us: draft.authorized_to_work_us,
          requires_sponsorship: draft.requires_sponsorship,
          willing_to_relocate: draft.willing_to_relocate,
          declined_questions: draft.declined,
          work_authorization_notes: clean(draft.work_authorization_notes),
          earliest_start_date: draft.earliest_start_date || null,
          hours_per_week: draft.hours_per_week.trim() ? Number(draft.hours_per_week) : null,
          available_full_term: draft.available_full_term,
          currently_enrolled: draft.currently_enrolled,
          prefers_paid: draft.prefers_paid,
        },
        questionnaire
      );
      if (saved) setQuestionnaire(saved);
      return error;
    },
    onDirtyChange,
    onSaved,
  });
  const { draft, errors, update } = form;

  /** Props for a Yes / No / Prefer not to answer question. */
  function tri(key: TriKey) {
    const questionKey: QuestionKey = key;
    return {
      id: key,
      value: draft[key],
      declined: draft.declined.includes(questionKey),
      onChange: (value: boolean) =>
        update({
          [key]: value,
          declined: draft.declined.filter((k) => k !== questionKey),
        } as Partial<Draft>),
      onDecline: () =>
        update({
          [key]: null,
          declined: [...draft.declined.filter((k) => k !== questionKey), questionKey],
        } as Partial<Draft>),
    };
  }

  const graduation = profile?.graduation_year
    ? [
        profile.graduation_month ? MONTHS[profile.graduation_month - 1]?.label : "",
        profile.graduation_year,
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  return (
    <div>
      <form onSubmit={form.submit} noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <Subheading hint="These are legally significant, so Applyra only ever uses the exact answer you give here. Choosing “Prefer not to answer” means we will never fill the question in for you.">
            Work eligibility
          </Subheading>
          <YesNo
            {...tri("authorized_to_work_us")}
            label="Are you legally authorized to work in the United States?"
            className="sm:col-span-2"
          />
          <YesNo
            {...tri("requires_sponsorship")}
            label="Will you now or in the future require employment visa sponsorship?"
            className="sm:col-span-2"
          />
          <Textarea
            id="work_authorization_notes"
            label="Anything employers should know about your work authorization?"
            optional
            rows={2}
            placeholder="e.g. Eligible for CPT/OPT, or authorized in other countries"
            value={draft.work_authorization_notes}
            onChange={(e) => update({ work_authorization_notes: e.target.value })}
            className="sm:col-span-2"
          />

          <Subheading>Availability</Subheading>
          <Field
            id="earliest_start_date"
            label="When are you available to start?"
            type="date"
            value={draft.earliest_start_date}
            error={errors.earliest_start_date}
            onChange={(e) => update({ earliest_start_date: e.target.value })}
          />
          <Field
            id="hours_per_week"
            label="Hours per week you can commit"
            type="number"
            inputMode="numeric"
            min={MIN_HOURS}
            max={MAX_HOURS}
            placeholder="e.g. 40"
            value={draft.hours_per_week}
            error={errors.hours_per_week}
            onChange={(e) => update({ hours_per_week: e.target.value })}
          />
          <YesNo
            {...tri("willing_to_relocate")}
            label="Are you willing to relocate?"
            className="sm:col-span-2"
          />
          <YesNo
            id="available_full_term"
            label="Can you commit to a full internship term (typically 10–12 weeks)?"
            optional
            value={draft.available_full_term}
            onChange={(available_full_term) => update({ available_full_term })}
            className="sm:col-span-2"
          />
          <YesNo
            id="currently_enrolled"
            label="Are you currently enrolled in a college or university?"
            optional
            value={draft.currently_enrolled}
            onChange={(currently_enrolled) => update({ currently_enrolled })}
          />
          <YesNo
            id="prefers_paid"
            label="Do you need the opportunity to be paid?"
            optional
            value={draft.prefers_paid}
            onChange={(prefers_paid) => update({ prefers_paid })}
            yesLabel="Yes, paid"
            noLabel="Either"
          />

          <Subheading hint="Applications ask these too. They're already saved elsewhere, so you don't need to enter them again.">
            Already answered
          </Subheading>
          <ReferenceRow
            label="What type of employment are you seeking?"
            value={labelsFor(OPPORTUNITY_TYPES, profile?.opportunity_types ?? []).join(", ")}
            source="Preferences"
          />
          <ReferenceRow
            label="What locations are you willing to work in?"
            value={profile?.preferred_locations ?? ""}
            source="Preferences"
          />
          <ReferenceRow
            label="What is your anticipated graduation date?"
            value={graduation}
            source="Education"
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
        <Subheading hint="Some questions have a different answer for every employer, such as “Have you previously worked for us?” and “How did you hear about us?”. Save them per employer here so one company's answer is never reused for another.">
          Employer-specific answers
        </Subheading>
        <EmployerAnswersEditor />
      </div>
    </div>
  );
}
