"use client";

import { useSession } from "@/components/app/session-provider";
import { Textarea } from "@/components/ui/textarea";
import { saveQuestionnaire } from "@/lib/questionnaire";
import { FormFooter } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

type Draft = {
  technical_skills: string;
  programming_languages: string;
  software_tools: string;
  certifications: string;
  languages_spoken: string;
};

const clean = (value: string) => (value.trim() ? value.trim() : null);

export function SkillsSection({ onDirtyChange, onSaved, onCancel, submitLabel }: SectionFormProps) {
  const { userId, questionnaire, setQuestionnaire } = useSession();

  const form = useSectionForm<Draft>({
    initial: () => ({
      technical_skills: questionnaire?.technical_skills ?? "",
      programming_languages: questionnaire?.programming_languages ?? "",
      software_tools: questionnaire?.software_tools ?? "",
      certifications: questionnaire?.certifications ?? "",
      languages_spoken: questionnaire?.languages_spoken ?? "",
    }),
    save: async (draft) => {
      const { questionnaire: saved, error } = await saveQuestionnaire(
        userId,
        {
          technical_skills: clean(draft.technical_skills),
          programming_languages: clean(draft.programming_languages),
          software_tools: clean(draft.software_tools),
          certifications: clean(draft.certifications),
          languages_spoken: clean(draft.languages_spoken),
        },
        questionnaire
      );
      if (saved) setQuestionnaire(saved);
      return error;
    },
    onDirtyChange,
    onSaved,
  });
  const { draft, update } = form;

  return (
    <form onSubmit={form.submit} noValidate>
      <p className="mb-5 text-[13px] leading-5 text-slate-500">
        Separate items with commas. Only list what you can genuinely speak to in an interview;
        these are reused word for word.
      </p>
      <div className="grid gap-5">
        <Textarea
          id="technical_skills"
          label="Technical and professional skills"
          optional
          rows={2}
          placeholder="e.g. Data analysis, financial modeling, public speaking, lab safety"
          value={draft.technical_skills}
          onChange={(e) => update({ technical_skills: e.target.value })}
        />
        <Textarea
          id="programming_languages"
          label="Programming languages"
          optional
          rows={2}
          placeholder="e.g. Python, Java, SQL, JavaScript"
          value={draft.programming_languages}
          onChange={(e) => update({ programming_languages: e.target.value })}
        />
        <Textarea
          id="software_tools"
          label="Software and tools"
          optional
          rows={2}
          placeholder="e.g. Excel, Figma, Git, Tableau, MATLAB"
          value={draft.software_tools}
          onChange={(e) => update({ software_tools: e.target.value })}
        />
        <Textarea
          id="certifications"
          label="Certifications"
          optional
          rows={2}
          placeholder="e.g. AWS Cloud Practitioner, CPR/First Aid"
          value={draft.certifications}
          onChange={(e) => update({ certifications: e.target.value })}
        />
        <Textarea
          id="languages_spoken"
          label="Languages spoken"
          optional
          rows={2}
          placeholder="e.g. English (native), Spanish (conversational)"
          value={draft.languages_spoken}
          onChange={(e) => update({ languages_spoken: e.target.value })}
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
