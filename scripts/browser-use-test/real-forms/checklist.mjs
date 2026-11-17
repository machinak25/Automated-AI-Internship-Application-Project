// Structured review checklist for one application: what Applyra filled, and what the student must do.
const ACTION = {
  needs_decision: 'Decide Yes or No (Applyra never chooses consents or opt-ins for you)',
  needs_confirmation: 'Confirm the proposed answer for this application',
  needs_input: 'Answer this question',
  needs_ai_draft: 'Write an answer, or ask Applyra to draft one from your story for you to edit',
  awaiting_approval: 'Review the AI draft, edit it if needed, and approve it before Applyra enters it',
  needs_authorization: 'Authorize sharing your résumé with this employer, or attach it yourself',
  not_auto_answered: 'Answer this yourself if you want to (voluntary)',
  failed: 'Fill this field yourself (autofill could not)',
  cleared: 'Re-enter this answer (the employer form removed the autofilled value)',
  filled_review: 'Check the autofilled answer',
};
const ORDER = ['cleared', 'failed', 'needs_authorization', 'needs_decision', 'needs_confirmation', 'awaiting_approval', 'needs_input', 'needs_ai_draft', 'not_auto_answered', 'filled_review'];
const ANSWERED = ['filled', 'filled_review'];

export function buildChecklist({ form, rows, blockedTraffic = [], submitted = false, generatedAt = new Date().toISOString() }) {
  const count = status => rows.filter(r => r.status === status).length;
  const items = rows.filter(r => ACTION[r.status] && (r.required || r.status !== 'not_auto_answered'))
    .sort((a, b) => Number(b.required) - Number(a.required) || ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    .map(r => ({ question: r.question, required: Boolean(r.required), status: r.status, action: ACTION[r.status], reason: r.reason,
      ...(r.proposedAnswer !== undefined && { proposedAnswer: r.proposedAnswer }), ...(r.value !== undefined && { currentAnswer: r.value }),
      ...(r.source && { savedIn: r.source }),
      ...(r.aiDraft && { aiDraft: { requires_student_approval: true, status: r.aiDraft.status, draft: r.aiDraft.draft,
        supportingFacts: r.aiDraft.supportingFacts, missingInformation: r.aiDraft.missingInformation,
        requirementsNotSupported: r.aiDraft.requirementsNotSupported, warnings: r.aiDraft.grounding?.warnings ?? [] } }) }));
  return {
    form, generatedAt, submitted,
    counts: {
      questions: rows.filter(r => r.status !== 'skipped').length,
      answeredFromApplyra: rows.filter(r => ANSWERED.includes(r.status)).length,
      answeredButCheck: count('filled_review'),
      answeredWithStudentDecision: rows.filter(r => ANSWERED.includes(r.status) && (r.decidedByStudent || r.confirmedForThisApplication)).length,
      awaitingDecision: count('needs_decision'),
      awaitingConfirmation: count('needs_confirmation'),
      needsStudentInput: count('needs_input'),
      aiDraftCandidates: count('needs_ai_draft'),
      aiDraftsAwaitingApproval: count('awaiting_approval'),
      notAutoAnswered: count('not_auto_answered'),
      failedOrCleared: count('failed') + count('cleared'),
      requiredStillUnanswered: rows.filter(r => r.requiredUnanswered).length,
    },
    requiredStillUnanswered: rows.filter(r => r.requiredUnanswered).map(r => r.question),
    answered: rows.filter(r => ANSWERED.includes(r.status)).map(r => ({ question: r.question, answer: r.value, savedIn: r.source, ...(r.note && { note: r.note }) })),
    reviewItems: items,
    blockedTraffic: [...new Set(blockedTraffic)],
  };
}
