"use client";

import { useSession } from "@/components/app/session-provider";
import { Textarea } from "@/components/ui/textarea";
import { YesNo } from "@/components/ui/yes-no";
import { saveProfile } from "@/lib/profile";
import { saveQuestionnaire } from "@/lib/questionnaire";
import { FormFooter, Subheading } from "../form-parts";
import { useSectionForm, type SectionFormProps } from "../use-section-form";

type Draft = {
  professional_summary: string;
  career_interests: string;
  research_interests: string;
  has_research_experience: boolean | null;
  research_experience_summary: string;
  lab_techniques: string;
  additional_notes: string;
};

const clean = (value: string) => (value.trim() ? value.trim() : null);

export function AdditionalSection({
  onDirtyChange,
  onSaved,
  onCancel,
  submitLabel,
}: SectionFormProps) {
  const { userId, profile, questionnaire, setProfile, setQuestionnaire } = useSession();

  const form = useSectionForm<Draft>({
    initial: () => ({
      professional_summary: questionnaire?.professional_summary ?? "",
      career_interests: questionnaire?.career_interests ?? "",
      research_interests: profile?.research_interests ?? "",
      has_research_experience: questionnaire?.has_research_experience ?? null,
      research_experience_summary: questionnaire?.research_experience_summary ?? "",
      lab_techniques: questionnaire?.lab_techniques ?? "",
      additional_notes: questionnaire?.additional_notes ?? "",
    }),
    save: async (draft) => {
      const answers = await saveQuestionnaire(
        userId,
        {
          professional_summary: clean(draft.professional_summary),
          career_interests: clean(draft.career_interests),
          has_research_experience: draft.has_research_experience,
          research_experience_summary: clean(draft.research_experience_summary),
          lab_techniques: clean(draft.lab_techniques),
          additional_notes: clean(draft.additional_notes),
        },
        questionnaire
      );
      if (answers.error) return answers.error;
      if (answers.questionnaire) setQuestionnaire(answers.questionnaire);

      // Research interests live on the profile, where matching will read them.
      const saved = await saveProfile(userId, {
        research_interests: clean(draft.research_interests),
      });
      if (saved.profile) setProfile(saved.profile);
      return saved.error;
    },
    onDirtyChange,
    onSaved,
  });
  const { draft, update } = form;

  return (
    <form onSubmit={form.submit} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Textarea
          id="professional_summary"
          label="Professional summary"
          optional
          rows={4}
          placeholder="Two or three sentences about who you are and what you're working toward."
          hint="Reused for “Tell us about yourself” style questions. Write it the way you'd say it."
          value={draft.professional_summary}
          onChange={(e) => update({ professional_summary: e.target.value })}
          className="sm:col-span-2"
        />
        <Textarea
          id="career_interests"
          label="Career interests"
          optional
          rows={3}
          placeholder="e.g. Building tools for healthcare, working at an early-stage startup"
          value={draft.career_interests}
          onChange={(e) => update({ career_interests: e.target.value })}
          className="sm:col-span-2"
        />

        <Subheading>Research</Subheading>
        <Textarea
          id="research_interests"
          label="Research interests"
          optional
          rows={3}
          placeholder="e.g. Neuroscience, machine learning for healthcare, behavioral economics"
          hint="Used to match you with labs and faculty working in these areas."
          value={draft.research_interests}
          onChange={(e) => update({ research_interests: e.target.value })}
          className="sm:col-span-2"
        />
        <YesNo
          id="has_research_experience"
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
              rows={3}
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

        <Subheading>Anything else</Subheading>
        <Textarea
          id="additional_notes"
          label="Other reusable information"
          optional
          rows={3}
          placeholder="e.g. Transferring in fall, first-generation student, open to part-time during the year"
          value={draft.additional_notes}
          onChange={(e) => update({ additional_notes: e.target.value })}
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
