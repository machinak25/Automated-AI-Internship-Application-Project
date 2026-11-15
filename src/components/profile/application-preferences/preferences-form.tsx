"use client";

import { useSession } from "@/components/app/session-provider";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import {
  CURRENCIES,
  EMPLOYMENT_TYPES,
  PAY_PERIODS,
  termLabel,
  upcomingTerms,
} from "@/lib/application-options";
import {
  saveApplicationPreferences,
  type ApplicationPreferences,
} from "@/lib/application-preferences";
import { labelsFor, WORK_MODES } from "@/lib/options";
import { FormFooter, ReferenceRow, Subheading } from "../form-parts";
import { useSectionForm } from "../use-section-form";

type Draft = {
  target_terms: string[];
  latest_end_date: string;
  employment_types: string[];
  onsite_five_days: boolean | null;
  onsite_locations: string;
  pay_amount: string;
  pay_currency: string;
  pay_period: string;
  pay_negotiable: boolean | null;
  name_pronunciation: string;
  career_goals: string;
  motivations: string;
  challenges: string;
  declined: string[];
};

const clean = (value: string) => (value.trim() ? value.trim() : null);
const lines = (value: string) =>
  Array.from(new Set(value.split(/\n|;/).map((s) => s.trim()).filter(Boolean))).slice(0, 30);

function validate(draft: Draft, earliestStart: string | null) {
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (draft.latest_end_date && Number.isNaN(Date.parse(draft.latest_end_date))) {
    errors.latest_end_date = "Enter a valid date.";
  } else if (draft.latest_end_date && earliestStart && draft.latest_end_date < earliestStart) {
    errors.latest_end_date = "This is before your earliest start date.";
  }
  if (draft.pay_amount.trim()) {
    const amount = Number(draft.pay_amount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) errors.pay_amount = "Enter an amount between 0 and 1,000,000.";
    if (!draft.pay_currency) errors.pay_currency = "Choose a currency.";
    if (!draft.pay_period) errors.pay_period = "Choose how often.";
  }
  if (draft.name_pronunciation.length > 200) errors.name_pronunciation = "Keep this under 200 characters.";
  return errors;
}

