// EXPECTED coverage: what the matcher + option picker would do for each real question, without a
// browser. (Tested coverage comes from the browser fixture tests.)
import { matchQuestion, displayOf } from '../question-matcher.mjs';
import { pickIndex, NeedsStudent, STATUS_BY_POLICY } from '../engine.mjs';
import { bestSchool } from '../school-match.mjs';
import { ctxFor } from '../run-form.mjs';
import { questionKey } from '../../../../src/lib/answer-matching.ts';
import { TARGETS } from './real-form-questions.mjs';

export function expectedOutcome(question, student, session) {
  const target = TARGETS[question.provider];
  const field = { kind: question.kind, label: question.label, group: question.group, name: question.name || '', context: question.context,
    options: question.options, placeholder: question.placeholder || '', required: question.required, inputType: question.kind === 'text' ? 'text' : undefined };
  const a = matchQuestion(field, student, ctxFor(target, session));
  if (a.policy !== 'auto') return { status: STATUS_BY_POLICY[a.policy], proposal: a.policy === 'confirm' ? displayOf(a) : undefined, reason: a.reason, source: a.source };
  const done = answer => ({ status: a.review ? 'filled_review' : 'filled', answer, source: a.source });
  const options = question.options ?? question.menuOptions;
  if (!options || ['text', 'textarea', 'file'].includes(question.kind)) return done(question.kind === 'file' ? 'résumé PDF' : displayOf(a));
  if (question.kind === 'checkbox-group' && options.length === 1 && ['boolean', 'consent'].includes(a.kind)) return done(a.value ? 'checked' : 'left unchecked');
  try {
    if (a.kind === 'school') { const m = bestSchool(options, a.value); return m.index < 0 ? { status: 'failed' } : { ...done(options[m.index]), status: m.match === 'other' ? 'filled_review' : 'filled' }; }
    if (a.kind === 'list' && question.kind === 'checkbox-group') return done(options.filter(o => a.value.some(v => o.toLowerCase().startsWith(v.toLowerCase()))).join(', '));
    const { index } = pickIndex(options, a);
    return index < 0 ? { status: 'failed', reason: `no option matches "${displayOf(a)}"` } : done(options[index]);
  } catch (error) {
    if (error instanceof NeedsStudent) return { status: error.status, proposal: error.proposal, reason: error.message };
    throw error;
  }
}

/** Scenario B: the student has worked through the per-application checklist for each form. */
export function completedSession(provider) {
  const target = TARGETS[provider];
  const decide = (label, decision) => [questionKey(label, target.company), { decision, decidedAt: '2026-11-14T00:00:00Z' }];
  const now = '2026-11-14T00:00:00Z';
  const byProvider = {
    greenhouse: {
      confirmations: { 'exportControl:US': { answer: 'us_citizen', confirmedAt: now }, 'onsite:sanfrancisco': { answer: true, confirmedAt: now } },
      consentDecisions: Object.fromEntries([decide('Select YES to receive quick text messages from Astranis regarding interview scheduling, status updates, and logistics for this role. (Message frequency varies. Standard text rates apply. Opt out anytime by replying STOP.) *', 'no')]),
    },
    lever: {
      confirmations: { 'workAuthorization:FR': { answer: false, confirmedAt: now }, 'sponsorship:FR': { answer: true, confirmedAt: now }, howHeard: { answer: 'Other', confirmedAt: now } },
      consentDecisions: Object.fromEntries([
        decide('As part of our interview process, we may use AI notetakers to transcribe conversations for accuracy and efficiency. Please see our candidate privacy policy for more information on how we process your data. Your decision to opt in or out of this tooling will not impact your candidacy. ✱', 'no'),
        decide('Palantir Technologies has my consent to contact me about future job opportunities.', 'no')]),
    },
    ashby: { confirmations: {}, consentDecisions: {} },
  };
  return { autofillPermissionAt: now, discoverySource: 'applyra', shareDisclosures: true, ...byProvider[provider] };
}
