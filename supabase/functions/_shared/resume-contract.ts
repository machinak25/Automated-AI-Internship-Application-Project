// Shared validation only. This module has no credentials, network calls or logging.
export const CONSENT_VERSION = "resume-openai-text-v1";
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_CHARS = 40000;
export const PROFILE_FIELDS = {
  full_name: "Full name", contact_email: "Resume contact email", phone: "Phone",
  city: "City", state: "State", school: "University / college", degree_level: "Degree",
  major: "Major", minor: "Minor", graduation_month: "Graduation month (1–12)",
  graduation_year: "Graduation year", gpa: "GPA", linkedin_url: "LinkedIn URL",
  github_url: "GitHub URL", portfolio_url: "Portfolio / website",
} as const;
export const QUESTION_FIELDS = {
  programming_languages: "Programming languages", software_tools: "Software and tools",
  technical_skills: "Technical and other stated skills", certifications: "Certifications",
  languages_spoken: "Explicitly listed spoken languages",
} as const;
export const ENTRY_FIELDS = ["title", "organization", "location", "start_month", "start_year",
  "end_month", "end_year", "is_current", "description"] as const;
export const ENTRY_TYPES = ["work", "internship", "project", "education", "leadership",
  "volunteer", "extracurricular", "accomplishment"] as const;
export type FieldKey = `profile.${keyof typeof PROFILE_FIELDS}` | `questionnaire.${keyof typeof QUESTION_FIELDS}`;
export type Fact = { key: string; value: string; evidence: string };
export type ParsedEntry = { entry_type: typeof ENTRY_TYPES[number]; fields: Fact[] };
export type ResumeDraft = { fields: Fact[]; entries: ParsedEntry[] };
export type ReviewedField = { key: FieldKey; value: string; expected: unknown; replace: boolean };
export type ReviewedEntry = { source_index: number; entry_type: ParsedEntry["entry_type"]; fields: Record<string, string> };
export const FIELD_KEYS = [
  ...Object.keys(PROFILE_FIELDS).map(k => `profile.${k}`),
  ...Object.keys(QUESTION_FIELDS).map(k => `questionnaire.${k}`),
];

const factSchema = (keys: readonly string[]) => ({ type: "object", additionalProperties: false,
  properties: { key: { type: "string", enum: keys }, value: { type: "string" }, evidence: { type: "string" } },
  required: ["key", "value", "evidence"] });
export const RESUME_SCHEMA = {
  type: "object", additionalProperties: false, required: ["fields", "entries"], properties: {
    fields: { type: "array", items: factSchema(FIELD_KEYS) },
    entries: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["entry_type", "fields"], properties: {
        entry_type: { type: "string", enum: ENTRY_TYPES },
        fields: { type: "array", items: factSchema(ENTRY_FIELDS) },
      } } },
  },
};

