'use client';
import { useEffect, useState } from 'react';
import { Volume2, Check, Keyboard, Mic } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { saveProfile, type Profile } from '@/lib/profile';
import { saveQuestionnaire, type QuestionnaireFields } from '@/lib/questionnaire';
import { remainingOnboardingQuestions, confirmedQuestionValue, GUIDED_QUESTION_COUNT, type GuidedQuestion } from '@/lib/onboarding-questions';
import { VoiceOnboarding } from './voice-onboarding';

function QuestionCard({question,readAloud,onReadAloud,onSkip}:{question:GuidedQuestion;readAloud:boolean;onReadAloud:()=>void;onSkip?:()=>void}){
  const session=useSession();const [answer,setAnswer]=useState<string|string[]|boolean>('');
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[typing,setTyping]=useState(!question.voiceField);
  useEffect(()=>{
    if(!readAloud||typeof window.speechSynthesis==='undefined')return;
    window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(question.prompt));
    return()=>window.speechSynthesis.cancel();
  },[question.prompt,readAloud]);
  const display=Array.isArray(answer)?answer.map(v=>question.options?.find(o=>o.value===v)?.label??v).join(', '):
    typeof answer==='boolean'?(answer?'Yes':'No'):answer==='decline'?'Prefer not to answer':question.options?.find(o=>o.value===answer)?.label??answer;
  async function confirm(){
    if(saving||!session.resumes.length)return;setError('');
    try{
      const declined=answer==='decline'&&question.declinable;
      const value=declined?null:confirmedQuestionValue(question,answer);
      setSaving(true);
      if(question.group==='profile'){
        const result=await saveProfile(session.userId,{[question.field]:value} as Partial<Profile>);
        if(result.error||!result.profile)throw Error('Your answer could not be saved. Please try again.');session.setProfile(result.profile);
      }else{
        const previous=session.questionnaire;
        const declinedQuestions=declined?[...new Set([...(previous?.declined_questions??[]),question.field])]:previous?.declined_questions??[];
        const patch={ [question.field]:value,...(declined?{declined_questions:declinedQuestions}:{}) };
        const result=await saveQuestionnaire(session.userId,patch as Partial<QuestionnaireFields>,previous);
        if(result.error||!result.questionnaire)throw Error('Your answer could not be saved. Please try again.');session.setQuestionnaire(result.questionnaire);
      }
    }catch(e){setError(e instanceof Error?e.message:'Your answer could not be saved.');}finally{setSaving(false);}
  }
  return <section className="rounded-3xl border border-brand-200 bg-white p-5 shadow-xs sm:p-8" aria-labelledby="guided-question-title">
    <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">Let’s fill in what your resume didn’t cover</p>
    <h2 id="guided-question-title" className="mt-3 text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">{question.prompt}</h2>
    <div className="mt-4 flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={()=>{if(typeof window.speechSynthesis==='undefined'){setError('Read-aloud is unavailable in this browser. The question is shown above.');return;}if(readAloud){window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(question.prompt));}else onReadAloud();}}><Volume2 className="size-4" aria-hidden="true"/>Hear the question</Button>
      {question.voiceField&&<Button type="button" variant="ghost" onClick={()=>setTyping(v=>!v)}>{typing?<Mic className="size-4"/>:<Keyboard className="size-4"/>}{typing?'Answer by voice':'Type instead'}</Button>}</div>
    {question.voiceField&&!typing&&<div className="mt-5"><VoiceOnboarding question={{field:question.voiceField,prompt:question.prompt}} onSaved={()=>{}} onAnswer={value=>{setAnswer(question.multiple?value.split(',').map(v=>v.trim()):value);setError('');}}/></div>}
    {(!question.voiceField||typing||display!=='')&&<div className="mt-5 space-y-3">
      {question.kind==='boolean'?<fieldset className="space-y-2" disabled={saving}><legend className="text-sm font-semibold text-navy-900">Choose your own answer</legend>
        {[{value:true,label:'Yes'},{value:false,label:'No'},...(question.declinable?[{value:'decline',label:'Prefer not to answer'}]:[])].map(o=><label key={String(o.value)} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm"><input type="radio" name="guided-answer" checked={answer===o.value} onChange={()=>setAnswer(o.value)} className="accent-brand-600"/>{o.label}</label>)}
        <p className="text-xs leading-5 text-slate-500">This answer comes directly from you. AI does not infer eligibility or make this choice.</p></fieldset>
      :question.kind==='choices'?<fieldset className="grid gap-2 sm:grid-cols-2" disabled={saving}><legend className="mb-2 text-sm font-semibold text-navy-900">Review your answer</legend>
        {question.options?.map(o=><label key={o.value} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm"><input type={question.multiple?'checkbox':'radio'} name="guided-answer" className="accent-brand-600" checked={Array.isArray(answer)?answer.includes(o.value):answer===o.value} onChange={e=>setAnswer(question.multiple?(e.target.checked?[...(Array.isArray(answer)?answer:[]),o.value]:(Array.isArray(answer)?answer:[]).filter(v=>v!==o.value)):o.value)}/>{o.label}</label>)}</fieldset>
      :<label className="block text-sm font-semibold text-navy-900" htmlFor="guided-answer">Review or correct your answer<input id="guided-answer" type={question.kind==='number'?'number':question.kind==='date'?'date':'text'} value={typeof answer==='string'?answer:''} disabled={saving} maxLength={2000} onChange={e=>setAnswer(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 font-normal outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"/></label>}
    </div>}
    <div className="mt-5 rounded-2xl bg-brand-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Your answer</p><p className="mt-1 break-words text-sm font-medium text-navy-900" aria-live="polite">{display||'Record an answer or choose “Type instead”.'}</p><p className="mt-2 text-xs leading-5 text-slate-500">Nothing is saved until you confirm. You can correct the answer first.</p></div>
    {error&&<Notice tone="error" className="mt-3">{error}</Notice>}
    <div className="mt-5 flex flex-wrap items-center gap-2"><Button type="button" loading={saving} disabled={saving||display===''} onClick={()=>void confirm()}><Check className="size-4" aria-hidden="true"/>Confirm my answer</Button>
      {onSkip&&<Button type="button" variant="ghost" disabled={saving} onClick={onSkip}>Skip for now</Button>}</div>
  </section>;
}
export function GuidedQuestions({showProgress=false}:{showProgress?:boolean}={}){const session=useSession();const[readAloud,setReadAloud]=useState(false);const[deferred,setDeferred]=useState<Set<string>>(new Set());const remaining=remainingOnboardingQuestions(session);const answered=GUIDED_QUESTION_COUNT-remaining.length;
  // 'Skip for now' moves a question to the end rather than dropping it, so nothing required is ever lost.
  const ordered=[...remaining.filter(q=>!deferred.has(q.field)),...remaining.filter(q=>deferred.has(q.field))];
  if(!session.resumes.length)return <Notice tone="info">Upload your resume before answering the remaining questions.</Notice>;
  if(!remaining.length)return <Notice tone="success">All required answers are confirmed. You can finish setup below.</Notice>;
  return <div className="space-y-4">
    {showProgress&&<div><div className="flex items-center justify-between text-xs font-semibold text-slate-500"><span>Question {answered+1} of {GUIDED_QUESTION_COUNT}</span><span>{remaining.length} left</span></div><div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500 transition-all" style={{width:`${Math.round((answered/GUIDED_QUESTION_COUNT)*100)}%`}}/></div></div>}
    <p role="status" className="text-sm text-slate-500">{remaining.length} remaining {remaining.length===1?'question':'questions'}. We skip answers already saved from your resume.</p>
    <QuestionCard key={ordered[0].field} question={ordered[0]} readAloud={readAloud} onReadAloud={()=>setReadAloud(true)} onSkip={ordered.length>1?()=>setDeferred(d=>new Set(d).add(ordered[0].field)):undefined}/></div>;
}
