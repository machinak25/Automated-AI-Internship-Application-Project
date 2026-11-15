"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { YesNo } from "@/components/ui/yes-no";
import { describeDbError } from "@/lib/db-errors";
import {
  deleteEmployerAnswer,
  saveEmployerAnswer,
  type EmployerAnswer,
} from "@/lib/employer-answers";

/** Add / edit / remove answers that apply to one specific employer. */
export function EmployerAnswersEditor() {
  const { employerAnswers, reload } = useSession();
  // "new" = adding, an id = editing that row, null = nothing open.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function remove(answer: EmployerAnswer) {
    setBusyId(answer.id);
    setError("");
    const { error: deleteError } = await deleteEmployerAnswer(answer.id);
    if (deleteError) setError(describeDbError(deleteError));
    else await reload();
    setConfirmDeleteId(null);
    setBusyId(null);
  }

  return (
    <div>
      {error && (
        <Notice tone="error" className="mb-3">
          {error}
        </Notice>
      )}

      {employerAnswers.length > 0 && (
        <ul className="mb-3 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {employerAnswers.map((answer) => {
            if (editing === answer.id) {
              return (
                <li key={answer.id} className="p-4">
                  <EmployerAnswerForm
                    answer={answer}
                    existing={employerAnswers}
                    onDone={() => setEditing(null)}
                  />
                </li>
              );
            }

            const confirming = confirmDeleteId === answer.id;
            const busy = busyId === answer.id;
            const details = [
              answer.previously_worked == null
                ? null
                : answer.previously_worked
                  ? "Previously worked here"
                  : "Never worked here",
              answer.how_heard ? `Heard via ${answer.how_heard}` : null,
            ].filter(Boolean);

            return (
              <li key={answer.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-navy-900">{answer.employer_name}</p>
                  <p className="mt-0.5 text-[13px] text-slate-500">
                    {details.length > 0 ? details.join(" · ") : "No answers saved yet"}
                  </p>
                </div>
                {confirming ? (
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="text-slate-600">Remove this?</span>
                    <Button
                      type="button"
                      size="sm"
                      loading={busy}
                      onClick={() => void remove(answer)}
                      className="bg-red-600 hover:bg-red-700"
                    >
                      Remove
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={editing !== null}
                      onClick={() => setEditing(answer.id)}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <button
                      type="button"
                      title="Remove"
                      aria-label={`Remove ${answer.employer_name}`}
                      disabled={editing !== null}
                      onClick={() => setConfirmDeleteId(answer.id)}
                      className="flex size-8 items-center justify-center rounded-md text-slate-400 outline-none transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-40"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing === "new" ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <EmployerAnswerForm
            answer={null}
            existing={employerAnswers}
            onDone={() => setEditing(null)}
          />
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={editing !== null}
          onClick={() => setEditing("new")}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Add an employer
        </Button>
      )}
    </div>
  );
}

function EmployerAnswerForm({
  answer,
  existing,
  onDone,
}: {
  answer: EmployerAnswer | null;
  existing: EmployerAnswer[];
  onDone: () => void;
}) {
  const { userId, reload } = useSession();
  const [name, setName] = useState(answer?.employer_name ?? "");
  const [previouslyWorked, setPreviouslyWorked] = useState<boolean | null>(
    answer?.previously_worked ?? null
  );
  const [howHeard, setHowHeard] = useState(answer?.how_heard ?? "");
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Enter the employer's name.");
      return;
    }
    const duplicate = existing.some(
      (other) =>
        other.id !== answer?.id && other.employer_name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setNameError("You already have answers saved for this employer.");
      return;
    }

    setSaving(true);
    setError("");
    const { error: saveError } = await saveEmployerAnswer(
      userId,
      {
        employer_name: trimmed,
        previously_worked: previouslyWorked,
        how_heard: howHeard.trim() || null,
        notes: answer?.notes ?? null,
      },
      answer?.id
    );
    if (saveError) {
      setError(describeDbError(saveError));
      setSaving(false);
      return;
    }
    await reload();
    setSaving(false);
    onDone();
  }

  return (
    <div className="animate-fade-in">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="employer-name"
          label="Employer"
          placeholder="e.g. NVIDIA"
          value={name}
          error={nameError || undefined}
          onChange={(e) => {
            setName(e.target.value);
            setNameError("");
          }}
        />
        <Field
          id="employer-how-heard"
          label="How did you hear about them?"
          optional
          placeholder="e.g. Career fair, LinkedIn, a friend"
          value={howHeard}
          onChange={(e) => setHowHeard(e.target.value)}
        />
        <YesNo
          label="Have you previously worked for this employer, as an employee or contractor?"
          optional
          value={previouslyWorked}
          onChange={setPreviouslyWorked}
          className="sm:col-span-2"
        />
      </div>

      {error && (
        <Notice tone="error" className="mt-4">
          Couldn&apos;t save: {error}
        </Notice>
      )}

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" size="sm" loading={saving} onClick={() => void save()}>
          {saving ? "Saving…" : answer ? "Save changes" : "Add"}
        </Button>
      </div>
    </div>
  );
}
