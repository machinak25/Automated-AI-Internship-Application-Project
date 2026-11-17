'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Clock3, LockKeyhole, MonitorPlay, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { Button, ButtonLink } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { betaEndpoint, betaRequest, BetaApiError, BETA_STATUS, type BetaSession } from '@/lib/auto-apply';
import { APPLICATION_ID, browserRemainingSeconds, canViewBrowser, returnToApplication, safeViewerUrl, sameViewerMetadata } from '@/lib/live-browser';

export function LiveBrowserWorkspace(){
  const {userId}=useSession(),query=useSearchParams(),id=query.get('session');
  // A change of account or requested application destroys all private viewer state immediately.
  return <LiveBrowserSession key={`${userId}:${id??'active'}`} requestedId={id}/>;
}

// The stream is provider-owned. Keep its DOM node independent of app heartbeats and clocks.
const ProviderViewer=memo(function ProviderViewer({url,onLoad,onError}:{url:string;onLoad:()=>void;onError:()=>void}){
  return <iframe src={url} title="Your interactive application browser" className="h-[68vh] min-h-[480px] w-full border-0" sandbox="allow-scripts allow-same-origin allow-forms" allow="autoplay; clipboard-write" referrerPolicy="no-referrer" onLoad={onLoad} onError={onError}/>;
});
const BrowserCountdown=memo(function BrowserCountdown({deadline,onExpire}:{deadline:number;onExpire:()=>void}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    const tick=setInterval(()=>setNow(Date.now()),1000);
    const expiry=setTimeout(onExpire,Math.max(0,deadline-Date.now()));
    return()=>{clearInterval(tick);clearTimeout(expiry);};
  },[deadline,onExpire]);
  const seconds=Math.max(0,Math.ceil((deadline-now)/1000));
  return <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600" aria-label="Browser time remaining"><Clock3 className="size-3.5"/>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>;
});
type Viewer={url:string;sessionId:string;browserId:string;revision:number};