const normalized = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function validValue(key: string, value: string): boolean {
  if (!value.trim() || value.length > (key === "description" ? 8000 : 4000) || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) return false;
  const name = key.split(".").pop()!;
  if (name.endsWith("_url")) {
    try { const u = new URL(value); return ["https:", "http:"].includes(u.protocol) && u.hostname.includes(".") && !u.username && !u.password; } catch { return false; }
  }
  if (name === "contact_email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
  if (name === "phone") return value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15;
  if (name === "degree_level") return ["associate", "bachelors", "masters", "phd", "other"].includes(value);
  if (name.endsWith("_month")) return /^\d+$/.test(value) && +value >= 1 && +value <= 12;
  if (name.endsWith("_year")) return /^\d{4}$/.test(value) && +value >= (name === "graduation_year" ? 2020 : 1950) && +value <= 2100;
  if (name === "gpa") return /^\d+(\.\d{1,2})?$/.test(value) && +value >= 0 && +value <= 10;
  if (name === "is_current") return ["true", "false"].includes(value);
  return true;
}

function supported(fact: Fact, resume: string): boolean {
  const quote = normalized(fact.evidence), value = normalized(fact.value);
  if (!quote || quote.length > 10000 || !resume.includes(quote)) return false;
  const key = fact.key.split(".").pop()!;
  if (key === "degree_level") {
    const patterns: Record<string, RegExp> = { associate: /\bassociate|\ba\.?s\.?\b|\ba\.?a\.?\b/,
      bachelors: /\bbachelor|\bb\.?s\.?\b|\bb\.?a\.?\b|\bbsc\b|\bbeng\b/,
      masters: /\bmaster|\bm\.?s\.?\b|\bm\.?a\.?\b|\bmsc\b|\bmba\b/,
      phd: /\bph\.?d\b|\bdoctor/ };
    return patterns[value]?.test(quote) ?? false; // unknown degree stays blank
  }
  if (key.endsWith("_month")) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][+value - 1];
    return quote.includes(month) || new RegExp(`(?:^|\\D)0?${+value}(?:\\D|$)`).test(quote);
  }
  if (key === "is_current") return value === "true" ? /\b(present|current|ongoing)\b/.test(quote) : /\b(ended|completed|former)\b/.test(quote) || (quote.match(/\b(?:19|20)\d{2}\b/g)?.length ?? 0) >= 2;
  if (key === "gpa" && !/\bgpa\b/.test(quote)) return false;
  if (key.endsWith("_url")) return quote.includes(value) || quote.includes(value.replace(/^https?:\/\//, ""));
  // Lists / paragraphs must consist entirely of quoted text, without paraphrases.
  // Split the RAW value: normalizing first would turn newline separators into spaces.
  return fact.value.split(/\n|; /).every(part => quote.includes(normalized(part)));
}

// Skill-like lists may be re-grouped by the model ("React, Git, Tableau" from "React, Git, Data analysis, Tableau").
// Each item must still be quoted as a whole item; unsupported items are dropped individually.
const LIST_KEYS = new Set(["questionnaire.programming_languages", "questionnaire.software_tools",
  "questionnaire.technical_skills", "questionnaire.languages_spoken"]);
const ITEM_SPLIT = /\s*(?:\n|;|,|\||•|·)\s*/;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A whole list item in the quote: "Java" is not in "JavaScript", "C" is not in "C++", "React" is not in "React Native". */
function itemInQuote(item: string, quote: string): boolean {
  const items = quote.split(ITEM_SPLIT).flatMap(i => [i, i.includes(":") ? i.slice(i.lastIndexOf(":") + 1).trim() : i]);
  if (items.includes(item)) return true;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${escapeRegExp(item)}(?=$|\\s*[,;:)\\]|/•·.]|\\s+(?:and|or)\\b)`, "u").test(quote);
}

/**
 * For list fields: the supported items of the value, or null if none is supported.
 * The model sometimes "quotes" stitched evidence ("React, Git, Tableau" for "React, Git, Data analysis, Tableau").
 * Such evidence is not trusted: each item is then checked against the résumé text itself (as a whole list item),
 * and the evidence is replaced by the actual résumé line(s) the kept items come from.
 */
function supportedList(fact: Fact, resume: string, text: string): { value: string; evidence: string } | null {
  // Never the plain substring test here: "java" is a substring of "javascript".
  const quote = normalized(fact.evidence);
  // Verbatim on word boundaries: evidence "git" must not count as quoted from "github".
  const quoteIsVerbatim = Boolean(quote) && quote.length <= 10000 &&
    new RegExp(`(?<![\\p{L}\\p{N}+#])${escapeRegExp(quote)}(?![\\p{L}\\p{N}+#])`, "u").test(resume);
  const scope = quoteIsVerbatim ? quote : resume;
  const items = fact.value.split(ITEM_SPLIT).map(s => s.trim()).filter(Boolean);
  const kept = new Map<string, string>();
  for (const raw of items) {
    const item = normalized(raw);
    if (!kept.has(item) && itemInQuote(item, scope)) kept.set(item, raw);
  }
  if (!kept.size) return null;
  // Every item supported: keep the value exactly as written. Otherwise keep only the supported items.
  const value = kept.size === items.length ? fact.value : [...kept.values()].join("; ");
  if (quoteIsVerbatim) return { value, evidence: fact.evidence };
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => [...kept.keys()].some(item => itemInQuote(item, normalized(l))));
  return { value, evidence: lines.join("\n").slice(0, 4000) };
}