export function PreferencesForm({
  preferences,
  onSaved,
}: {
  preferences: ApplicationPreferences;
  onSaved: () => void;
}) {
  const { userId, profile, questionnaire, entries } = useSession();
  const terms = upcomingTerms();
  // Keep any saved term that has dropped out of the upcoming list.
  for (const t of preferences.target_terms) {
    if (!terms.some((o) => o.value === t)) terms.push({ value: t, label: termLabel(t) });
  }

  const form = useSectionForm<Draft>({
    initial: () => ({
      target_terms: preferences.target_terms,
      latest_end_date: preferences.latest_end_date ?? "",
      employment_types: preferences.employment_types,
      onsite_five_days: preferences.onsite_five_days,
      onsite_locations: preferences.onsite_confirmed_locations.join("\n"),
      pay_amount: preferences.expected_pay_amount?.toString() ?? "",
      pay_currency: preferences.expected_pay_currency ?? "",
      pay_period: preferences.expected_pay_period ?? "",
      pay_negotiable: preferences.pay_negotiable,
      name_pronunciation: preferences.name_pronunciation ?? "",
      career_goals: preferences.career_goals ?? "",
      motivations: preferences.motivations ?? "",
      challenges: preferences.challenges ?? "",
      declined: preferences.declined_fields,
    }),
    validate: (draft) => validate(draft, questionnaire?.earliest_start_date ?? null),
    save: async (draft) => {
      const hasPay = Boolean(draft.pay_amount.trim());
      const { error } = await saveApplicationPreferences(userId, {
        target_terms: draft.target_terms,
        latest_end_date: draft.latest_end_date || null,
        employment_types: draft.employment_types,
        onsite_five_days: draft.onsite_five_days,
        onsite_confirmed_locations: draft.onsite_five_days ? lines(draft.onsite_locations) : [],
        expected_pay_amount: hasPay ? Number(draft.pay_amount) : null,
        expected_pay_currency: hasPay ? draft.pay_currency : null,
        expected_pay_period: hasPay ? draft.pay_period : null,
        pay_negotiable: hasPay ? draft.pay_negotiable : null,
        name_pronunciation: clean(draft.name_pronunciation),
        career_goals: clean(draft.career_goals),
        motivations: clean(draft.motivations),
        challenges: clean(draft.challenges),
        declined_fields: draft.declined,
      });
      if (!error) onSaved();
      return error;
    },
  });
  const { draft, errors, update } = form;

  const declined = (key: string) => draft.declined.includes(key);
  const undecline = (key: string) => draft.declined.filter((k) => k !== key);

  const current = entries.filter((e) => e.is_current && (e.entry_type === "work" || e.entry_type === "internship"));
  const count = (type: string) => entries.filter((e) => e.entry_type === type).length;

  return (
    <form onSubmit={form.submit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Subheading hint="All optional. Skip anything that doesn't apply; Applyra leaves unanswered questions for you to fill in.">
          Timing
        </Subheading>
        <ChoiceGroup
          id="target_terms"
          label="Which internship terms are you applying for?"
          optional
          options={terms}
          value={draft.target_terms}
          onChange={(target_terms) => update({ target_terms })}
          className="sm:col-span-2"
        />
        <ReferenceRow
          label="Earliest start date"
          value={questionnaire?.earliest_start_date ?? ""}
          source="Application questions"
        />
        <Field
          id="latest_end_date"
          label="Latest date you could finish an internship"
          optional
          type="date"
          value={draft.latest_end_date}
          error={errors.latest_end_date}
          onChange={(e) => update({ latest_end_date: e.target.value })}
        />

        <Subheading>Work style</Subheading>
        <ChoiceGroup
          id="employment_types"
          label="Would you accept full-time or part-time work?"
          optional
          options={EMPLOYMENT_TYPES}
          value={draft.employment_types}
          onChange={(employment_types) => update({ employment_types })}
          className="sm:col-span-2"
        />
        <ReferenceRow
          label="Hours per week"
          value={questionnaire?.hours_per_week ? String(questionnaire.hours_per_week) : ""}
          source="Application questions"
        />
        <ReferenceRow
          label="Acceptable arrangements (on site, hybrid, remote)"
          value={labelsFor(WORK_MODES, profile?.work_modes ?? []).join(", ")}
          source="Preferences"
        />
        <YesNo
          id="onsite_five_days"
          label="Are you comfortable working on site five days a week?"
          hint="Applyra only answers this automatically for the locations you list below. For anywhere else it asks you first."
          value={draft.onsite_five_days}
          declined={declined("onsite_five_days")}
          onChange={(onsite_five_days) => update({ onsite_five_days, declined: undecline("onsite_five_days") })}
          onDecline={() => update({ onsite_five_days: null, declined: [...undecline("onsite_five_days"), "onsite_five_days"] })}
          className="sm:col-span-2"
        />
        {draft.onsite_five_days && (
          <Textarea
            id="onsite_locations"
            label="Locations you've confirmed for five days on site"
            optional
            rows={3}
            hint="One per line, e.g. San Francisco, CA"
            value={draft.onsite_locations}
            onChange={(e) => update({ onsite_locations: e.target.value })}
            className="sm:col-span-2"
          />
        )}

        <Subheading hint="Used only when an application asks. Applyra never invents a number.">Expected pay</Subheading>
        <Field
          id="pay_amount"
          label="Amount"
          optional
          type="number"
          inputMode="decimal"
          min={0}
          placeholder="e.g. 25"
          value={draft.pay_amount}
          error={errors.pay_amount}
          onChange={(e) => update({ pay_amount: e.target.value })}
        />
        <Select
          id="pay_currency"
          label="Currency"
          optional
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          value={draft.pay_currency}
          error={errors.pay_currency}
          onChange={(e) => update({ pay_currency: e.target.value })}
        />
        <Select
          id="pay_period"
          label="How often"
          optional
          options={PAY_PERIODS}
          value={draft.pay_period}
          error={errors.pay_period}
          onChange={(e) => update({ pay_period: e.target.value })}
        />
        <YesNo
          id="pay_negotiable"
          label="Is this negotiable?"
          optional
          value={draft.pay_negotiable}
          onChange={(pay_negotiable) => update({ pay_negotiable })}
        />

        <Subheading>Your name</Subheading>
        <ReferenceRow label="Preferred name" value={profile?.preferred_name ?? ""} source="Personal information" />
        <Field
          id="name_pronunciation"
          label="How do you pronounce your name?"
          optional
          placeholder="e.g. JOR-dun ree-VAIR-uh"
          value={draft.name_pronunciation}
          error={errors.name_pronunciation}
          onChange={(e) => update({ name_pronunciation: e.target.value })}
        />
        <ReferenceRow
          label="Current employer and role"
          value={current.length === 1 ? [current[0].title, current[0].organization].filter(Boolean).join(" at ") : current.length > 1 ? `${current.length} current roles (Applyra will ask which one)` : ""}
          source="Experience (mark a role as current)"
        />

        <Subheading hint="Material for drafting essays and cover letters later. It is never pasted into an application without your review.">
          Your story
        </Subheading>
        <ReferenceRow
          label="Accomplishments, leadership and projects"
          value={[`${count("accomplishment")} accomplishments`, `${count("leadership")} leadership roles`, `${count("project")} projects`].join(" · ")}
          source="Experience"
        />
        <Textarea
          id="career_goals"
          label="Career goals"
          optional
          rows={3}
          value={draft.career_goals}
          onChange={(e) => update({ career_goals: e.target.value })}
          className="sm:col-span-2"
        />
        <Textarea
          id="motivations"
          label="What motivates you in your work?"
          optional
          rows={3}
          value={draft.motivations}
          onChange={(e) => update({ motivations: e.target.value })}
          className="sm:col-span-2"
        />
        <Textarea
          id="challenges"
          label="A challenge you faced and how you handled it"
          optional
          rows={3}
          value={draft.challenges}
          onChange={(e) => update({ challenges: e.target.value })}
          className="sm:col-span-2"
        />
      </div>
      <FormFooter status={form.status} saving={form.saving} dirty={form.dirty} />
    </form>
  );
}
