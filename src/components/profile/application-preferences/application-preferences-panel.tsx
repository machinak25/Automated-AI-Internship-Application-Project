"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/app/session-provider";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { LibraryEntry } from "@/lib/answer-matching";
import {
  EMPTY_PREFERENCES,
  fetchAnswerLibrary,
  fetchApplicationPreferences,
  fetchExportControl,
  fetchWorkAuthorizations,
  type ApplicationPreferences,
  type ExportControlEligibility,
  type WorkAuthorization,
} from "@/lib/application-preferences";
import { describeDbError, isSchemaError } from "@/lib/db-errors";
import { AnswerLibraryEditor } from "./answer-library-editor";
import { ExportControlEditor } from "./export-control-editor";
import { PreferencesForm } from "./preferences-form";
import { WorkAuthorizationEditor } from "./work-authorization-editor";

type Loaded = {
  preferences: ApplicationPreferences;
  workAuthorizations: WorkAuthorization[];
  exportControl: ExportControlEligibility | null;
  answers: LibraryEntry[];
};

async function fetchAll(userId: string): Promise<{ data: Loaded | null; problem: { schema: boolean; text: string } | null }> {
  const [p, w, x, l] = await Promise.all([
    fetchApplicationPreferences(userId),
    fetchWorkAuthorizations(userId),
    fetchExportControl(userId),
    fetchAnswerLibrary(userId),
  ]);
  const error = p.error ?? w.error ?? x.error ?? l.error;
  if (error) return { data: null, problem: { schema: isSchemaError(error), text: describeDbError(error) } };
  return {
    data: { preferences: p.preferences, workAuthorizations: w.workAuthorizations, exportControl: x.exportControl, answers: l.answers },
    problem: null,
  };
}

function Section({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-20 p-5 sm:p-7">
      <h2 className="text-lg font-semibold text-navy-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-600">{hint}</p>
      <div className="mt-5">{children}</div>
    </Card>
  );
}

/**
 * Application Preferences: advanced, optional answers that help Aplyvio fill
 * employer applications. Kept out of onboarding so sign-up stays short.
 */
export function ApplicationPreferencesPanel() {
  const { userId } = useSession();
  const [data, setData] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<{ schema: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);

  const apply = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    setProblem(result.problem);
    if (result.data) setData(result.data);
  }, []);

  useEffect(() => {
    let active = true;
    fetchAll(userId).then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [userId, apply]);

  const reload = async () => {
    apply(await fetchAll(userId));
    setVersion((v) => v + 1);
  };

  return (
    <div className="mx-auto mt-7 max-w-4xl space-y-5" id="application-preferences">
      <div>
        <h2 className="text-xl font-semibold text-navy-900">Application preferences</h2>
        <p className="mt-1 text-sm text-slate-600">
          Optional details that let Aplyvio answer more employer questions for you. Skip anything you like. Aplyvio never
          guesses: unanswered questions are left for you, and legal or consent questions always wait for your decision.
        </p>
      </div>

      {problem && (problem.schema
        // Not installed on this website yet: a calm note, not an error. Everything else on the profile works.
        ? <Notice tone="info">Application preferences are coming soon. Your profile, questionnaire and résumé are saved as usual.</Notice>
        : <Notice tone="error">{`Couldn't load application preferences: ${problem.text}`}</Notice>)}
      {!data && !problem && <p className="text-sm text-slate-500">Loading…</p>}

      {data && (
        <>
          <Section id="application-details" title="Timing, work style and pay" hint="Used for questions such as start and end dates, internship term, on-site work and expected pay.">
            <PreferencesForm key={`prefs-${version}`} preferences={data.preferences ?? EMPTY_PREFERENCES} onSaved={() => void reload()} />
          </Section>

          <Section id="work-authorization" title="Work authorization outside the U.S." hint="Your U.S. answers are under Application questions. Aplyvio proposes these answers on each application and only uses them after you confirm.">
            <WorkAuthorizationEditor items={data.workAuthorizations} onChanged={reload} />
          </Section>

          <Section id="export-control" title="Export-control eligibility (optional)" hint="Only some employers need this. It is kept separately, never inferred from your work authorization, and always confirmed by you before use.">
            <ExportControlEditor key={`export-${version}`} value={data.exportControl} onChanged={reload} />
          </Section>

          <Section id="answer-library" title="Saved answers" hint="Answers you've approved for employer questions. Aplyvio reuses one only for an equivalent question, in the same context, that you confirmed within the last year.">
            <AnswerLibraryEditor answers={data.answers} onChanged={reload} />
          </Section>
        </>
      )}
    </div>
  );
}
