"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useSession } from "@/components/app/session-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { MonthYear } from "@/components/ui/month-year";
import { Notice } from "@/components/ui/notice";
import { Textarea } from "@/components/ui/textarea";
import { describeDbError } from "@/lib/db-errors";
import {
  ENTRY_META,
  MAX_ENTRY_YEAR,
  MIN_ENTRY_YEAR,
  deleteEntry,
  formatEntryDates,
  saveEntry,
  sortEntries,
  type EntryInput,
  type EntryType,
  type ProfileEntry,
} from "@/lib/entries";

type EntryDraft = {
  title: string;
  organization: string;
  location: string;
  start_month: string;
  start_year: string;
  end_month: string;
  end_year: string;
  is_current: boolean;
  description: string;
};

type EntryErrors = Partial<Record<"title" | "start" | "end", string>>;

/** Which form is open: a new entry of some type, or an existing entry being edited. */
type Editing = { type: EntryType; entry: ProfileEntry | null } | null;

function toEntryDraft(entry: ProfileEntry | null): EntryDraft {
  return {
    title: entry?.title ?? "",
    organization: entry?.organization ?? "",
    location: entry?.location ?? "",
    start_month: entry?.start_month?.toString() ?? "",
    start_year: entry?.start_year?.toString() ?? "",
    end_month: entry?.end_month?.toString() ?? "",
    end_year: entry?.end_year?.toString() ?? "",
    is_current: entry?.is_current ?? false,
    description: entry?.description ?? "",
  };
}

function validYear(value: string) {
  const year = Number(value);
  return Number.isInteger(year) && year >= MIN_ENTRY_YEAR && year <= MAX_ENTRY_YEAR;
}

function validateEntry(draft: EntryDraft, type: EntryType): EntryErrors {
  const errors: EntryErrors = {};
  const meta = ENTRY_META[type];

  if (!draft.title.trim()) errors.title = `Enter the ${meta.titleLabel.toLowerCase()}.`;

  if (meta.dates !== "none") {
    if (draft.start_year.trim() && !validYear(draft.start_year)) {
      errors.start = "Enter a valid year.";
    } else if (draft.start_month && !draft.start_year.trim()) {
      errors.start = "Add the year too.";
    }
  }

  if (meta.dates === "range" && !draft.is_current) {
    if (draft.end_year.trim() && !validYear(draft.end_year)) {
      errors.end = "Enter a valid year.";
    } else if (draft.end_month && !draft.end_year.trim()) {
      errors.end = "Add the year too.";
    } else if (draft.start_year.trim() && draft.end_year.trim() && !errors.start) {
      const start = Number(draft.start_year) * 12 + Number(draft.start_month || 1);
      const end = Number(draft.end_year) * 12 + Number(draft.end_month || 12);
      if (end < start) errors.end = "The end date is before the start date.";
    }
  }

  return errors;
}

function toInput(draft: EntryDraft, type: EntryType): EntryInput {
  const meta = ENTRY_META[type];
  const clean = (value: string) => (value.trim() ? value.trim() : null);
  const number = (value: string) => (value.trim() ? Number(value) : null);
  const ranged = meta.dates === "range";

  return {
    entry_type: type,
    title: draft.title.trim(),
    organization: meta.orgLabel ? clean(draft.organization) : null,
    location: meta.hasLocation ? clean(draft.location) : null,
    start_month: meta.dates === "none" ? null : number(draft.start_month),
    start_year: meta.dates === "none" ? null : number(draft.start_year),
    end_month: ranged && !draft.is_current ? number(draft.end_month) : null,
    end_year: ranged && !draft.is_current ? number(draft.end_year) : null,
    is_current: ranged && Boolean(meta.currentLabel) && draft.is_current,
    description: clean(draft.description),
  };
}

type EntriesEditorProps = {
  /** Which kinds of entry this editor manages, in display order. */
  types: EntryType[];
  /** Reports true while an add/edit form is open (i.e. there may be unsaved input). */
  onEditingChange?: (editing: boolean) => void;
};

/**
 * Add / edit / remove lists for multi-entry profile data such as work
 * experience and projects. Each entry saves on its own, straight to Supabase.
 */
