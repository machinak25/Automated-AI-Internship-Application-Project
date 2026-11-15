"use client";

import { ShieldCheck } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { Select } from "@/components/ui/select";
import { saveDisclosures, type Disclosures } from "@/lib/disclosures";
import { ETHNICITY_OPTIONS, GENDER_OPTIONS, VETERAN_OPTIONS } from "@/lib/options";
import { FormFooter } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

type Draft = { gender: string; ethnicity: string; veteran_status: string };

export function DisclosuresSection({
  onDirtyChange,
  onSaved,
  onCancel,
  submitLabel,
}: SectionFormProps) {
  const { userId, disclosures, setDisclosures } = useSession();

  const form = useSectionForm<Draft>({
    initial: () => ({
      gender: disclosures?.gender ?? "",
      ethnicity: disclosures?.ethnicity ?? "",
      veteran_status: disclosures?.veteran_status ?? "",
    }),
    save: async (draft) => {
      const values: Disclosures = {
        gender: draft.gender || null,
        ethnicity: draft.ethnicity || null,
        veteran_status: draft.veteran_status || null,
      };
      const { error } = await saveDisclosures(userId, values);
      if (!error) setDisclosures(values);
      return error;
    },
    onDirtyChange,
    onSaved,
  });
  const { draft, update } = form;

  return (
    <form onSubmit={form.submit} noValidate>
      <div className="mb-5 flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <ShieldCheck className="mt-0.5 size-4.5 shrink-0 text-brand-600" aria-hidden="true" />
        <div className="text-[13px] leading-5 text-slate-600">
          <p className="font-medium text-navy-900">Entirely optional</p>
          <p className="mt-1">
            Many U.S. applications ask these for government reporting, and require you to pick an
            option even if that option is “I don&apos;t wish to answer”. Saving your choice here
            means you won&apos;t be asked each time. Applyra never guesses these, never uses them
            to rank or filter opportunities, and stores them separately from the rest of your
            profile. Leaving a question blank means it will always be left for you to answer
            yourself.
          </p>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Select
          id="gender"
          label="Gender"
          optional
          placeholder="Leave unanswered"
          options={GENDER_OPTIONS}
          value={draft.gender}
          onChange={(e) => update({ gender: e.target.value })}
        />
        <Select
          id="ethnicity"
          label="Race / ethnicity"
          optional
          placeholder="Leave unanswered"
          options={ETHNICITY_OPTIONS}
          value={draft.ethnicity}
          onChange={(e) => update({ ethnicity: e.target.value })}
        />
        <Select
          id="veteran_status"
          label="Protected veteran status"
          optional
          placeholder="Leave unanswered"
          options={VETERAN_OPTIONS}
          value={draft.veteran_status}
          onChange={(e) => update({ veteran_status: e.target.value })}
          className="sm:col-span-2"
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
  );
}
