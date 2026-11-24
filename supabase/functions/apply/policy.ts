// One-click apply: how each employer question is answered, from saved data, standing permissions and the answers the
// student gave in the In Progress tab. Pure logic (no network, no browser), shared by the Edge worker and the tests.
//
// Rules, in short:
// - Saved factual answers are entered (the existing matcher decides what "saved" means and never invents data).
// - Legal answers (work authorization, sponsorship, export control) are entered from saved answers for the job's
//   country only when the student granted that standing permission; otherwise they are asked once.
// - Declarations/consents: the employer's exact wording is classified. Marketing, SMS, talent-community and
//   recording opt-ins are NEVER accepted automatically. A required accuracy certification or privacy acknowledgement
//   is accepted only with the matching standing permission. Anything else that is required is asked, with its wording.
// - Voluntary self-identification follows the student's chosen mode (blank / saved answers / decline).
// - Optional questions without a truthful saved answer are left blank. Required ones become "missing questions".
import { matchQuestion, questionText, displayOf, jobCountryOf, termFromTitle } from '../../../scripts/browser-use-test/real-forms/question-matcher.mjs';
import { questionIdentity } from './identity.ts';
import { chooseOption } from '../../../scripts/browser-use-test/real-forms/engine.mjs';

export type ApplicationMode = 'manual' | 'batch' | 'automatic';

export type Standing = {
  batch_apply_enabled?: boolean;
  automatic_apply_enabled?: boolean;
  automatic_daily_limit?: number;
  version: string; auto_submit: boolean; certify_accuracy: boolean; acknowledge_privacy: boolean;
  use_saved_legal_answers: boolean; demographic_mode: 'leave_blank' | 'use_saved' | 'decline'; approved_at?: string;
};
export type Field = {
  af: string[];
  htmlIds?: string[];
  kind: string;
  label?: string;
  group?: string;
  name?: string;
  required?: boolean;
  inputType?: string;
  placeholder?: string;
  options?: string[];
  choices?: string[];
  context?: string;
  readOnly?: boolean;
  maxLength?: number;
};
export type Target = { provider: string; company: string; title: string; location?: string | null; description?: string | null; url: string };
export type MissingQuestion = {
  id: string; wording: string; kind: string; required: boolean; options: string[]; category: string; reason: string;
  proposed?: string | boolean | null; reusable: boolean;
};
// deno-lint-ignore no-explicit-any
export type Answer = ReturnType<typeof matchQuestion>;
export type Decision = { id: string; field: Field; wording: string; action: 'fill' | 'skip' | 'missing'; answer?: Answer;
  missing?: MissingQuestion; category: string; reason?: string };
export type StudentAnswer = { value: string | string[] | boolean; at: string };

export const STANDING_VERSION = 'one-click-apply-v1';
export const LEGAL_INTENTS = new Set(['workAuthorization', 'sponsorship', 'citizenship']);
const PLACEHOLDER_OPTION = /^(choose|please select|select\b|select\.\.\.|--)/i;

export const MARKETING = /text messages?|\bsms\b|marketing|newsletter|promotional|future (job |career )?(opportunit|openings|roles)|talent (community|network|pool)|job alerts?|keep me (informed|updated|in mind)|contact me about|subscribe|notetaker|note.?taker|record(ed|ing)?\b.{0,60}(interview|call|conversation)|\bai\b.{0,40}(interview|note|recording)|whatsapp|share my (information|profile) with (other|partner|third)/i;
export const ACCURACY = /(certif|attest|confirm|declare|affirm|acknowledge|agree|understand)\w*.{0,200}\b(true|accurate|correct|complete|truthful)\b|\b(true|accurate|correct) and complete\b|falsif|misrepresent|omission of (facts|information)/i;
export const AFFIRMATIVE = /^\s*(yes\b|i (agree|acknowledge|accept|certify|confirm|understand|have read)|agree\b|acknowledged?\b|accept\b|confirm(ed)?\b)/i;
export const PRIVACY =/privacy (notice|policy|statement|disclosure)|candidate privacy|applicant privacy|(processing|use) of (my )?(personal )?(data|information)|data (protection|processing) (notice|policy|statement|consent)|consent to .{0,60}(personal )?(data|information)/i;

/** What kind of declaration this is; decides whether a standing permission covers it. */
export function declarationKind(text: string): 'marketing' | 'accuracy' | 'privacy' | 'other' {
  if (MARKETING.test(text)) return 'marketing';
  // A privacy/certification phrase cannot authorize additional contractual or screening obligations.
  if (/arbitration|waiv\w*.{0,50}(rights?|jury|claims?)|release.{0,40}liability|background check|drug (test|screen)|biometric|non.?compete|terms (of|and)|employment agreement/i.test(text)) return 'other';
  if (ACCURACY.test(text)) return 'accuracy';
  if (PRIVACY.test(text)) return 'privacy';
  return 'other';
}