function LiveBrowserSession({requestedId}:{requestedId:string|null}){
  const [application,setApplication]=useState<BetaSession|null>(null),[loading,setLoading]=useState(true);
  const [viewer,setViewer]=useState<Viewer|null>(null),[viewerLoaded,setViewerLoaded]=useState(false);
  const [error,setError]=useState(''),[takeover,setTakeover]=useState(false),[busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0),[checking,setChecking]=useState(false),[hidden,setHidden]=useState(()=>typeof document!=='undefined'&&document.hidden);
  const [expiredBrowser,setExpiredBrowser]=useState<string|null>(null);
  const epoch=useRef(0),acting=useRef(false),viewerRequested=useRef<string|null>(null);
  const consentScope=useRef<string|null>(null),viewerRef=useRef<Viewer|null>(null),applicationRef=useRef<BetaSession|null>(null);
  const cancelPending=useRef<()=>void>(()=>{}),reloadIntent=useRef<'check'|'reload'>('check');
  const configured=Boolean(betaEndpoint()),validId=requestedId===null||APPLICATION_ID.test(requestedId);
  const browserId=application?.browser?.id;
  const remaining=expiredBrowser===browserId?0:browserRemainingSeconds(application);
  const visible=Boolean(viewer && viewer.sessionId===application?.id && viewer.browserId===browserId && !error && remaining>0 && canViewBrowser(application));
  const suspended=checking||hidden;
  const ready=application?.status==='ready_for_review' && application.liveAvailable && application.browser?.connected && remaining>0;
  const message=(e:unknown)=>e instanceof BetaApiError?e.message:'The private viewer could not be opened. Retry to check your session.';
  const clearViewer=useCallback(()=>{viewerRef.current=null;viewerRequested.current=null;setViewer(null);setViewerLoaded(false);},[]);
  const expire=useCallback(()=>{++epoch.current;cancelPending.current();clearViewer();setExpiredBrowser(browserId??null);setChecking(false);},[browserId,clearViewer]);
  const viewerLoad=useCallback(()=>setViewerLoaded(true),[]);
  const viewerError=useCallback(()=>{++epoch.current;cancelPending.current();clearViewer();setChecking(false);setError('The private viewer could not connect. Check your existing session, or reload the viewer.');},[clearViewer]);

  useEffect(()=>{
    if(!configured||!validId)return;
    let active=true,timer:ReturnType<typeof setTimeout>,controller:AbortController|null=null,sequence=0;
    const version=++epoch.current;
    let forceViewerReload=reloadIntent.current==='reload';reloadIntent.current='check';
    const invalidate=()=>{++epoch.current;};
    const current=(ticket:number)=>active&&epoch.current===version&&ticket===sequence;
    cancelPending.current=()=>controller?.abort();
    async function refresh(force=false){
      if(!active||epoch.current!==version)return;
      if(acting.current){timer=setTimeout(()=>void refresh(),1000);return;}
      // A visibility return cancels any older heartbeat and rechecks access before input resumes.
      if(force)controller?.abort();
      const ticket=++sequence;clearTimeout(timer);controller=new AbortController();
      const options={signal:controller.signal,timeoutMs:8000};
      try{
        const result=requestedId?await betaRequest<BetaSession>(`/sessions/${requestedId}`,null,undefined,options)
          :(await betaRequest<{session:BetaSession|null}>('/sessions/active',null,undefined,options)).session;
        if(!current(ticket))return;
        const scope=result?`${result.id}:${result.browser?.id??'none'}`:null;
        if(consentScope.current!==scope){consentScope.current=scope;setTakeover(false);}
        applicationRef.current=result;
        setApplication(previous=>sameViewerMetadata(previous,result)?previous:result);setLoading(false);
        if(!canViewBrowser(result))clearViewer();
        else if(forceViewerReload||viewerRequested.current!==result?.browser?.id||!viewerRef.current){
          const response=await betaRequest<{url:string}>(`/sessions/${result!.id}/live`,null,{},options);
          if(!current(ticket))return;
          const url=safeViewerUrl(response.url);
          if(!url)throw new BetaApiError('live_view_unavailable');
          if(canViewBrowser(result)){
            const next={url,sessionId:result!.id,browserId:result!.browser!.id,revision:(viewerRef.current?.revision??0)+(forceViewerReload?1:0)};
            viewerRequested.current=next.browserId;viewerRef.current=next;setViewer(next);setViewerLoaded(false);
          }
          forceViewerReload=false;
        }
        if(current(ticket)){setChecking(false);timer=setTimeout(()=>void refresh(),5000);}
      }catch(e){
        if(!current(ticket))return;
        clearViewer();setChecking(false);setLoading(false);setError(message(e));
      }
    }
    const visibility=()=>{
      const isHidden=document.visibilityState==='hidden';setHidden(isHidden);
      if(!isHidden&&epoch.current===version){
        if(applicationRef.current?.browser&&browserRemainingSeconds(applicationRef.current)<=0){clearViewer();setExpiredBrowser(applicationRef.current.browser.id);}
        setChecking(true);void refresh(true);
      }
    };
    document.addEventListener('visibilitychange',visibility);
    void refresh();
    return()=>{active=false;invalidate();controller?.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);};
  },[configured,validId,requestedId,reload,clearViewer]);

  useEffect(()=>{
    if(!visible||viewerLoaded||suspended)return;
    const timer=setTimeout(()=>{++epoch.current;cancelPending.current();clearViewer();setError('The viewer did not finish loading. Check the existing session, or reload its viewer.');},20000);
    return()=>clearTimeout(timer);
  },[visible,viewerLoaded,suspended,clearViewer]);

  async function control(){
    if(!application||!takeover||!ready||acting.current)return;
    acting.current=true;setBusy(true);setError('');clearViewer();
    const version=++epoch.current;cancelPending.current();
    try{
      // This endpoint durably records the student's explicit consent before releasing controls.
      await betaRequest(`/sessions/${application.id}/manual-review`,null,{takeControl:true});
      if(epoch.current!==version)return;
      setTakeover(false);setReload(v=>v+1);
    }catch(e){if(epoch.current===version)setError(message(e));}
    finally{acting.current=false;if(epoch.current===version){setBusy(false);setChecking(false);}}
  }
  async function close(){
    if(!application||acting.current)return;
    acting.current=true;setBusy(true);clearViewer();setError('');
    const version=++epoch.current;cancelPending.current();
    try{
      const result=await betaRequest<BetaSession>(`/sessions/${application.id}/cancel`,null,{});
      if(epoch.current!==version)return;
      applicationRef.current=result;setApplication(result);
    }catch(e){if(epoch.current===version)setError(message(e));}
    finally{acting.current=false;if(epoch.current===version){setBusy(false);setChecking(false);}}
  }
  function retry(intent:'check'|'reload'='check'){if(busy)return;reloadIntent.current=intent;setChecking(true);setError('');setLoading(!application);setReload(v=>v+1);}
  const status=visible?(suspended?'Checking access':viewerLoaded?'Viewer loaded':'Connecting to viewer')
    :loading?'Checking session':error||application?.browser?.connected===false?'Disconnected':ready?'Awaiting your takeover'
    :application&&['ready_for_review','manual_review'].includes(application.status)&&remaining===0?'Session expired':BETA_STATUS[application?.status??'']??'No active browser';

  return <div className="mx-auto w-full max-w-6xl space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-[10px] font-medium text-brand-700"><LockKeyhole className="size-3"/>Your private workspace</p>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-navy-900">Live Browser</h1>
        <p className="mt-2 max-w-xl text-[13px] leading-6 text-slate-500">Your application browser, right here in Aplyvio. Review every answer and stay in control.</p></div>
      <ButtonLink href={returnToApplication(application)} variant="secondary" size="sm"><ArrowLeft className="size-4"/>Return to application</ButtonLink>
    </header>
    {error&&<Notice tone="error">{error}</Notice>}
    {!configured?<section className="rounded-xl border border-slate-200 bg-white p-8"><MonitorPlay className="mb-4 size-8 text-slate-400"/><h2 className="font-semibold">Live Browser is unavailable</h2><p className="mt-2 text-sm leading-6 text-slate-500">Browser access has not been enabled for this website. You can still explore internships and update your profile.</p></section>
      :!validId?<Notice tone="error">This application link is invalid. Open Live Browser from your own application.</Notice>
      :<section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs" aria-label="Private application browser">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0"><p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Active application</p><h2 className="mt-1 break-words text-sm font-semibold text-navy-900">{application?`${application.target.title} · ${application.target.company}`:'Your application will appear here'}</h2>
            {application?.browser&&<p className="mt-1 text-[11px] text-slate-400">Session {application.browser.id.slice(0,8)} · Existing browser</p>}</div>
          <div className="flex flex-wrap items-center gap-3"><span role="status" className="inline-flex items-center gap-2 text-xs font-medium text-slate-600"><span className={`size-1.5 rounded-full ${visible?'bg-brand-500':'bg-slate-400'}`}/>{status}</span>
            {application?.browser&&remaining>0&&<BrowserCountdown deadline={Math.min(Date.parse(application.browser.expiresAt),Date.parse(application.expiresAt))} onExpire={expire}/>}</div>
        </div>
        {visible?<div className="relative bg-slate-50">
          <div inert={suspended} style={{visibility:suspended?'hidden':'visible'}}>
            <ProviderViewer key={`${viewer!.browserId}:${viewer!.revision}`} url={viewer!.url} onLoad={viewerLoad} onError={viewerError}/>
          </div>
          {suspended&&<div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-sm text-slate-500" role="status">Verifying access to your existing browser…</div>}
        </div>:<div className="flex min-h-[380px] flex-col items-center justify-center px-5 py-12 text-center sm:px-10">
          <div className="mb-5 rounded-2xl border border-slate-100 bg-slate-50 p-4"><MonitorPlay className="size-7 text-slate-400"/></div>
          {loading&&!error?<><h3 className="text-base font-semibold">Checking your existing session</h3><p className="mt-2 text-sm text-slate-500">No new browser will be started.</p></>
            :ready&&!error?<div className="w-full max-w-lg"><h3 className="text-base font-semibold">Ready when you are</h3><p className="mt-2 text-sm leading-6 text-slate-500">Autofill is finished. Take control to review the form and complete any remaining questions. Only you decide whether to submit.</p>
              <label className="mt-6 flex items-start gap-3 rounded-lg border border-slate-200 p-4 text-left text-[13px] leading-6"><input type="checkbox" className="mt-1.5 accent-brand-600" checked={takeover} disabled={busy} onChange={e=>setTakeover(e.target.checked)}/>I want to take control of this browser. I will review the information and submit the application myself.</label>
              <Button className="mt-4" disabled={!takeover||busy} loading={busy} onClick={control}>Take control of browser</Button></div>
            :<><h3 className="text-base font-semibold">{error?'Your private viewer is disconnected':application?.browser?.connected===false?'Browser disconnected':application?remaining===0&&['ready_for_review','manual_review'].includes(application.status)?'This browser has expired':BETA_STATUS[application.status]??'Browser is not ready':'No active browser yet'}</h3>
              <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{error?'We have hidden the browser until your session can be checked again.':application?'Return to your application to see its current state. An expired or closed browser cannot be reopened here.':'Prepare an application first. When its browser is ready, you can review it here without leaving Aplyvio.'}</p></>}
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          <p className="flex items-center gap-2 text-[11px] text-slate-500"><ShieldCheck className="size-3.5 shrink-0"/>Private to your account · Controls expire automatically</p>
          <div className="flex flex-wrap gap-2"><Button variant="ghost" size="sm" disabled={busy||checking} onClick={()=>retry()}><RefreshCw className="size-3.5"/>Check connection</Button>
            {visible&&<Button variant="ghost" size="sm" disabled={busy||checking} onClick={()=>retry('reload')}>Reload viewer</Button>}
            {application&&!['completed','cancelled','expired'].includes(application.status)&&<Button variant="secondary" size="sm" disabled={busy} onClick={close}><X className="size-3.5"/>Close browser</Button>}</div>
        </div>
      </section>}
    <p className="max-w-3xl text-xs leading-6 text-slate-400">Aplyvio never submits for you. Existing sharing permissions and network restrictions continue to apply. Your private viewer link stays in this page and is never saved to your profile.</p>
  </div>;
}
