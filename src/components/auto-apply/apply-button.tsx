'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CircleCheck, LoaderCircle, MonitorPlay, Send, Sparkles, TriangleAlert } from 'lucide-react';
import { buttonStyles } from '@/components/ui/button';
import type { Internship } from '@/lib/internships';
import { autoApplyEnabled, autofillSupported } from '@/lib/auto-apply-links';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { applyRequest, ApplyApiError, oneClickEnabled, useApplyAccess, STAGE_LABEL, WORKING_STATUSES, type ApplyRun } from '@/lib/one-click-apply';

/**
 * "Apply with Aplyvio". With one-click apply (private beta, approved accounts only) a single click authorizes Aplyvio
 * to complete AND submit this one employer application with the student's saved profile, selected résumé, saved
 * answers and standing declarations; the only possible interruption is a CAPTCHA. Otherwise (older beta flag) it opens
 * the review-first assisted workspace. Hidden when neither is switched on.
 */
export function ApplyWithApplyra({job,className}:{job:Internship;className?:string}){
  if(oneClickEnabled())return <OneClickApply job={job} className={className}/>;
  if(!autoApplyEnabled())return null;
  const assisted=autofillSupported(job.application_url);
  return <Link href={`/auto-apply?job=${encodeURIComponent(job.id)}`}
    title={assisted?'Review your saved answers and start an assisted application':'This employer form cannot be filled automatically yet: get your saved answers and the employer link'}
    className={buttonStyles({variant:'primary',size:'sm',className:`relative z-10 px-3 text-[12px] ${className??''}`})}>
    <Sparkles className="size-3.5" aria-hidden="true"/>Apply with Aplyvio
  </Link>;
}

const COLUMNS='id, internship_id, kind, provider, company, title, location, application_url, status, stage, progress, missing_questions, answers, resume_name, error_code, message, confirmation, submit_clicks, submitted_at, created_at, updated_at, finished_at';

function OneClickApply({job,className}:{job:Internship;className?:string}){
  const access=useApplyAccess();
  const [run,setRun]=useState<ApplyRun|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const allowed=access?.allowed===true && autofillSupported(job.application_url);
  // The latest application for this posting, so a second click is never offered while one is running or done.
  useEffect(()=>{
    if(!allowed)return;let active=true;
    supabase.from('application_runs').select(COLUMNS).eq('internship_id',job.id).order('created_at',{ascending:false}).limit(1).maybeSingle()
      .then(({data})=>{if(active&&data)setRun(data as ApplyRun);});
    return()=>{active=false;};
  },[allowed,job.id]);
  useEffect(()=>{
    if(!run||!WORKING_STATUSES.includes(run.status))return;
    const timer=setInterval(async()=>{const {data}=await supabase.from('application_runs').select(COLUMNS).eq('id',run.id).maybeSingle();if(data)setRun(data as ApplyRun);},3000);
    return()=>clearInterval(timer);
  },[run]);
  if(!allowed||access?.allowed!==true)return null;

  async function apply(){
    if(busy||access?.allowed!==true)return;
    setError(null);
    if(!access.ready){setError(!access.standing?'Turn on one-click authorization in In Progress first.':!access.resumes.length?'Upload a résumé first.':'Complete your essential profile details first.');return;}
    setBusy(true);
    try{const r=await applyRequest<{run:ApplyRun}>('/apply',{internshipId:job.id});setRun(r.run);}
    catch(e){
      const err=e instanceof ApplyApiError?e:new ApplyApiError('operation_failed');
      if(typeof err.extra.runId==='string'){const {data}=await supabase.from('application_runs').select(COLUMNS).eq('id',err.extra.runId).maybeSingle();if(data)setRun(data as ApplyRun);}
      else setError(err.message);
    }finally{setBusy(false);}
  }
  const wrap=cn('relative z-10 flex max-w-[16rem] flex-col items-start gap-1',className);
  const caption=(text:string,tone='text-slate-500')=><span className={cn('text-[10.5px] leading-4',tone)}>{text}</span>;
  if(run&&WORKING_STATUSES.includes(run.status)&&run.status!=='captcha_required')return <div className={wrap} role="status" aria-live="polite">
    <span className={buttonStyles({variant:'selected',size:'sm',className:'px-3 text-[12px]'})}><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true"/>Applying…</span>
    {caption(STAGE_LABEL[run.stage]??'Working on your application')}<Link href={`/in-progress?run=${run.id}`} className="text-[10.5px] font-medium text-brand-700 underline">Track in In Progress</Link></div>;
  if(run?.status==='captcha_required')return <div className={wrap}>
    <Link href={`/live-browser?run=${run.id}`} className={buttonStyles({variant:'primary',size:'sm',className:'px-3 text-[12px]'})}><MonitorPlay className="size-3.5" aria-hidden="true"/>Open Live Browser</Link>
    {caption('Complete the verification; Aplyvio then submits automatically.')}</div>;
  if(run?.status==='needs_attention')return <div className={wrap}>
    <Link href={`/in-progress?run=${run.id}`} className={buttonStyles({variant:'secondary',size:'sm',className:'px-3 text-[12px]'})}><TriangleAlert className="size-3.5 text-amber-600" aria-hidden="true"/>Needs attention</Link>
    {caption(run.missing_questions?.length?`${run.missing_questions.length} question${run.missing_questions.length===1?'':'s'} to answer in In Progress`:'See In Progress for details')}</div>;
  if(run?.status==='submitted')return <div className={wrap}>
    <Link href={`/in-progress?run=${run.id}`} className={buttonStyles({variant:'selected',size:'sm',className:'px-3 text-[12px]'})}><CircleCheck className="size-3.5" aria-hidden="true"/>Submitted</Link>
    {caption('The employer confirmed it received your application.')}</div>;
  if(run?.status==='submission_uncertain')return <div className={wrap}>
    <Link href={`/in-progress?run=${run.id}`} className={buttonStyles({variant:'secondary',size:'sm',className:'px-3 text-[12px]'})}>Submission uncertain</Link>
    {caption('Not resubmitted. Check your email for a confirmation.')}</div>;
  return <div className={wrap}>
    <button type="button" onClick={apply} disabled={busy} aria-describedby={`apply-note-${job.id}`}
      className={buttonStyles({variant:'primary',size:'sm',className:'px-3 text-[12px]'})}>
      {busy?<LoaderCircle className="size-3.5 animate-spin" aria-hidden="true"/>:<Send className="size-3.5" aria-hidden="true"/>}Apply with Aplyvio
    </button>
    <span id={`apply-note-${job.id}`} className="text-[10.5px] leading-4 text-slate-500">{access.employerSubmission==='enabled'
      ?<>Clicking authorizes Aplyvio to complete <strong className="font-semibold text-slate-600">and submit</strong> this application to {job.company} using your saved profile, résumé and approved answers.</>
      :<>Clicking lets Aplyvio fill this application to {job.company}; final submission is held during the private beta.</>}</span>
    {error&&<span role="alert" className="text-[10.5px] leading-4 text-red-700">{error} <Link href="/in-progress" className="font-medium underline">Open In Progress</Link></span>}
    {run&&['failed','cancelled'].includes(run.status)&&!error&&caption(`Last attempt ${run.status}: ${run.message??''}`.slice(0,140),'text-slate-400')}
  </div>;
}
