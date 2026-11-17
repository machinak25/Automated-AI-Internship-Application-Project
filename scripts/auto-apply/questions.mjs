import { matchQuestion, questionText, displayOf } from '../browser-use-test/real-forms/question-matcher.mjs';
import { aiAllowed } from '../browser-use-test/real-forms/ai-drafter.mjs';
import { ctxFor } from '../browser-use-test/real-forms/run-form.mjs';
import { questionIdentity, requireThat } from './security.mjs';

/** The exact saved answer Applyra would enter for an automatic question, as shown to the student. */
export function autoAnswerText(field,answer) {
  if (answer.policy!=='auto' || field.kind==='file' || answer.value===undefined) return null;
  try { return String(displayOf(answer)).slice(0,2000); } catch { return null; }
}

export function describeQuestions(inventory,data,target) {
  const ctx = ctxFor(target);
  return inventory.slice(0,150).map(field => {
    const answer = matchQuestion(field,data,ctx);
    const wording = questionText(field).replace(/\s+/g,' ').slice(0,2000);
    const policy = answer.policy === 'ai_draft' && !aiAllowed(wording) ? 'input' : answer.policy;
    const autoAnswer = policy==='auto' ? autoAnswerText(field,answer) : null;
    // A saved answer that cannot be shown to the student is not entered automatically.
    const shown = policy==='auto' && field.kind!=='file' && autoAnswer===null ? 'input' : policy;
    return { id:questionIdentity(field),wording,kind:field.kind,required:Boolean(field.required),options:field.options??[],
      policy:shown,intent:answer.intent,draftKind:answer.draftKind??'essay',autoAnswer,field };
  });
}
export function studentAnswer(question,value) {
  requireThat(question && question.kind !== 'file' && question.policy !== 'auto', 'invalid_question');
  if (value === null) { requireThat(!question.required,'required_question'); return null; }
  if (question.kind === 'checkbox-group' && question.options.length === 1) {
    requireThat(typeof value === 'boolean','choose_an_answer'); return value;
  }
  if (question.kind === 'checkbox-group') {
    requireThat(Array.isArray(value) && value.length <= question.options.length && value.every(v=>question.options.includes(v)), 'invalid_choice');
    requireThat(!question.required || value.length>0,'required_question'); return [...new Set(value)];
  }
  requireThat(typeof value === 'string' && value.trim().length > 0 && value.length <= 12000,'choose_an_answer');
  if (['select','radio-group'].includes(question.kind)) {
    requireThat(question.options.includes(value) && !/^(choose|please select|select\b|--)/i.test(value),'invalid_choice');
  }
  return value;
}
export function resolveForSession(state,data) {
  return field => {
    const id=questionIdentity(field), q=state.questions.find(q=>q.id===id);
    requireThat(q,'employer_questions_changed',409);
    const decision=state.answers[id];
    if (decision?.approvedAt) {
      if (decision.value===null) return { intent:q.intent,policy:'skip',reason:'Student skipped this optional question' };
      const value=studentAnswer(q,decision.value);
      return { intent:q.intent,policy:'auto',source:'Student approved for this application',
        kind:typeof value==='boolean'?'boolean':Array.isArray(value)?'list':'text',value,
        ...(typeof value==='string'?{choices:[value]}:{}) };
    }
    if (q.intent==='resume' && !state.permission.resumeId) return { intent:'resume',policy:'skip',reason:'Student chose no résumé' };
    if (q.intent==='coverLetter') {
      if (q.kind!=='file' && state.cover?.approvedAt && state.cover.text) return {
        intent:'coverLetter',policy:'auto',kind:'text',value:state.cover.text,source:'Approved cover letter for this application',
      };
      // Cover letters are handled by the worker's verified original-file path.
      return { intent:'coverLetter',policy:'skip',reason:'Cover letter handled separately after approval' };
    }
    const answer=matchQuestion(field,data,ctxFor(state.target));
    // Never auto-answer a decision merely because an older saved answer exists.
    if (q.policy!=='auto') return { intent:q.intent,policy:'input',reason:'Needs an explicit application-specific answer or approval' };
    // Enter only the exact saved answer the student was shown before authorizing.
    if (field.kind!=='file') requireThat(autoAnswerText(field,answer)===q.autoAnswer && q.autoAnswer!==null,'profile_changed_review_again',409);
    return answer;
  };
}
export function verifyPreparation(state) {
  const resumeRequired=state.questions.some(q=>q.intent==='resume' && q.required);
  requireThat(!resumeRequired || state.selectedResumeId,'resume_required');
  for (const q of state.questions) {
    if (!q.required || q.policy==='auto' || q.intent==='resume') continue;
    if (q.intent==='coverLetter') {
      requireThat(state.cover?.mode!=='skip' && state.cover?.approvedAt,'cover_letter_required'); continue;
    }
    requireThat(state.answers[q.id]?.approvedAt && state.answers[q.id].value!==null,'required_answers_missing');
  }
  if (state.cover?.mode==='ai' || state.cover?.mode==='existing') requireThat(state.cover.approvedAt,'cover_letter_not_approved');
}
const UPLOAD_MESSAGES={rejected_type:'The employer does not accept this file type. Choose a supported file.',
  upload_failed:'The employer upload failed. A displayed filename is not confirmation.',
  attach_failed:'The file did not remain attached.',not_authorized:'File-sharing authorization is missing or no longer matches.'};
export const safeRows = rows => rows.map(r=>({ question:r.question,required:Boolean(r.required),status:r.status,intent:r.intent,
  requiredUnanswered:r.upload?.status==='uploaded_confirmed'?false:Boolean(r.requiredUnanswered),
  upload:r.upload?{status:r.upload.status,message:UPLOAD_MESSAGES[r.upload.status]??null}:undefined }));
