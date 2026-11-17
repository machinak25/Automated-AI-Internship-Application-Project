import type { ResumeDraft, ReviewedField, ReviewedEntry, Fact, FieldKey, SaveResult } from "./resume-prefill";

export type ReviewContext = { profile: Record<string, unknown>; questionnaire: Record<string, unknown> };
export type FieldChoice = { fact: Fact; selected: boolean; value: string; expected: unknown; replace: boolean; existing: boolean };
export type EntryChoice = ReviewedEntry & { selected: boolean };

const squash = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();

/** True when `value` is what the profile already holds for this field, so saving it would change nothing. */
export function sameAsCurrent(key: string, value: string, expected: unknown): boolean {
  const name = key.split(".")[1];
  const current = name === "full_name" && expected && typeof expected === "object" ? (expected as Record<string, unknown>).full_name : expected;
  if (current == null || current === "" || !value.trim()) return false;
  if (name === "gpa" || name.endsWith("_year") || name.endsWith("_month")) return Number(current) === Number(value) && value.trim() !== "";
  return squash(String(current)) === squash(value);
}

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

/** A selected suggestion that would actually change something. Matching answers are never sent. */
export const willSave = (f: FieldChoice) => f.selected && !sameAsCurrent(f.fact.key, f.value, f.expected);

export function selectedReview(fields: FieldChoice[], entries: EntryChoice[]): { fields: ReviewedField[]; entries: ReviewedEntry[] } {
  return {
    fields: fields.filter(willSave).map(f => {
      if (f.existing && !f.replace) throw new Error("Approve replacing the existing answer, or leave the suggestion unchecked.");
      return { key: f.fact.key as FieldKey, value: f.value.trim(), expected: f.expected, replace: f.replace };
    }),
    entries: entries.filter(e => e.selected).map(({ source_index, entry_type, fields }) => ({ source_index, entry_type,
      fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])) })),
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What the student is told after saving. It states exactly what changed, and never reports success for a save
 * that changed nothing. A pre-0011 backend that ignored the save entirely is reported as an error by the caller.
 */
export function describeSaveResult(result: SaveResult): { tone: "success" | "info"; text: string } {
  const unchanged = result.unchanged ?? 0;
  const kept = [unchanged ? `${plural(unchanged, "answer", "answers")} already matched your profile` : "",
    result.skipped ? `${plural(result.skipped, "matching entry was", "matching entries were")} kept as they are` : ""].filter(Boolean);
  if (result.fields === 0 && result.added === 0) {
    return { tone: "info", text: `Nothing new was saved: everything you selected is already in your profile.${kept.length ? ` (${kept.join("; ")}.)` : ""}` };
  }
  const saved = [result.fields ? plural(result.fields, "reviewed answer", "reviewed answers") : "", result.added ? plural(result.added, "new entry", "new entries") : ""].filter(Boolean);
  return { tone: "success", text: `Saved ${saved.join(" and ")}.${kept.length ? ` ${kept.join("; ")}.`.replace(/^ (\w)/, (_, c) => " " + c.toUpperCase()) : ""}` };
}
