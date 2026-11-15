/**
 * Answer-library matching: decides whether a previously approved answer may be
 * reused for an employer question. Deliberately conservative and explainable:
 * no AI, exact equivalence after normalisation, and any change in the facts the
 * answer depended on blocks reuse. Dependency-free (shared with the autofill engine).
 */

export type LibraryEntry = {
  id: string;
  question_text: string;
  question_key: string;
  answer_text: string;
  answer_kind: "text" | "choice" | "yes_no" | "date" | "number";
  scope: "any_employer" | "employer" | "country";
  scope_value: string | null;
  context: Record<string, string>;
  provenance: "student_written" | "ai_draft_edited" | "ai_draft_approved" | "copied_from_application";
  source_label?: string | null;
  last_confirmed_at: string;
};

export type LibraryContext = {
  employer?: string | null;
  jobCountry?: string | null;
  /** Current facts, e.g. { term: "summer_2027" }. */
  facts?: Record<string, string | null | undefined>;
  /** Options shown for a dropdown/radio question, if any. */
  options?: string[];
  now?: Date;
};

export type LibraryMatch =
  | { status: "reuse"; entry: LibraryEntry; answer: string; reason: string }
  | { status: "reconfirm"; entry: LibraryEntry; answer: string; reason: string }
  | { status: "blocked"; entry: LibraryEntry; reason: string }
  | { status: "none"; reason: string };

/** Approved answers older than this must be re-confirmed before reuse. */
export const REUSE_MAX_AGE_DAYS = 365;

/**
 * Questions that must never come from the library: consent, legal status and
 * voluntary demographics are decided per application by the student.
 */
const NEVER_FROM_LIBRARY =
  /consent|i agree|opt.?in|text messages|\bsms\b|notetaker|acknowledg|certify|privacy|authori[sz]ed to work|work authori[sz]ation|eligible to work|sponsor|\bvisa\b|citizen|permanent resident|green card|export|\bitar\b|u\.?s\.? person|clearance|criminal|convicted|gender|\bsex\b|\brace\b|ethnic|hispanic|latin[oa]|veteran|disabilit|sexual orientation|pronouns?\b/i;

export function libraryAllowed(questionText: string) {
  return !NEVER_FROM_LIBRARY.test(questionText);
}

const STOP = new Set(
  "a an the our your you we us please this that these those of to for at in on with by from and or is are be was were will would can could do does did have has any if as it its".split(" ")
);
const SYNONYMS: [RegExp, string][] = [
  [/\binternships?\b|\binterns?\b/g, "internship"],
  [/\b(organi[sz]ation|company|firm|employer|team)\b/g, "company"],
  [/\bwhy\s+(do\s+you\s+)?want\b/g, "why want"],
  [/\b(résumé|resume|cv)\b/g, "resume"],
];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Normalised form used to find equivalent questions. The employer's name becomes "company". */
export function questionKey(text: string, employer?: string | null) {
  let s = String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (employer && employer.trim().length >= 2) {
    s = s.replace(new RegExp(`\\b${escapeRe(employer.trim().toLowerCase())}('s)?\\b`, "g"), " company ");
  }
  s = s.replace(/[*✱]/g, " ").replace(/\(required\)|\(optional\)/g, " ");
  for (const [re, to] of SYNONYMS) s = s.replace(re, to);
  return s
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((t) => t && !STOP.has(t))
    .join(" ")
    .slice(0, 500);
}

const norm = (s: string) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const ageDays = (iso: string, now: Date) => (now.getTime() - Date.parse(iso)) / 86_400_000;
const SCOPE_RANK = { employer: 0, country: 1, any_employer: 2 } as const;

/** Find a reusable approved answer for one question, or explain why there isn't one. */
export function findLibraryAnswer(entries: LibraryEntry[], questionText: string, ctx: LibraryContext = {}): LibraryMatch {
  if (!libraryAllowed(questionText)) return { status: "none", reason: "This kind of question is never answered from saved answers" };
  const key = questionKey(questionText, ctx.employer);
  if (!key) return { status: "none", reason: "Empty question" };
  const now = ctx.now ?? new Date();
  const candidates = entries
    .filter((e) => e.question_key === key)
    .sort((a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope]);
  if (!candidates.length) return { status: "none", reason: "No approved answer for an equivalent question" };

  let lastBlock: LibraryMatch | null = null;
  for (const entry of candidates) {
    const block = (reason: string) => { lastBlock = { status: "blocked", entry, reason }; };
    if (entry.scope === "employer" && norm(entry.scope_value ?? "") !== norm(ctx.employer ?? "")) { block(`Saved for ${entry.scope_value} only`); continue; }
    if (entry.scope === "country" && (entry.scope_value ?? "") !== (ctx.jobCountry ?? "")) { block(`Saved for jobs in ${entry.scope_value} only`); continue; }
    const changed = Object.entries(entry.context || {}).find(([k, v]) => (ctx.facts?.[k] ?? null) !== v);
    if (changed) { block(`Context changed since it was approved (${changed[0]}: was "${changed[1]}", now "${ctx.facts?.[changed[0]] ?? "unknown"}")`); continue; }
    let answer = entry.answer_text;
    if (ctx.options?.length && (entry.answer_kind === "choice" || entry.answer_kind === "yes_no")) {
      const option = ctx.options.find((o) => norm(o) === norm(entry.answer_text));
      if (!option) { block("The saved answer isn't one of this form's options"); continue; }
      answer = option;
    }
    if (ageDays(entry.last_confirmed_at, now) > REUSE_MAX_AGE_DAYS) {
      return { status: "reconfirm", entry, answer, reason: `Approved more than ${REUSE_MAX_AGE_DAYS} days ago; confirm it is still accurate` };
    }
    return { status: "reuse", entry, answer, reason: `Approved answer (${entry.provenance.replace(/_/g, " ")}) for an equivalent question` };
  }
  return lastBlock ?? { status: "none", reason: "No usable approved answer" };
}
