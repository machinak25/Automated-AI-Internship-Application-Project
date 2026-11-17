'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, FileText, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { Button, ButtonLink } from '@/components/ui/button';
import { Field, inputStyles } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { CompanyMark } from '@/components/internships/listing-parts';
import { AUTOFILL_PERMISSION_TEXT } from '@/lib/application-options';
import { formatBytes } from '@/lib/resumes';
import { liveBrowserHref } from '@/lib/live-browser';
import { supabase } from '@/lib/supabase';
import { autofillSupported } from '@/lib/auto-apply-links';
import { INTERNSHIP_ID } from '@/lib/internship-view';
import { EmployerFallback, FALLBACK_CODES } from './employer-fallback';
import { betaEndpoint, betaRequest, BetaApiError, BETA_BUSY, BETA_STATUS, type BetaPreparation, type BetaSession, type BetaQuestion, type BetaDraft } from '@/lib/auto-apply';

function Panel({title,detail,children}:{title:string;detail?:string;children:ReactNode}){
  return <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7"><h2 className="text-lg font-bold tracking-tight text-navy-900">{title}</h2>{detail&&<p className="mt-1 text-sm leading-6 text-slate-500">{detail}</p>}<div className="mt-5 space-y-4">{children}</div></section>;
}
type AnswerValue=string|string[]|boolean|null;
function CoverLetterEditor({initialText,disabled,onApprove,onReject}:{initialText:string;disabled:boolean;onApprove:(text:string)=>void;onReject:()=>void}){
  const [text,setText]=useState(initialText);
  return <div><label htmlFor="cover-preview" className="text-sm font-semibold">Editable preview — edits need approval</label><textarea id="cover-preview" className={inputStyles({className:'mt-2 min-h-72 py-3'})} value={text} maxLength={12000} disabled={disabled} onChange={e=>setText(e.target.value)}/><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" disabled={disabled||!text.trim()} onClick={()=>onApprove(text)}>Approve this letter</Button><Button variant="ghost" size="sm" disabled={disabled} onClick={onReject}>Reject letter</Button></div></div>;
}
function QuestionEditor({question,draft,answer,onSave,onGenerate,onReject,disabled,allowAi}:{question:BetaQuestion;draft?:BetaDraft;
  answer?:{value:AnswerValue;approvedAt:string}|null;onSave:(value:AnswerValue)=>void;onGenerate:()=>void;onReject:()=>void;disabled:boolean;allowAi:boolean}){
  const [value,setValue]=useState<AnswerValue>(answer?.value??draft?.text??(question.kind==='checkbox-group'&&question.options.length>1?[]:''));
  const id=`question-${question.id}`;
  const options=question.options.filter(o=>o && !/^(choose|please select|select\b|--)/i.test(o));
  return <fieldset className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4" disabled={disabled}>
    <legend className="max-w-full px-1 text-[13px] font-semibold text-navy-900">{question.wording} <span className="font-normal text-slate-400">{question.required?'(required)':'(optional)'}</span></legend>
    {question.policy==='ai_draft' && <p className="mb-3 text-xs leading-5 text-slate-500">AI suggestions stay out of the employer form until you approve the exact text.</p>}
    {question.policy==='ai_draft' && <div className="mb-3 flex flex-wrap gap-2"><Button type="button" size="sm" variant="secondary" disabled={!allowAi} onClick={onGenerate}><Sparkles className="size-3.5"/> {draft?'Regenerate draft':'Generate a draft'}</Button>{draft&&<Button type="button" size="sm" variant="ghost" onClick={onReject}>Reject draft</Button>}</div>}
    {draft?.status==='needs_student_input' && <Notice tone="info">More verified information is needed. {draft.missingInformation.join(' ')}</Notice>}
    {question.kind==='checkbox-group' && question.options.length===1 ? <select id={id} aria-label={question.wording} className={inputStyles({className:'h-11'})} value={value===true?'yes':value===false?'no':''} onChange={e=>setValue(e.target.value==='yes'?true:e.target.value==='no'?false:'')}>
      <option value="">Choose your answer</option><option value="yes">Yes</option><option value="no">No</option></select>
      :question.kind==='checkbox-group'?<div className="space-y-2">{options.map(o=><label key={o} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={Array.isArray(value)&&value.includes(o)} onChange={e=>setValue(e.target.checked?[...(Array.isArray(value)?value:[]),o]:(Array.isArray(value)?value:[]).filter(v=>v!==o))}/>{o}</label>)}</div>
      :['select','radio-group'].includes(question.kind)?<select id={id} aria-label={question.wording} className={inputStyles({className:'h-11'})} value={typeof value==='string'?value:''} onChange={e=>setValue(e.target.value)}><option value="">Choose your answer</option>{options.map(o=><option key={o}>{o}</option>)}</select>
      :<textarea id={id} aria-label={question.wording} className={inputStyles({className:'min-h-28 py-3'})} maxLength={12000} value={typeof value==='string'?value:''} onChange={e=>setValue(e.target.value)}/>}
    <div className="mt-3 flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="secondary" onClick={()=>onSave(value)} disabled={value===''||value===null}>Approve this answer</Button>
      {!question.required&&<Button type="button" size="sm" variant="ghost" onClick={()=>onSave(null)}>Skip this question</Button>}
      {answer?.approvedAt&&<span className="inline-flex items-center gap-1 text-xs text-brand-700"><Check className="size-3.5"/>{answer.value===null?'Skipped':'Approved for this application'}</span>}</div>
  </fieldset>;
}
export function AutoApplyWorkspace(){
  const query=useSearchParams(),{userId}=useSession();
  const jobId=query.get('job'),sessionId=query.get('session');
  const [access,setAccess]=useState<string|null>(null),[gate,setGate]=useState<string|null>(null);
  const [preparation,setPreparation]=useState<BetaPreparation|null>(null),[application,setApplication]=useState<BetaSession|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[allowAi,setAllowAi]=useState(false),[useResumeAi,setUseResumeAi]=useState(false);
  const [style,setStyle]=useState('professional'),[sharing,setSharing]=useState(false);
  const [job,setJob]=useState<{company:string;title:string;application_url:string;board_id:string}|null>(null),[jobMissing,setJobMissing]=useState(false),[errorCode,setErrorCode]=useState('');
  const supported=job?autofillSupported(job.application_url):null;
  const configured=Boolean(betaEndpoint()),working=busy||BETA_BUSY.includes(application?.status??'');
  const lockedBrowser=['ready_for_review','manual_review'].includes(application?.status??'');
  function problem(e:unknown){setErrorCode(e instanceof BetaApiError?e.code:'');setError(e instanceof BetaApiError?e.message:'This step could not be completed. Nothing was submitted.');if(e instanceof BetaApiError&&['beta_access_expired','beta_not_approved','email_verification_required'].includes(e.code)){setAccess(null);setGate(e.code);}}
  useEffect(()=>{
    if(!configured)return;let active=true;
    // Access is decided by the backend for this signed-in account (verified email + approved tester).
    betaRequest<{allowed:boolean;reason?:string}>('/beta/access',null).then(result=>{
      if(!active)return;if(result.allowed===true){setGate(null);setAccess('approved');}else setGate(result.reason??'beta_not_approved');
    }).catch(e=>{if(active)setGate(e instanceof BetaApiError?e.code:'beta_unavailable');});return()=>{active=false;};
  },[configured,userId]);
  // Identify the employer's application page straight away, so the student sees what is being started.
  useEffect(()=>{
    if(!jobId||!INTERNSHIP_ID.test(jobId))return;
    let active=true;
    supabase.from('internships').select('company,title,application_url,board_id').eq('id',jobId).maybeSingle().then(({data,error})=>{
      if(!active)return;if(error||!data)setJobMissing(true);else setJob(data);
    });return()=>{active=false;};
  },[jobId]);
  useEffect(()=>{
    // Skip the backend only for a form already known to be unsupported; otherwise the backend's own target checks decide.
    if(!access||!jobId||supported===false)return;
    let active=true;
    (async()=>{
      try{
        const own=await betaRequest<BetaPreparation>('/preparation',access);
        if(!active)return;
        const app=sessionId?await betaRequest<BetaSession>(`/sessions/${sessionId}`,access):await betaRequest<BetaSession>('/sessions',access,{internshipId:jobId});
        if(!active)return;setPreparation(own);setApplication(app);
        const u=new URL(window.location.href);u.searchParams.set('session',app.id);window.history.replaceState(null,'',u.pathname+u.search);
      }catch(e){if(active)problem(e);}
    })();return()=>{active=false;};
  },[access,jobId,sessionId,userId,supported]);
  useEffect(()=>{
    if(!access||!application||!BETA_BUSY.includes(application.status))return;
    let active=true;const id=application.id;
    const timer=setInterval(async()=>{try{const next=await betaRequest<BetaSession>(`/sessions/${id}`,access);if(active)setApplication(next);}catch(e){if(active)problem(e);}},1800);
    return()=>{active=false;clearInterval(timer);};
  },[access,application]); // status changes stop the poll
  async function action(name:string,body:unknown={}){
    if(!application)return;setBusy(true);setError('');setSharing(false);
    try{const next=await betaRequest<BetaSession>(`/sessions/${application.id}/${name}`,access,body);setApplication(next);return next;}catch(e){problem(e);}finally{setBusy(false);}
  }
  async function uploadCover(file:File|undefined){
    if(!file)return;
    if(file.size>5*1024*1024||!file.size||!/\.(pdf|docx)$/i.test(file.name)){setError('Choose a PDF or DOCX cover letter up to 5 MB.');return;}
    const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    await action('cover-upload',{name:file.name,mimeType:file.name.toLowerCase().endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',base64:btoa(binary)});
  }
  const selected=preparation?.resumes.find(r=>r.id===application?.selectedResumeId);
  const decisions=application?.questions.filter(q=>q.policy!=='auto'&&q.kind!=='file'&&q.intent!=='coverLetter')??[];
  const protectedResumeRequired=application?.questions.some(q=>q.intent==='resume'&&q.required)??false;
  return <div className="mx-auto w-full max-w-6xl space-y-5">
    <ButtonLink href="/internships" variant="ghost" size="sm"><ArrowLeft className="size-4"/>Back to internships</ButtonLink>
    <header className="flex flex-wrap items-start justify-between gap-4"><div>{configured&&<p className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-[10px] font-medium text-brand-700"><LockKeyhole className="size-3"/>Private beta</p>}<h1 className="text-2xl font-semibold tracking-[-0.035em] text-navy-900">Prepare your application</h1><p className="mt-2 max-w-xl text-[13px] leading-6 text-slate-500">Review your information and approve each decision. You stay in control of the final submission.</p></div><ShieldCheck className="hidden size-6 text-slate-400 sm:block"/></header>
    {job&&<p role="status" className="rounded-2xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm text-navy-900"><Sparkles className="mr-1.5 inline size-4 text-brand-700" aria-hidden="true"/>Starting an Aplyvio-assisted application for <strong>{job.title}</strong> at <strong>{job.company}</strong>.</p>}
    {jobMissing&&<Notice tone="error">This internship is no longer available. Choose another one from Explore.</Notice>}
    {/* A hand-off case is explained once, by the fallback panel, rather than as an alarming error banner too. */}
    {error&&!(errorCode&&FALLBACK_CODES.has(errorCode))&&<Notice tone="error">{error}</Notice>}
    {errorCode&&FALLBACK_CODES.has(errorCode)&&!gate&&<EmployerFallback job={job} reason={errorCode}/>}
    {!configured?<EmployerFallback job={job} reason="not_configured"/>
      :supported===false?<EmployerFallback job={job} reason="unsupported"/>
      :!jobId?<Notice tone="info">Choose an internship and select “Apply with Aplyvio” to start.</Notice>
      :!access?<div className="mx-auto max-w-2xl"><Panel title="Private beta access" detail="Auto-Apply is limited to testers the Aplyvio team has approved. Access is checked securely for your signed-in account.">{gate?<Notice tone="info">{new BetaApiError(gate).message}</Notice>:<p role="status" className="text-sm text-slate-500">Checking your access…</p>}<ButtonLink href="/internships" variant="secondary">Keep browsing internships</ButtonLink></Panel>{gate&&<div className="mt-5"><EmployerFallback job={job} reason={gate}/></div>}</div>
      :!application||!preparation?<p role="status" className="py-10 text-center text-sm text-slate-500">Loading your saved information…</p>
      :<><section className="rounded-3xl border border-brand-200 bg-brand-50/50 p-5 sm:p-7"><div className="flex items-start gap-4"><CompanyMark company={application.target.company} boardId={application.target.boardId} className="size-14 shrink-0 rounded-2xl"/><div className="min-w-0"><p className="text-sm font-semibold text-slate-500">{application.target.company}</p><h2 className="mt-1 break-words text-xl font-bold tracking-tight text-navy-900">{application.target.title}</h2><p className="mt-1 text-sm text-slate-500">{application.target.location}</p><a className="mt-2 block break-all text-xs underline" href={application.target.url} target="_blank" rel="noopener noreferrer">{application.target.url}</a></div></div><p role="status" aria-live="polite" className="mt-5 flex items-center gap-2 text-sm font-semibold text-brand-700"><span className={`size-2 rounded-full bg-brand-500 ${working?'animate-pulse':''}`}/>{BETA_STATUS[application.status]??'Preparing your application'}</p>{application.error&&<p className="mt-2 text-sm text-red-700">{new BetaApiError(application.error).message}</p>}</section>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]"><div className="space-y-6">
        <Panel title="1. Choose your résumé" detail="Only files saved to your own Aplyvio account are shown. Nothing goes to the employer yet."><label className="block text-sm font-semibold" htmlFor="beta-resume">Résumé for {application.target.company}</label><select id="beta-resume" className={inputStyles({className:'h-12'})} disabled={working||lockedBrowser} value={application.selectedResumeId??''} onChange={e=>action('options',{resumeId:e.target.value||null,coverMode:application.cover.mode})}><option value="" disabled={protectedResumeRequired}>Apply without a résumé{protectedResumeRequired?' — employer requires one':''}</option>{preparation.resumes.map(r=><option key={r.id} value={r.id}>{r.label||r.fileName}{r.isDefault?' · Primary':''} · {formatBytes(r.size)}</option>)}</select>
          {selected&&<p className="flex items-center gap-2 text-xs text-slate-500"><FileText className="size-4"/>{selected.fileName} · {formatBytes(selected.size)}</p>}<ButtonLink href="/profile?tab=resumes" variant="ghost" size="sm">Manage your résumés and profile</ButtonLink></Panel>
        <Panel title="2. Review the employer’s questions" detail="First, we inspect the public form without entering or sending your profile, résumé or answers."><Button variant="secondary" loading={application.status==='inspecting'} disabled={working||lockedBrowser} onClick={()=>action('inspect')}>{application.questions.length?'Inspect the form again':'Find application questions'}</Button>
          {application.questions.length>0&&<><p className="text-sm text-slate-500">{application.questions.length} questions found. {application.questions.filter(q=>q.policy==='auto').length} can use saved factual information. Review the remaining questions below.</p>
            <label className="flex items-start gap-3 rounded-xl bg-brand-50 p-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={allowAi} disabled={working||lockedBrowser} onChange={e=>setAllowAi(e.target.checked)}/>Allow Luna to use relevant saved facts and this job description when I request a draft. Drafts need my approval.</label>
            <label className="flex items-start gap-3 text-xs leading-5 text-slate-500"><input type="checkbox" checked={useResumeAi} disabled={working||lockedBrowser||!selected} onChange={e=>setUseResumeAi(e.target.checked)}/>Also send my selected résumé to OpenAI for evidence-based writing suggestions. These will not overwrite my profile.</label>
            <label className="block text-sm font-semibold">Writing style<select aria-label="Writing style" value={style} disabled={working||lockedBrowser} className={inputStyles({className:'mt-2 h-11'})} onChange={e=>setStyle(e.target.value)}><option value="professional">Professional / concise</option><option value="personable">Enthusiastic / personable</option></select></label>
            {decisions.map(q=><QuestionEditor key={`${q.id}-${application.answers[q.id]?.approvedAt??''}-${application.drafts[q.id]?.text??''}`} question={q} draft={application.drafts[q.id]} answer={application.answers[q.id]} disabled={working||lockedBrowser} allowAi={allowAi}
              onSave={value=>action('answer',{questionId:q.id,value})} onGenerate={()=>action('draft',{questionId:q.id,style,allowAi,useResume:useResumeAi})} onReject={()=>action('reject-draft',{questionId:q.id})}/>)}
            {decisions.length===0&&<Notice tone="info">No additional written decisions were found on this form.</Notice>}</>}
        </Panel>
        <Panel title="3. Would you like a cover letter?" detail="We never generate or attach one automatically."><select aria-label="Cover letter choice" value={application.cover.mode} disabled={working||lockedBrowser} className={inputStyles({className:'h-12'})} onChange={e=>action('options',{resumeId:application.selectedResumeId,coverMode:e.target.value})}><option value="skip">No, skip the cover letter</option><option value="ai">Yes, generate one using AI</option><option value="existing">I already have a cover letter</option></select>
          {application.questions.some(q=>q.intent==='coverLetter'&&q.required)&&<Notice tone="info">This employer requires a cover letter. You must provide and approve one before autofill.</Notice>}
          {application.cover.mode==='existing'&&<><Field id="cover-file" label="Upload your cover letter" type="file" accept=".pdf,.docx" disabled={working||lockedBrowser} hint="PDF or DOCX, up to 5 MB. Kept temporarily in backend memory for this application only." onChange={e=>uploadCover(e.target.files?.[0])}/>{application.cover.fileName&&<p className="text-xs text-brand-700">Selected and approved: {application.cover.fileName}</p>}</>}
          {application.cover.mode==='ai'&&<><Button variant="secondary" disabled={!allowAi||working||lockedBrowser} onClick={()=>action('draft',{questionId:'cover',style,allowAi,useResume:useResumeAi})}><Sparkles className="size-4"/>{application.drafts.cover?'Regenerate letter':'Generate letter'}</Button>
            {application.drafts.cover?.missingInformation.map((s,i)=><p key={i} className="text-sm text-slate-500">{s}</p>)}
            {application.drafts.cover?.text&&<CoverLetterEditor key={application.drafts.cover.text} initialText={application.cover.text??application.drafts.cover.text} disabled={working||lockedBrowser} onApprove={text=>action('cover-approve',{text})} onReject={()=>action('reject-draft',{questionId:'cover'})}/>}
            {application.cover.approvedAt&&<p className="text-xs font-semibold text-brand-700">Cover letter approved for this application.</p>}</>}
        </Panel>
        <Panel title="4. Authorize sharing" detail="This permission applies only to this application, the selected file version and your approved answers."><Notice tone="info">{AUTOFILL_PERMISSION_TEXT}</Notice><p className="break-words text-sm"><strong>Destination:</strong> {application.target.company}<br/><strong>Résumé:</strong> {selected?.fileName??'None selected'}</p>
          {application.questions.some(q=>q.policy==='auto'&&q.autoAnswer)&&<div data-auto-answers><p className="text-sm font-semibold text-navy-900">Saved answers Aplyvio will enter for you</p><p className="mt-1 text-xs leading-5 text-slate-500">These come from your profile. To change one, update your profile and inspect the form again.</p><ul className="mt-2 divide-y divide-slate-100 text-sm">{application.questions.filter(q=>q.policy==='auto'&&q.autoAnswer).map(q=><li key={q.id} className="py-2"><span className="block text-xs text-slate-500">{q.wording}</span><span className="block break-words font-medium text-navy-900">{q.autoAnswer}</span></li>)}</ul></div>}
          <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={sharing} disabled={working||lockedBrowser} onChange={e=>setSharing(e.target.checked)}/>I authorize sharing my saved information, selected résumé and approved answers with this employer. I understand information may be sent or uploaded immediately, before I submit.</label>
          <div className="flex flex-wrap gap-3"><Button disabled={!sharing||working||lockedBrowser||!application.questions.length} onClick={()=>action('authorize',{accept:true,version:'autofill-transmit-v1',revision:application.revision})}>Authorize this application</Button><Button disabled={working||application.status!=='authorized'} onClick={()=>action('fill')}>Start approved autofill</Button></div>
          {application.permission&&<p className="text-xs text-brand-700">Sharing authorized for this application. Permission expires after 15 minutes; changing answers or files clears it.</p>}
        </Panel>
        {(application.rows.length>0||lockedBrowser)&&<Panel title="5. Your final review" detail="Aplyvio has not submitted your application. Check the employer form, handle any CAPTCHA or login, and submit it yourself."><ul className="divide-y divide-slate-100">{application.rows.map((r,i)=><li key={i} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="min-w-0 flex-1">{r.question}{r.requiredUnanswered&&<strong className="ml-2 text-red-600">Required answer missing</strong>}{r.upload?.message&&<span className="mt-1 block text-xs text-red-700">{r.upload.message}</span>}</span><span className="text-xs font-semibold text-slate-500">{r.upload?.status==='uploaded_confirmed'?'Upload confirmed':r.upload?.status==='attached_pending_submit'?'Attached; not sent yet':r.status.replaceAll('_',' ')}</span></li>)}</ul>
          {lockedBrowser&&<ButtonLink href={liveBrowserHref(application.id)}>Open Live Browser</ButtonLink>}
          <p className="text-xs leading-5 text-slate-500">Review and take control inside Aplyvio. Your private browser stays in your workspace.</p>
          <Button variant="secondary" disabled={busy} onClick={()=>{action('complete');}}>I’m finished — close browser</Button>
        </Panel>}
      </div><aside className="space-y-5 lg:sticky lg:top-6"><Panel title="Your saved information"><dl className="space-y-3 text-sm">{[['Name',preparation.profile.fullName],['School',preparation.profile.school],['Major',preparation.profile.major],['Graduation',preparation.profile.graduationYear]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 break-words font-medium">{value||'Not saved yet'}</dd></div>)}</dl><ButtonLink href="/profile" variant="secondary" size="sm">Update profile</ButtonLink></Panel>
        <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-5 text-xs leading-6 text-slate-500"><p className="font-bold text-brand-700">You stay in control.</p><p>Legal, consent and demographic decisions are yours. AI drafts are never entered before approval. Every browser is isolated and closes after a short timeout.</p><p className="mt-3">Luna calls: {application.usage.calls}<br/>Estimated Luna cost: ${application.usage.estimatedUsd.toFixed(5)}</p><p>Cloud browser usage is charged separately.</p></div>
        <Button variant="ghost" disabled={busy||['completed','cancelled'].includes(application.status)} onClick={()=>{action('cancel');}}>Cancel and stop browser</Button>
      </aside></div></>}
  </div>;
}
