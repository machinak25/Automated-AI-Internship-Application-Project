import type { ResumeDraft, ReviewedField, ReviewedEntry, Fact, FieldKey } from "./resume-prefill";

export type ReviewContext = { profile: Record<string, unknown>; questionnaire: Record<string, unknown> };
export type FieldChoice = { fact: Fact; selected: boolean; value: string; expected: unknown; replace: boolean; existing: boolean };
export type EntryChoice = ReviewedEntry & { selected: boolean };
export function initialChoices(draft: ResumeDraft, context: ReviewContext): { fields: FieldChoice[]; entries: EntryChoice[] } {
  return {
    fields: draft.fields.map(fact => {
      const [table, key] = fact.key.split(".");
      const row = context[table as keyof ReviewContext] ?? {};
      const expected = key === "full_name" ? { full_name: row.full_name ?? null, first_name: row.first_name ?? null, last_name: row.last_name ?? null } : row[key] ?? null;
      const existing = key === "full_name" ? [row.full_name, row.first_name, row.last_name].some(Boolean) : row[key] != null && row[key] !== "";
      return { fact, value: fact.value, expected, selected: !existing, replace: false, existing };
    }),
    entries: draft.entries.map((entry, source_index) => ({ source_index, entry_type: entry.entry_type, fields: Object.fromEntries(entry.fields.map(f => [f.key, f.value])), selected: true })),
  };
}
export function selectedReview(fields: FieldChoice[], entries: EntryChoice[]): { fields: ReviewedField[]; entries: ReviewedEntry[] } {
  return {
    fields: fields.filter(f => f.selected).map(f => {
      if (f.existing && !f.replace) throw new Error("Approve replacing the existing answer, or leave the suggestion unchecked.");
      return { key: f.fact.key as FieldKey, value: f.value.trim(), expected: f.expected, replace: f.replace };
    }),
    entries: entries.filter(e => e.selected).map(({ source_index, entry_type, fields }) => ({ source_index, entry_type,
      fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])) })),
  };
}