/** Reject malformed shapes; discard unsupported facts rather than guessing. */
export function validateResumeDraft(input: unknown, text: string): ResumeDraft {
  if (!record(input) || Object.keys(input).some(k => !["fields", "entries"].includes(k)) || !Array.isArray(input.fields) || !Array.isArray(input.entries)
    || input.fields.length > 100 || input.entries.length > 40) throw new Error("invalid_model_output");
  const resume = normalized(text);
  function facts(input: unknown[], allowed: readonly string[]): Fact[] {
    const seen = new Set<string>();
    return input.flatMap(raw => {
      if (!record(raw) || Object.keys(raw).some(k => !["key", "value", "evidence"].includes(k))
        || typeof raw.key !== "string" || typeof raw.value !== "string" || typeof raw.evidence !== "string"
        || !allowed.includes(raw.key)) throw new Error("invalid_model_output");
      const fact = { key: raw.key, value: raw.value.trim(), evidence: raw.evidence.trim() };
      if (seen.has(fact.key) || !validValue(fact.key, fact.value)) return [];
      if (LIST_KEYS.has(fact.key)) {
        const checked = supportedList(fact, resume, text);
        if (!checked) return [];
        fact.value = checked.value; fact.evidence = checked.evidence;
      } else if (!supported(fact, resume)) return [];
      seen.add(fact.key);
      return [fact];
    });
  }
  const fields = facts(input.fields, FIELD_KEYS);
  const entries = input.entries.flatMap(raw => {
    if (!record(raw) || Object.keys(raw).some(k => !["entry_type", "fields"].includes(k)) || !ENTRY_TYPES.includes(raw.entry_type as ParsedEntry["entry_type"])
      || !Array.isArray(raw.fields) || raw.fields.length > 15) throw new Error("invalid_model_output");
    const entryFields = facts(raw.fields, ENTRY_FIELDS);
    if (!entryFields.some(f => f.key === "title")) return [];
    return [{ entry_type: raw.entry_type as ParsedEntry["entry_type"], fields: entryFields }];
  });
  return { fields, entries };
}

export function validateReview(fields: unknown, entries: unknown): { fields: ReviewedField[]; entries: ReviewedEntry[] } {
  if (!Array.isArray(fields) || !Array.isArray(entries) || fields.length > FIELD_KEYS.length || entries.length > 40) throw new Error("invalid_review");
  const seen = new Set();
  for (const f of fields) {
    if (!record(f) || !FIELD_KEYS.includes(String(f.key)) || typeof f.value !== "string" || !validValue(String(f.key), f.value)
      || typeof f.replace !== "boolean" || !("expected" in f) || seen.has(f.key)) throw new Error("invalid_review");
    seen.add(f.key);
  }
  for (const e of entries) {
    if (!record(e) || !Number.isInteger(e.source_index) || Number(e.source_index)<0 || Number(e.source_index)>39 || !ENTRY_TYPES.includes(e.entry_type as ParsedEntry["entry_type"]) || !record(e.fields) || !e.fields.title
      || Object.entries(e.fields).some(([k, v]) => !ENTRY_FIELDS.includes(k as typeof ENTRY_FIELDS[number]) || typeof v !== "string" || !validValue(k, v))) throw new Error("invalid_review");
  }
  return { fields: fields as ReviewedField[], entries: entries as ReviewedEntry[] };
}