export function EntriesEditor({ types, onEditingChange }: EntriesEditorProps) {
  const { entries, reload } = useSession();
  const [editing, setEditingState] = useState<Editing>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  function setEditing(next: Editing) {
    setEditingState(next);
    onEditingChange?.(next !== null);
  }

  async function remove(entry: ProfileEntry) {
    setBusyId(entry.id);
    setError("");
    const { error: deleteError } = await deleteEntry(entry.id);
    if (deleteError) setError(describeDbError(deleteError));
    else await reload();
    setConfirmDeleteId(null);
    setBusyId(null);
  }

  return (
    <div className="space-y-7">
      {error && <Notice tone="error">{error}</Notice>}

      {types.map((type) => {
        const meta = ENTRY_META[type];
        const items = sortEntries(entries.filter((entry) => entry.entry_type === type));
        const addingHere = editing?.type === type && editing.entry === null;

        return (
          <section key={type} aria-label={meta.plural}>
            {types.length > 1 && (
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-navy-900">{meta.plural}</h3>
                <span className="text-[12px] text-slate-400">
                  {items.length === 0 ? "None added" : `${items.length} added`}
                </span>
              </div>
            )}

            {items.length > 0 && (
              <ul className="mb-3 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
                {items.map((entry) => {
                  if (editing?.entry?.id === entry.id) {
                    return (
                      <li key={entry.id} className="p-4">
                        <EntryForm
                          type={type}
                          entry={entry}
                          onDone={() => setEditing(null)}
                        />
                      </li>
                    );
                  }

                  const dates = formatEntryDates(entry);
                  const confirming = confirmDeleteId === entry.id;
                  const busy = busyId === entry.id;

                  return (
                    <li key={entry.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-navy-900">
                          {entry.title}
                          {entry.organization && (
                            <span className="font-normal text-slate-600"> · {entry.organization}</span>
                          )}
                        </p>
                        {(dates || entry.location) && (
                          <p className="mt-0.5 text-[13px] text-slate-500">
                            {[dates, entry.location].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {entry.description && (
                          <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-[13px] leading-5 text-slate-600">
                            {entry.description}
                          </p>
                        )}
                      </div>

                      {confirming ? (
                        <div className="flex items-center gap-2 text-[13px]">
                          <span className="text-slate-600">Remove this?</span>
                          <Button
                            type="button"
                            size="sm"
                            loading={busy}
                            onClick={() => void remove(entry)}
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
                            onClick={() => setEditing({ type, entry })}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <button
                            type="button"
                            title="Remove"
                            aria-label={`Remove ${entry.title}`}
                            disabled={editing !== null}
                            onClick={() => setConfirmDeleteId(entry.id)}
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

            {addingHere ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <EntryForm type={type} entry={null} onDone={() => setEditing(null)} />
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={editing !== null}
                onClick={() => setEditing({ type, entry: null })}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Add {meta.label.toLowerCase()}
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function EntryForm({
  type,
  entry,
  onDone,
}: {
  type: EntryType;
  entry: ProfileEntry | null;
  onDone: () => void;
}) {
  const { userId, reload } = useSession();
  const meta = ENTRY_META[type];
  const prefix = `entry-${type}`;

  const [draft, setDraft] = useState<EntryDraft>(() => toEntryDraft(entry));
  const [errors, setErrors] = useState<EntryErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function update(patch: Partial<EntryDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    if (error) setError("");
  }

  // Saved from a button, not a nested <form>, because this editor can sit
  // inside another form.
  async function save() {
    const nextErrors = validateEntry(draft, type);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setError("");
    const { error: saveError } = await saveEntry(userId, toInput(draft, type), entry?.id);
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
      <p className="mb-4 text-sm font-semibold text-navy-900">
        {entry ? `Edit ${meta.label.toLowerCase()}` : `Add ${meta.label.toLowerCase()}`}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${prefix}-title`}
          label={meta.titleLabel}
          placeholder={meta.titlePlaceholder}
          value={draft.title}
          error={errors.title}
          onChange={(e) => update({ title: e.target.value })}
          className={meta.orgLabel ? undefined : "sm:col-span-2"}
        />
        {meta.orgLabel && (
          <Field
            id={`${prefix}-organization`}
            label={meta.orgLabel}
            optional
            placeholder={meta.orgPlaceholder}
            value={draft.organization}
            onChange={(e) => update({ organization: e.target.value })}
          />
        )}
        {meta.hasLocation && (
          <Field
            id={`${prefix}-location`}
            label="Location"
            optional
            placeholder="e.g. Irvine, CA or Remote"
            value={draft.location}
            onChange={(e) => update({ location: e.target.value })}
            className="sm:col-span-2"
          />
        )}

        {meta.dates !== "none" && (
          <MonthYear
            id={`${prefix}-start`}
            label={meta.dates === "single" ? "Date" : "From"}
            optional
            month={draft.start_month}
            year={draft.start_year}
            error={errors.start}
            onChange={({ month, year }) => update({ start_month: month, start_year: year })}
          />
        )}
        {meta.dates === "range" && (
          <MonthYear
            id={`${prefix}-end`}
            label="To"
            optional
            disabled={draft.is_current}
            month={draft.is_current ? "" : draft.end_month}
            year={draft.is_current ? "" : draft.end_year}
            yearPlaceholder={draft.is_current ? "Present" : "Year"}
            error={errors.end}
            onChange={({ month, year }) => update({ end_month: month, end_year: year })}
          />
        )}
        {meta.dates === "range" && meta.currentLabel && (
          <Checkbox
            id={`${prefix}-current`}
            label={meta.currentLabel}
            checked={draft.is_current}
            onChange={(e) => update({ is_current: e.target.checked })}
            className="sm:col-span-2"
          />
        )}

        <Textarea
          id={`${prefix}-description`}
          label={meta.descriptionLabel}
          optional
          rows={3}
          placeholder={meta.descriptionPlaceholder}
          value={draft.description}
          onChange={(e) => update({ description: e.target.value })}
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
          {saving ? "Saving…" : entry ? "Save changes" : "Add"}
        </Button>
      </div>
    </div>
  );
}