/** Matcher context for one application (mirrors run-form.mjs ctxFor; Aplyvio is the truthful discovery source). */
export function contextFor(target: Target, standing: Standing | null, extra: Record<string, unknown> = {}) {
  return {
    employer: target.company, jobTitle: target.title, jobLocation: target.location ?? '', jobDescription: target.description ?? '',
    jobCountry: jobCountryOf(target.location ?? ''), facts: { term: termFromTitle(target.title) },
    discoverySource: 'applyra', discoveryDetail: null, confirmations: {}, consentDecisions: {},
    shareDisclosures: standing?.demographic_mode === 'use_saved', ...extra,
  };
}

const usableOptions = (options: string[] = []) => options.map(o => String(o ?? '').trim()).filter(o => o && !PLACEHOLDER_OPTION.test(o));
/** A field's choices: its own options, or the options read from its open dropdown (`choices`, not part of its identity). */
export const optionsOf = (field: Field) => usableOptions(field.options?.length ? field.options : field.choices ?? []);
/** "If you selected Other, please specify" / "If yes, please explain": a follow-up that applies only to one parent answer. */
export const CONDITIONAL = /^\s*(if|when)\b[^?.]{0,60}?\b(selected|chose|choose|answered|picked|said|is)\s+["“'‘]?(other|yes|no)\b|^\s*if\s+["“'‘]?(other|yes|no)["”'’]?\b/i;
export function conditionalTrigger(wording: string): 'other' | 'yes' | 'no' | null {
  const m = CONDITIONAL.exec(wording); return m ? ((m[3] ?? m[4]).toLowerCase() as 'other' | 'yes' | 'no') : null;
}
const NEGATIVE = /^\s*(no\b|i do not|i don.?t|do not|don.?t|opt.?out|unsubscribe|not interested)/i;
export function questionKind(field: Field) {
  if (field.kind === 'checkbox-group' && (field.options?.length ?? 0) === 1) return 'consent';
  if (field.kind === 'checkbox-group') return 'checkboxes';
  if (field.kind === 'radio-group' || field.kind === 'button-group') return 'radio';
  return field.kind; // select, combobox, text, textarea, file
}

/** The student's own answer for this application, converted to what the fill engine enters. */
export function fromStudentAnswer(field: Field, value: StudentAnswer['value'], intent: string): Answer {
  if (field.kind === 'file') return { intent, policy: 'auto', kind: 'coverLetterFile', value: String(value), source: 'Your answer for this application' };
  if (typeof value === 'boolean') return { intent, policy: 'auto', kind: 'boolean', value, source: 'Your answer for this application' };
  if (Array.isArray(value)) return { intent, policy: 'auto', kind: 'list', value, source: 'Your answer for this application' };
  return { intent, policy: 'auto', kind: 'text', value, choices: [value], source: 'Your answer for this application' };
}

function missing(id: string, field: Field, wording: string, category: string, reason: string, proposed: unknown = null): MissingQuestion {
  const kind = questionKind(field);
  return { id, wording, kind, required: Boolean(field.required), options: kind === 'consent' ? [] : optionsOf(field),
    category, reason, proposed: (typeof proposed === 'string' || typeof proposed === 'boolean') ? proposed : null,
    reusable: !['consent', 'legal', 'demographic', 'file'].includes(category) && kind !== 'consent' };
}

/**
 * Decide one field. `data` is the applicant (loadApplicant shape, optionally with `disclosures`), `answers` the
 * student's answers for this run keyed by question id.
 */
