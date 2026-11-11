"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormSection } from "@/components/ui/form-section";
import { Notice } from "@/components/ui/notice";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import { isSchemaError, SCHEMA_HELP } from "@/lib/db-errors";
import {
  MAX_HOURS,
  MIN_HOURS,
  saveQuestionnaire,
  type Questionnaire,
} from "@/lib/questionnaire";
import { useSession } from "./session-provider";

type Draft = {
  authorized_to_work_us: boolean | null;
  requires_sponsorship: boolean | null;
  work_authorization_notes: string;
  earliest_start_date: string;
  willing_to_relocate: boolean | null;
  hours_per_week: string;
  prefers_paid: boolean | null;
  technical_skills: string;
  programming_languages: string;
  has_research_experience: boolean | null;
  research_experience_summary: string;
  lab_techniques: string;
  additional_notes: string;
};

type Errors = Partial<Record<keyof Draft, string>>;
type Status = { tone: "success" | "error"; text: string } | null;

function toDraft(q: Questionnaire | null): Draft {
  return {
    authorized_to_work_us: q?.authorized_to_work_us ?? null,
    requires_sponsorship: q?.requires_sponsorship ?? null,
    work_authorization_notes: q?.work_authorization_notes ?? "",
    earliest_start_date: q?.earliest_start_date ?? "",
    willing_to_relocate: q?.willing_to_relocate ?? null,
    hours_per_week: q?.hours_per_week?.toString() ?? "",
    prefers_paid: q?.prefers_paid ?? null,
    technical_skills: q?.technical_skills ?? "",
    programming_languages: q?.programming_languages ?? "",
    has_research_experience: q?.has_research_experience ?? null,
    research_experience_summary: q?.research_experience_summary ?? "",
    lab_techniques: q?.lab_techniques ?? "",
    additional_notes: q?.additional_notes ?? "",
  };
}

