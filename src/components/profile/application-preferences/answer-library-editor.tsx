"use client";

import { useState } from "react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { termLabel, upcomingTerms } from "@/lib/application-options";
import { libraryAllowed, REUSE_MAX_AGE_DAYS, type LibraryEntry } from "@/lib/answer-matching";
import {
  deleteLibraryAnswer,
  reconfirmLibraryAnswer,
  saveLibraryAnswer,
} from "@/lib/application-preferences";
import { describeDbError } from "@/lib/db-errors";

const SCOPES = [
  { value: "any_employer", label: "Any employer" },
  { value: "employer", label: "One employer only" },
  { value: "country", label: "Jobs in one country only" },
];
const KINDS = [
  { value: "text", label: "Written answer" },
  { value: "choice", label: "Option from a list" },
  { value: "yes_no", label: "Yes / No" },
];
const PROVENANCE: Record<LibraryEntry["provenance"], string> = {
  student_written: "Written by you",
  ai_draft_edited: "AI draft you edited",
  ai_draft_approved: "AI draft you approved",
  copied_from_application: "Copied from an application",
};
const stale = (iso: string) => Date.now() - Date.parse(iso) > REUSE_MAX_AGE_DAYS * 86_400_000;

/** Saved answers to employer questions. Reused only for equivalent questions in the same context. */
export function AnswerLibraryEditor({ answers, onChanged }: { answers: LibraryEntry[]; onChanged: () => Promise<void> }) {
  const { userId } = useSession();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [kind, setKind] = useState("text");
  const [scope, setScope] = useState("any_employer");
  const [scopeValue, setScopeValue] = useState("");
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    if (!question.trim() || !answer.trim()) return setError("Enter both the question and your answer.");
    if (!libraryAllowed(question)) return setError("Consent, legal-status and demographic questions are decided for each application, so they can't be saved here.");
    if (scope !== "any_employer" && !scopeValue.trim()) return setError(scope === "employer" ? "Enter the employer's name." : "Enter the two-letter country code.");
    if (scope === "country" && !/^[A-Za-z]{2}$/.test(scopeValue.trim())) return setError("Use a two-letter country code, e.g. US.");
    setBusy(true);
    setError("");
    const { error: saveError } = await saveLibraryAnswer(userId, {
      question_text: question.trim(),
      answer_text: answer.trim(),
      answer_kind: kind as LibraryEntry["answer_kind"],
      scope: scope as LibraryEntry["scope"],
      scope_value: scope === "any_employer" ? null : scope === "country" ? scopeValue.trim().toUpperCase() : scopeValue.trim(),
      context: term ? { term } : {},
      provenance: "student_written",
      source_label: null,
    });
    setBusy(false);
    if (saveError) return setError(describeDbError(saveError));
    setQuestion(""); setAnswer(""); setKind("text"); setScope("any_employer"); setScopeValue(""); setTerm("");
    await onChanged();
  }

  async function act(fn: () => Promise<{ error: { message: string } | null }>) {
    setBusy(true);
    const { error: actError } = await fn();
    setBusy(false);
    if (actError) setError(describeDbError(actError));
    else await onChanged();
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {answers.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {answers.map((a) => (
            <li key={a.id} className="space-y-1.5 px-4 py-3.5">
              <p className="text-sm font-medium text-navy-900">{a.question_text}</p>
              <p className="line-clamp-3 whitespace-pre-line text-sm text-slate-700">{a.answer_text}</p>
              <p className="text-[12px] text-slate-500">
                {[
                  a.scope === "any_employer" ? "Any employer" : `${a.scope === "employer" ? "Only" : "Jobs in"} ${a.scope_value}`,
                  a.context?.term ? `only for ${termLabel(a.context.term)}` : null,
                  PROVENANCE[a.provenance],
                  `confirmed ${new Date(a.last_confirmed_at).toLocaleDateString()}`,
                ].filter(Boolean).join(" · ")}
                {stale(a.last_confirmed_at) && <span className="ml-1 font-medium text-amber-700">· needs re-confirming</span>}
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => act(() => reconfirmLibraryAnswer(a.id))}>Still accurate</Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => act(() => deleteLibraryAnswer(a.id))}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
        <Field id="library_question" label="Employer question" value={question} onChange={(e) => setQuestion(e.target.value)} className="sm:col-span-2" />
        <Textarea id="library_answer" label="Your answer" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} className="sm:col-span-2" />
        <Select id="library_kind" label="Answer type" options={KINDS} value={kind} onChange={(e) => setKind(e.target.value)} placeholder="Choose…" />
        <Select id="library_scope" label="Reuse for" options={SCOPES} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Choose…" />
        {scope !== "any_employer" && (
          <Field id="library_scope_value" label={scope === "employer" ? "Employer name" : "Country code"} value={scopeValue} onChange={(e) => setScopeValue(e.target.value)} />
        )}
        <Select id="library_term" label="Only for one internship term" optional options={upcomingTerms()} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Any term" />
        <div className="sm:col-span-2">
          <Button type="button" onClick={add} loading={busy}>Save answer</Button>
        </div>
      </div>
    </div>
  );
}
