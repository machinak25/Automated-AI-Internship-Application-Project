"use client";

import { useEffect, useMemo, useState } from "react";
import { describeDbError, type DbError } from "@/lib/db-errors";

export type FormStatus = { tone: "success" | "error"; text: string } | null;

/** Props every section form accepts, so pages can host any of them the same way. */
export type SectionFormProps = {
  /** Reports whether the form has unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Called after a successful save. */
  onSaved?: () => void;
  /** When provided, a Cancel button is shown. */
  onCancel?: () => void;
  submitLabel?: string;
};

type Options<D> = {
  /** Builds the starting values from saved data. Called once. */
  initial: () => D;
  /** Returns a map of field key to message. Empty means valid. */
  validate?: (draft: D) => Partial<Record<keyof D & string, string>>;
  /** Persists the draft. Returns an error, or null on success. */
  save: (draft: D) => Promise<DbError | null>;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: () => void;
};

/**
 * State for one editable section: the draft, validation errors, dirty
 * tracking, and saving / saved / error status.
 */
export function useSectionForm<D extends object>({
  initial,
  validate,
  save,
  onDirtyChange,
  onSaved,
}: Options<D>) {
  const [baseline, setBaseline] = useState<D>(initial);
  const [draft, setDraft] = useState<D>(baseline);
  const [errors, setErrors] = useState<Partial<Record<keyof D & string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<FormStatus>(null);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(baseline),
    [draft, baseline]
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // A form that goes away can no longer have unsaved changes.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  function update(patch: Partial<D>) {
    setDraft((current) => ({ ...current, ...patch }));
    const touched = Object.keys(patch) as Array<keyof D & string>;
    if (touched.some((key) => errors[key])) {
      setErrors((current) => {
        const next = { ...current };
        for (const key of touched) delete next[key];
        return next;
      });
    }
    if (status) setStatus(null);
  }

  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    if (saving) return;

    const nextErrors = validate?.(draft) ?? {};
    setErrors(nextErrors);
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      const element = document.getElementById(firstInvalid);
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
      element?.focus?.({ preventScroll: true });
      setStatus({ tone: "error", text: "Fix the highlighted fields, then save again." });
      return;
    }

    setSaving(true);
    setStatus(null);
    const error = await save(draft);
    setSaving(false);

    if (error) {
      setStatus({ tone: "error", text: "Couldn't save: " + describeDbError(error) });
      return;
    }

    setBaseline(draft);
    setStatus({ tone: "success", text: "Saved." });
    onSaved?.();
  }

  return { draft, update, errors, saving, status, dirty, submit };
}