function clean(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function validate(draft: Draft): Errors {
  const errors: Errors = {};
  const required = "Choose an answer.";

  if (draft.authorized_to_work_us == null) errors.authorized_to_work_us = required;
  if (draft.requires_sponsorship == null) errors.requires_sponsorship = required;
  if (draft.willing_to_relocate == null) errors.willing_to_relocate = required;

  if (!draft.earliest_start_date) {
    errors.earliest_start_date = "Choose a date.";
  } else if (Number.isNaN(Date.parse(draft.earliest_start_date))) {
    errors.earliest_start_date = "Enter a valid date.";
  }

  const hours = Number(draft.hours_per_week);
  if (!draft.hours_per_week.trim()) {
    errors.hours_per_week = "Enter a number of hours.";
  } else if (!Number.isInteger(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
    errors.hours_per_week = `Enter a whole number between ${MIN_HOURS} and ${MAX_HOURS}.`;
  }

  return errors;
}

type Props = {
  /** Called after a successful save (e.g. to move to the next onboarding step). */
  onSaved?: () => void;
  /** Extra buttons rendered next to Save, e.g. a "Skip for now" link. */
  secondaryAction?: ReactNode;
  submitLabel?: string;
};

export function QuestionnaireForm({ onSaved, secondaryAction, submitLabel = "Save answers" }: Props) {
  const { userId, profile, questionnaire, setQuestionnaire } = useSession();

  const [draft, setDraft] = useState<Draft>(() => toDraft(questionnaire));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const types = profile?.opportunity_types ?? [];
  const showResearch = types.length === 0 || types.includes("research");
  const showSkills = types.length === 0 || types.some((type) => type !== "research");

  function update(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    const touched = Object.keys(patch) as Array<keyof Draft>;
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
    const nextErrors = validate(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = Object.keys(nextErrors)[0];
      document.getElementById(first)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    setSaving(true);
    setStatus(null);

    const { questionnaire: saved, error } = await saveQuestionnaire(
      userId,
      {
        authorized_to_work_us: draft.authorized_to_work_us,
        requires_sponsorship: draft.requires_sponsorship,
        work_authorization_notes: clean(draft.work_authorization_notes),
        earliest_start_date: draft.earliest_start_date || null,
        willing_to_relocate: draft.willing_to_relocate,
        hours_per_week: draft.hours_per_week.trim() ? Number(draft.hours_per_week) : null,
        prefers_paid: draft.prefers_paid,
        technical_skills: clean(draft.technical_skills),
        programming_languages: clean(draft.programming_languages),
        has_research_experience: draft.has_research_experience,
        research_experience_summary: clean(draft.research_experience_summary),
        lab_techniques: clean(draft.lab_techniques),
        additional_notes: clean(draft.additional_notes),
      },
      questionnaire
    );

    setSaving(false);

    if (error || !saved) {
      const message = error
        ? isSchemaError(error)
          ? `${error.message}. ${SCHEMA_HELP}`
          : error.message
        : "Something went wrong.";
      setStatus({ tone: "error", text: "Couldn't save your answers: " + message });
      return;
    }

    setQuestionnaire(saved);
    setStatus({ tone: "success", text: "Answers saved." });
    onSaved?.();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <FormSection
        title="Work eligibility"
        description="Nearly every application asks these. Answer them once here."
      >
        <YesNo
          id="authorized_to_work_us"
          label="Are you legally authorized to work in the United States?"
          value={draft.authorized_to_work_us}
          error={errors.authorized_to_work_us}
          onChange={(authorized_to_work_us) => update({ authorized_to_work_us })}
          className="sm:col-span-2"
        />
        <YesNo
          id="requires_sponsorship"
          label="Will you now or in the future require visa sponsorship?"
          value={draft.requires_sponsorship}
          error={errors.requires_sponsorship}
          onChange={(requires_sponsorship) => update({ requires_sponsorship })}
          className="sm:col-span-2"
        />
        <Textarea
          id="work_authorization_notes"
          label="Anything employers should know about your work authorization?"
          optional
          rows={2}
          placeholder="e.g. Eligible for CPT/OPT, or authorization in other countries"
          value={draft.work_authorization_notes}
          onChange={(e) => update({ work_authorization_notes: e.target.value })}
          className="sm:col-span-2"
        />
      </FormSection>

      <FormSection title="Availability" description="When and how much you can commit.">
        <Field
          id="earliest_start_date"
          label="Earliest start date"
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
          placeholder="e.g. 40 in summer, 10 during the semester"
          value={draft.hours_per_week}
          error={errors.hours_per_week}
          onChange={(e) => update({ hours_per_week: e.target.value })}
        />
        <YesNo
          id="willing_to_relocate"
          label="Are you willing to relocate for the right opportunity?"
          value={draft.willing_to_relocate}
          error={errors.willing_to_relocate}
          onChange={(willing_to_relocate) => update({ willing_to_relocate })}
        />
        <YesNo
          label="Do you need the opportunity to be paid?"
          optional
          value={draft.prefers_paid}
          onChange={(prefers_paid) => update({ prefers_paid })}
          yesLabel="Yes, paid"
          noLabel="Either is fine"
        />
      </FormSection>

      {showSkills && (
        <FormSection
          title="Skills"
          description="Only list what you can genuinely speak to. These are reused in applications."
        >
          <Textarea
            id="technical_skills"
            label="Technical and professional skills"
            optional
            placeholder="e.g. Data analysis, Excel, Figma, financial modeling, lab safety"
            value={draft.technical_skills}
            onChange={(e) => update({ technical_skills: e.target.value })}
            className="sm:col-span-2"
          />
          <Textarea
            id="programming_languages"
            label="Programming languages and tools"
            optional
            rows={2}
            placeholder="e.g. Python, Java, SQL, React, Git"
            value={draft.programming_languages}
            onChange={(e) => update({ programming_languages: e.target.value })}
            className="sm:col-span-2"
          />
        </FormSection>
      )}

      {showResearch && (
        <FormSection
          title="Research background"
          description="Helps match you with labs and lets outreach emails describe your experience accurately."
        >
          <YesNo
            label="Do you have previous research experience?"
            optional
            value={draft.has_research_experience}
            onChange={(has_research_experience) => update({ has_research_experience })}
            className="sm:col-span-2"
          />
          {draft.has_research_experience && (
            <>
              <Textarea
                id="research_experience_summary"
                label="Briefly describe your research experience"
                optional
                placeholder="e.g. Two quarters in a cognitive science lab running EEG sessions and cleaning data in Python"
                value={draft.research_experience_summary}
                onChange={(e) => update({ research_experience_summary: e.target.value })}
                className="sm:col-span-2"
              />
              <Textarea
                id="lab_techniques"
                label="Lab techniques or methods you've used"
                optional
                rows={2}
                placeholder="e.g. PCR, cell culture, survey design, statistical analysis in R"
                value={draft.lab_techniques}
                onChange={(e) => update({ lab_techniques: e.target.value })}
                className="sm:col-span-2"
              />
            </>
          )}
        </FormSection>
      )}

      <FormSection title="Anything else" description="Optional context for your applications.">
        <Textarea
          id="additional_notes"
          label="Additional notes"
          optional
          placeholder="e.g. Transferring in fall, first-generation student, open to part-time during the year"
          value={draft.additional_notes}
          onChange={(e) => update({ additional_notes: e.target.value })}
          className="sm:col-span-2"
        />
      </FormSection>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-h-10 flex-1">
          {status && <Notice tone={status.tone}>{status.text}</Notice>}
        </div>
        <div className="flex items-center gap-2">
          {secondaryAction}
          <Button type="submit" loading={saving}>
            {saving ? "Saving…" : submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}