export function decide(field: Field, data: unknown, target: Target, standing: Standing, answers: Record<string, StudentAnswer> = {}): Decision {
  const id = questionIdentity(field);
  const wording = String(questionText(field) || field.label || field.name || 'Unlabelled question').replace(/\s+/g, ' ').trim().slice(0, 2000);
  const ctx = contextFor(target, standing);
  const m: Answer = matchQuestion(field, data, ctx);
  const intent = String(m.intent ?? 'custom');
  const required = Boolean(field.required);
  const given = answers[id];
  const skip = (category: string, reason: string): Decision => ({ id, field, wording, action: 'skip', category, reason });
  const ask = (category: string, reason: string, proposed: unknown = null): Decision =>
    required ? { id, field, wording, action: 'missing', category, missing: missing(id, field, wording, category, reason, proposed) }
      : skip(category, `Optional: ${reason}`);
  const fill = (category: string, answer: Answer): Decision => ({ id, field, wording, action: 'fill', category, answer: { intent, ...answer } });

  // Follow-up questions ("If you selected Other, please specify") depend on the parent's actual answer: the worker
  // decides them after filling the parent, never by guessing here.
  if (!given && conditionalTrigger(wording) && field.kind !== 'file')
    return { id, field, wording, action: 'skip', category: 'conditional', reason: 'Follow-up question: depends on the previous answer' };
  // The résumé is always the student's selected original file.
  if (intent === 'resume') return fill('resume', m);
  if (intent === 'resumeAutofill') return skip('resume', 'Employer résumé-parsing widget is not used');

  // Declarations and consents: the employer's own wording decides, never a blanket "accept all".
  // Marketing/recruiting-communication opt-ins are declarations whatever words the employer uses around them.
  if (intent === 'consent' || (intent !== 'eeo' && MARKETING.test(wording))) {
    const kind = declarationKind(wording + ' ' + (field.options ?? []).join(' '));
    if (given) return fill('consent', fromStudentAnswer(field, given.value, intent));
    if (kind === 'marketing') {
      // Never opt in. When the employer offers a "No" choice, choose it (also when optional): that is the student's default.
      const negative = optionsOf(field).find(o => NEGATIVE.test(o));
      if (negative && !(field.kind === 'checkbox-group' && (field.options?.length ?? 0) === 1))
        return fill('consent', { policy: 'auto', kind: 'text', value: negative, choices: [negative], source: 'Your default: no marketing, messaging or recording opt-ins' });
      if (!required) return skip('consent', 'Optional marketing/messaging opt-in left unchecked');
      return ask('consent', 'Marketing, messaging or recording opt-in that cannot be declined here: Aplyvio never accepts these for you');
    }
    if (!required) return skip('consent', 'Optional declaration left unanswered');
    const covered = (kind === 'accuracy' && standing.certify_accuracy) || (kind === 'privacy' && standing.acknowledge_privacy);
    const source = `Your standing permission (${kind === 'accuracy' ? 'accuracy certification' : 'privacy acknowledgement'})`;
    if (covered) return fill('consent', field.kind === 'checkbox-group' && (field.options?.length ?? 0) === 1
      ? { policy: 'auto', kind: 'consent', value: true, source }
      // Yes/No or "I agree / I acknowledge" choices: only an affirmative option, never a guess among others.
      : { policy: 'auto', kind: 'pattern', value: 'Agree', patterns: [AFFIRMATIVE], source });
    return ask('consent', 'Required declaration not covered by your standing permissions: read the employer’s wording and decide');
  }

  // Voluntary self-identification.
  if (intent === 'eeo') {
    if (given) return fill('demographic', fromStudentAnswer(field, given.value, intent));
    if (standing.demographic_mode === 'decline') {
      const options = optionsOf(field);
      const decline = options.find(o => /decline|don.?t wish|do not wish|prefer not|not to (answer|disclose|self.?identify)/i.test(o));
      if (decline) return fill('demographic', { policy: 'auto', kind: 'text', value: decline, choices: [decline], source: 'Your standing choice: decline to self-identify' });
      return ask('demographic', 'No "decline to answer" option on this required question');
    }
    if (m.policy === 'auto') return fill('demographic', m);
    return ask('demographic', 'Voluntary self-identification is required here and you have no saved answer for it');
  }

  // Anything the student answered for this application wins (after the safety categories above).
  if (given) return fill(LEGAL_INTENTS.has(intent) ? 'legal' : 'student', fromStudentAnswer(field, given.value, intent));

  if (LEGAL_INTENTS.has(intent)) {
    if (m.policy === 'confirm' && standing.use_saved_legal_answers) return fill('legal', { ...m, policy: 'auto' });
    if (m.policy === 'auto') return fill('legal', m);
    return ask('legal', String(m.reason ?? 'Legal question: answer it once for this application'),
      m.policy === 'confirm' ? safeDisplay(m) : null);
  }
  if (intent === 'background') return ask('legal', 'Background or clearance question: Aplyvio never answers it for you');

  switch (m.policy) {
    case 'auto': return fill('saved', m);
    case 'skip': return skip('saved', String(m.reason ?? 'Not needed'));
    case 'confirm': return ask('confirm', String(m.reason ?? 'Confirm this answer for this application'), safeDisplay(m));
    case 'ai_draft': return field.kind === 'file' && intent === 'coverLetter'
      ? ask('file', 'This employer requires a cover letter. Write it here and Aplyvio attaches it as a PDF')
      : ask('essay', 'Written answer needed; Aplyvio never writes it for you without your approval');
    default: return ask(field.kind === 'file' ? 'file' : 'input', String(m.reason ?? 'No saved answer for this question'));
  }
}

function safeDisplay(m: Answer) { try { return String(displayOf(m)).slice(0, 500); } catch { return null; } }

/** Validate an answer from the In Progress tab against the question it answers. Returns the clean value or throws. */
export function cleanStudentAnswer(q: MissingQuestion, value: unknown): string | string[] | boolean {
  const fail = (code: string) => { throw Object.assign(new Error(code), { code }); };
  if (q.kind === 'consent') { if (typeof value !== 'boolean') fail('choose_an_answer'); return value as boolean; }
  if (q.kind === 'checkboxes') {
    if (!Array.isArray(value) || !value.every(v => typeof v === 'string' && q.options.includes(v))) fail('invalid_choice');
    const list = [...new Set(value as string[])]; if (q.required && !list.length) fail('required_question'); return list;
  }
  if (typeof value !== 'string' || !value.trim() || value.length > 12000) fail('choose_an_answer');
  const text = (value as string).trim();
  if (['select', 'radio', 'combobox'].includes(q.kind) && q.options.length && !q.options.includes(text)) {
    // "No." / "no" / "No, I have not" → the employer's own option, but only when exactly one option means the same.
    const i = chooseOption(q.options, text);
    if (i < 0) fail('invalid_choice');
    return q.options[i];
  }
  return text;
}
