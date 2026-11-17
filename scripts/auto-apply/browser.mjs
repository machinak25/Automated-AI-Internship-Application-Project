import { chromium } from 'playwright-core';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';
import { installGuard } from '../browser-use-test/real-forms/guard.mjs';
import { inventoryInPage, autofillPage } from '../browser-use-test/real-forms/engine.mjs';
import { attachResume } from '../browser-use-test/real-forms/resume-upload.mjs';
import { textPdf } from '../browser-use-test/autofill/text-pdf.mjs';
import { resumeShareFor } from '../application/resume-store.mjs';
import { ctxFor } from '../browser-use-test/real-forms/run-form.mjs';
import { resolveForSession, safeRows } from './questions.mjs';
import { inApplicationScope, questionIdentity, requireThat, sha256, BetaError } from './security.mjs';

// Only public ATS/assets hosts. Custom employer URLs are deliberately unsupported
// in this first beta, avoiding arbitrary URL fetching and private-network access.
// Upload/storage destinations are explicit host names, never name-prefix wildcards.
const PROVIDER_SITES={greenhouse:/(^|\.)greenhouse\.io$/,lever:/(^|\.)lever\.co$/,ashby:/(^|\.)ashbyhq\.com$/};
const PROVIDER_STORAGE={greenhouse:[/^grnhse-prod-jben-us-east-1\.s3\.amazonaws\.com$/],lever:[],ashby:[]};
const SUPPORT_HOSTS=[/^fonts\.(googleapis|gstatic)\.com$/, /^(www\.)?(google|gstatic|recaptcha)\.com$/,
  /^challenges\.cloudflare\.com$/, /^(newassets|js|api)\.hcaptcha\.com$/];
// Bound capture work instead of depending on an unspecified provider screen default.
// This is a supported creation setting, not a stream codec/FPS override.
export const REVIEW_VIEWPORT=Object.freeze({width:1280,height:800});
export function allowedHost(hostname,target,extraHosts=[]) {
  const site=PROVIDER_SITES[target.provider];
  return Boolean(site?.test(hostname)) || (PROVIDER_STORAGE[target.provider]??[]).some(re=>re.test(hostname))
    || SUPPORT_HOSTS.some(re=>re.test(hostname)) || extraHosts.includes(hostname);
}
/**
 * The single request policy for EVERY page in the browser context (tabs, popups, redirects).
 * options: { upload, manual, extraHosts } (a boolean is accepted as { upload } for older callers).
 * manual=true means the student explicitly took control: top-level navigation may then move within
 * the employer's ATS site (confirmation pages), but never to any other site.
 */
export function allowedPageRequest(req,target,options=false) {
  const {upload=false,manual=false,extraHosts=[]}=typeof options==='object'&&options?options:{upload:options===true};
  let u; try { u=new URL(req.url()); } catch { return false; }
  if (u.protocol!=='https:' || u.port || u.username || u.password) return false;
  if (!allowedHost(u.hostname,target,extraHosts)) return false;
  let topLevel=false;
  try { topLevel=req.isNavigationRequest() && req.frame()===req.frame().page().mainFrame(); } catch { return false; }
  if (topLevel) return manual ? Boolean(PROVIDER_SITES[target.provider]?.test(u.hostname)) : inApplicationScope(u.href,target);
  if (manual) return true;
  // More conservative than the prototype's POST heuristic: only explicit queries.
  if (!['GET','HEAD','OPTIONS'].includes(req.method()) && u.pathname.startsWith('/api/non-user-graphql')) {
    try {
      const ops=[JSON.parse(req.postData()??'null')].flat();
      if (!ops.every(o=>o && typeof o.query==='string' &&
        ((/^\s*query\b/.test(o.query) && !/\bmutation\b/.test(o.query)) ||
          (upload && /^\s*mutation\b/.test(o.query) && /^(ApiCreateFileUploadHandle|CreateFileUploadHandle|ResumeUploadHandle)$/.test(o.operationName??''))))) return false;
    } catch { return false; }
  }
  return true;
}
// Runs in every document of every tab (context-level). Blocks form submission until the student
// has explicitly taken control. The flag is only ever raised by takeControl(); the order of init
// scripts is not guaranteed, so this script never lowers a flag that is already true.
// This is a courtesy layer; the network guard is the enforcement.
function submitGuardScript() {
  if (window.__applyraManualReview!==true) window.__applyraManualReview=false;
  if (window.__applyraSubmitGuard) return; window.__applyraSubmitGuard=true;
  document.addEventListener('submit',e=>{if(window.__applyraManualReview!==true)e.preventDefault();},true);
  const original=HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit=function(){if(window.__applyraManualReview===true)original.call(this);};
  const request=HTMLFormElement.prototype.requestSubmit;
  HTMLFormElement.prototype.requestSubmit=function(...args){if(window.__applyraManualReview===true)request.apply(this,args);};
}
/**
 * pilot (optional): the controlled-pilot boundary. When set, this driver can ONLY ever load the
 * controlled synthetic form, served from this process by request routing:
 *   { origin, path, html, marker, uploadPath, maxUploadBytes, maxCreates, createRequest }
 * - at most `maxCreates` browser-create requests for the life of the process (no retries, ever);
 * - one browser is reused from inspection through fill and takeover;
 * - the provider-visible browser context is used, so the live viewer shows the page being controlled;
 * - only GET <path> and one authorized file POST to <uploadPath> on <origin> are ever allowed,
 *   before AND after takeover; WebSockets and extra tabs are always closed; submission stays blocked.
 */
export async function browserDriver({ apiKey, cloud: injectedCloud, connect = url=>chromium.connectOverCDP(url,{timeout:25000}), fixture = null,
  setTimer=setTimeout,clearTimer=clearTimeout,extraUploadHosts={greenhouse:[],lever:[],ashby:[]},pilot=null }={}) {
  const cloud=injectedCloud??await browserUse({apiKey,quiet:true});
  const active=new Map();
  let creates=0;
  // The controlled form and its upload responder, answered from this process (never the network).
  const pilotResponder=h=>({origin:pilot.origin,async fetch(path,req){
    if(req.method()==='GET' && path===pilot.path)return{status:200,contentType:'text/html; charset=utf-8',body:pilot.html};
    if(req.method()==='POST' && path===pilot.uploadPath && h.expectedFile) {
      try{
        const form=await new Response(req.postDataBuffer(),{headers:{'Content-Type':req.headers()['content-type']??''}}).formData();
        const parts=[...form.entries()],part=form.get('file');
        requireThat(parts.length===1 && part && typeof part!=='string','unexpected_upload');
        const bytes=Buffer.from(await part.arrayBuffer());
        const ok=part.name===h.expectedFile.name && part.type===h.expectedFile.mimeType && bytes.length===h.expectedFile.size
          && bytes.length<=pilot.maxUploadBytes && sha256(bytes)===h.expectedFile.sha256;
        bytes.fill(0); // verified and discarded: only a hash-only receipt is kept
        requireThat(ok,'unexpected_upload');
        h.uploads.push({bytes:h.expectedFile.size,sha256:h.expectedFile.sha256});
        return{status:200,contentType:'application/json',body:JSON.stringify({ok:true,sha256:h.expectedFile.sha256})};
      }catch{return{status:400,contentType:'application/json',body:JSON.stringify({ok:false})};}
    }
    return{status:404,contentType:'text/plain',body:''};
  }});
  const pilotAllows=(req,h)=>{
    let u;try{u=new URL(req.url());}catch{return false;}
    return u.origin===pilot.origin && !u.search && !u.hash && ((req.method()==='GET' && u.pathname===pilot.path)
      || (req.method()==='POST' && u.pathname===pilot.uploadPath && Boolean(h.share.bytes) && Boolean(h.expectedFile)));
  };
  async function close(handle) {
    if (!handle || handle.closing) return handle?.closing;
    handle.closing=(async()=>{
      clearTimer(handle.timer);
      // PATCH stop even if CDP is broken. Retrying STOP never creates a browser.
      for (let i=0;i<3;i++) {
        try { await cloud.api('PATCH',`/browsers/${handle.cloud.id}`,{action:'stop'}); } catch { /* sanitized by caller */ }
        const cost=await cloud.finalCost(handle.cloud).catch(()=>null);
        if (cost?.status==='stopped') {
          handle.stopped=true;
          handle.cost={browserUsd:Number(cost.browserCost??0),proxyUsd:Number(cost.proxyCost??0),totalUsd:Number(cost.total??0)};
          break;
        }
      }
      try { await Promise.race([handle.browser?.close().catch(()=>{}),new Promise(r=>setTimeout(r,1500))]); } catch { /* no private logs */ }
      active.delete(handle.sessionId);
      requireThat(handle.stopped,'browser_cleanup_pending',503);
      return handle.cost;
    })();
    return handle.closing;
  }
  async function open(target,{sessionId,onCloud,onTimeout,minutes=8}) {
    const h={sessionId,target,stopped:false,uploads:[],expectedFile:null};
    try {
      if(pilot) {
        // Only the controlled form, and only a fixed number of browser-create requests for the whole
        // process. The attempt is counted BEFORE the request, so an ambiguous failure is never retried.
        requireThat(target.provider==='pilot_fixture' && target.url===pilot.origin+pilot.path,'pilot_fixture_only',403);
        requireThat(creates<pilot.maxCreates,'pilot_browser_limit_reached',409);
        minutes=pilot.createRequest.timeout;
      }
      creates++;
      // Never retry browser creation after an ambiguous network error.
      h.cloud=await cloud.start({browserScreenWidth:REVIEW_VIEWPORT.width,browserScreenHeight:REVIEW_VIEWPORT.height,allowResizing:false,
        ...(pilot?{...pilot.createRequest}:{timeout:minutes,proxyCountryCode:null,profileId:null,enableRecording:false,solveCaptchas:false,
          metadata:{applyraSession:sessionId}})});
      requireThat(h.cloud?.id && h.cloud?.cdpUrl,'browser_unavailable',503);
      active.set(sessionId,h);
      await onCloud(h.cloud.id);
      h.expiresAt=Date.now()+(minutes*60-10)*1000;
      const providerDeadline=Date.parse(h.cloud.timeoutAt);
      if(Number.isFinite(providerDeadline))h.expiresAt=Math.min(h.expiresAt,providerDeadline-1000);
      // The lease is released only once the provider confirms the browser stopped. If that cannot be
      // confirmed, the caller is told so and keeps the lease and browser id for a later retry.
      h.timer=setTimer(()=>close(h).then(()=>onTimeout?.(true),()=>onTimeout?.(false)).catch(()=>{}),Math.max(0,h.expiresAt-Date.now()));
      h.browser=await connect(h.cloud.cdpUrl);
      // Pilot: use the provider's own (visible) browser context so the live viewer shows this page.
      h.context=(pilot && h.browser.contexts()[0]) || await h.browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:REVIEW_VIEWPORT,deviceScaleFactor:1});
      h.context.setDefaultTimeout(8000);
      const extraHosts=extraUploadHosts[target.provider]??[];
      h.share={origin:new URL(target.url).origin,provider:target.provider,bytes:null,extraUploadOrigins:extraHosts.map(host=>`https://${host}`)};
      // ONE guard on the whole browser context: it covers every tab, popup, frame and redirect,
      // before and after the student takes control. Nothing in this browser is ever unguarded.
      if(pilot) {
        // Permanent fixture-only policy: never released, not even after takeover.
        await installGuard(h.context,[],pilotResponder(h),{share:h.share,allowed:[],allowRequest:req=>pilotAllows(req,h)});
        await h.context.routeWebSocket(/.*/,ws=>ws.close());
      } else {
        await installGuard(h.context,[],fixture,{share:h.share,allowed:[],release:()=>h.manual===true,
          allowRequest:fixture?null:req=>allowedPageRequest(req,target,{upload:Boolean(h.share.bytes),manual:h.manual===true,extraHosts})});
        // WebSockets are not covered by request routing: closed until takeover, then allowed hosts only.
        await h.context.routeWebSocket(/.*/,ws=>{
          let host='';try{host=new URL(ws.url()).hostname;}catch{/* closed below */}
          if(h.manual===true && (fixture || allowedHost(host,target,extraHosts)))ws.connectToServer();else ws.close();
        });
      }
      // No automated form submission, including implicit Enter/requestSubmit, in any tab or after any navigation.
      await h.context.addInitScript(submitGuardScript);
      // Until the student takes control there is exactly one tab: any other page is closed at once.
      // In the pilot that stays true after takeover as well.
      h.context.on('page',page=>{if(h.page && page!==h.page && (pilot || h.manual!==true))page.close().catch(()=>{});});
      if(pilot) {
        // Reuse the tab the provider already shows; close any others before anything is loaded.
        const [first,...rest]=h.context.pages();
        for(const page of rest)await page.close().catch(()=>{});
        h.page=first??await h.context.newPage();
      } else h.page=await h.context.newPage();
      const response=await h.page.goto(target.url,{waitUntil:'domcontentloaded',timeout:35000});
      requireThat(!response || response.ok(),'employer_unavailable',502);
      await h.page.locator('input, select, textarea').first().waitFor({timeout:12000}).catch(()=>{});
      if(pilot) {
        requireThat(h.page.url()===target.url,'employer_redirect_changed',409);
        requireThat(await h.page.locator('#pilot-marker').textContent().catch(()=>null)===pilot.marker,'pilot_form_not_verified',409);
      }
      requireThat(fixture || pilot || inApplicationScope(h.page.url(),target),'employer_redirect_changed',409);
      const title=await h.page.title();
      requireThat(!/access denied|attention required|verify you are human|just a moment/i.test(title),'employer_needs_manual_attention',409);
      return h;
    } catch (error) {
      if (h.cloud?.id) await close(h).catch(()=>{});
      throw error instanceof BetaError?error:new BetaError('browser_operation_failed',502);
    }
  }
  return {
    /** Ownership is checked by the service. Never includes CDP or viewer credentials. */
    sessionInfo(id) {
      const h=active.get(id);
      if(!h || h.stopped || h.closing || !Number.isFinite(h.expiresAt) || h.expiresAt<=Date.now())return null;
      // Some vendor viewer routes accept session identifiers. Do not expose a raw cloud id
      // before consent: the UI needs only a stable, opaque reference to bind its frame.
      return {id:sha256(`live-browser:${id}:${h.cloud.id}`).slice(0,24),expiresAt:new Date(h.expiresAt).toISOString(),connected:h.browser?.isConnected()===true};
    },
    /**
     * keepOpen (always true in the pilot): the SAME browser stays open, guarded and leased, while the
     * student reviews the questions, and is reused by fill(). Otherwise the scan browser is stopped.
     */
    async inspect(target,{keepOpen=false,...options}) {
      requireThat(!active.get(options.sessionId)?.manual,'student_controls_browser',409);
      const keep=keepOpen || Boolean(pilot);
      let h,done=false;
      try {
        h=await open(target,{...options,minutes:keep?8:3});
        const fields=await h.page.evaluate(inventoryInPage);
        requireThat(fields.length>0 && fields.length<=150,'no_supported_form',409);
        h.inspected=true;done=true;
        return {fields,landedUrl:h.page.url(),kept:keep,expiresAt:h.expiresAt};
      } finally { if(h && !(keep && done)) await close(h); }
    },
    async fill(state,{data,resume,coverFile,onStage,isCancelled,...options}) {
      let h;
      try {
        requireThat(!active.get(options.sessionId)?.manual,'student_controls_browser',409);
        // Reuse the browser kept open since inspection: no second browser is created.
        const kept=active.get(options.sessionId);
        if(kept && kept.inspected && !kept.stopped && !kept.closing && !kept.manual && kept.target.url===state.target.url)h=kept;
        else {
          requireThat(!pilot,'browser_review_expired',410); // the pilot never opens a replacement browser
          h=await open(state.target,options);
        }
        h.expectedFile=resume?{name:resume.name,mimeType:resume.mimeType,size:resume.buffer.length,sha256:resume.sha256}:null;
        const fields=await h.page.evaluate(inventoryInPage);
        const approvedIds=JSON.stringify(state.questions.map(q=>q.id));
        requireThat(JSON.stringify(fields.map(questionIdentity))===approvedIds,'employer_questions_changed',409);
        requireThat(!await isCancelled(),'application_cancelled',409);
        const localSession={autofillPermissionAt:state.permission.at,resumeShareAuthorizedAt:state.permission.at,
          authorizedOrigin:new URL(state.target.url).origin};
        const resumeShare=resume?resumeShareFor(localSession,resume):null;
        if(resume)h.share.bytes=resume.buffer;
        await onStage('filling');
        const run=await autofillPage(h.page,{data,ctx:{...ctxFor(state.target),resumeShare},
          resume:resume?.buffer,resumeName:resume?.name,resumeSha:resume?.sha256,resumeMimeType:resume?.mimeType,
          resolveAnswer:resolveForSession(state,data),beforeField:async()=>{
            requireThat(!await isCancelled(),'application_cancelled',409);
            requireThat(state.permission.expiresAt>Date.now(),'authorization_expired',403);
            // Re-check live wording/options/order before every entry: a prior
            // answer can reveal or reorder conditional questions. Never use
            // stale option indices to answer a legal or consent question.
            const current=await h.page.evaluate(inventoryInPage);
            requireThat(JSON.stringify(current.map(questionIdentity))===approvedIds,'employer_questions_changed',409);
          }});
        // Cover letter files go through the SAME byte + HTTP verification as résumés.
        for(const q of state.questions.filter(q=>q.intent==='coverLetter' && q.kind==='file')) {
          if(!state.cover?.approvedAt || state.cover.mode==='skip')continue;
          const file=coverFile??(()=>{const buffer=textPdf({title:'Approved cover letter',text:state.cover.text});
            return{buffer,name:'Cover-Letter.pdf',mimeType:'application/pdf',sha256:sha256(buffer)};})();
          h.share.bytes=file.buffer;
          const result=await attachResume(h.page,h.page.locator(`[data-applyra-af="${q.field.af[0]}"]`),{
            file,share:{origin:new URL(state.target.url).origin,fileName:file.name,sha256:file.sha256}});
          const row=run.rows.find(r=>r.intent==='coverLetter' && r.kind==='file');
          if(row){row.status=['uploaded_confirmed','attached_pending_submit'].includes(result.status)?'filled':'failed';row.upload={status:result.status};row.requiredUnanswered=row.status!=='filled';}
        }
        h.share.bytes=null;
        await onStage('verifying');
        requireThat(!await isCancelled(),'application_cancelled',409);
        const finalFields=await h.page.evaluate(inventoryInPage);
        const knownIds=new Set(state.questions.map(q=>q.id));
        for(const f of finalFields.filter(f=>!knownIds.has(questionIdentity(f))))run.rows.push({
          question:f.label||f.name||'New employer question',required:f.required,status:'needs_input',
          requiredUnanswered:Boolean(f.required),intent:'new_question',
        });
        h.review=true;h.expectedFile=null;
        return {rows:safeRows(run.rows),liveAvailable:Boolean(h.cloud.liveUrl),expiresAt:h.expiresAt,uploads:h.uploads.length};
      } catch(error) {
        if(h)await close(h).catch(()=>{});
        throw error instanceof BetaError?error:new BetaError('browser_operation_failed',502);
      } finally { if(resume?.buffer)resume.buffer.fill(0); }
    },
    /** Browser-control credential. Only exists after the student's explicit takeover. Never logged or stored. */
    async reviewUrl(id) {
      const h=active.get(id);requireThat(h?.review && !h.stopped && !h.closing && h.expiresAt>Date.now() && h.browser?.isConnected(),'browser_review_expired',410);
      requireThat(h.manual===true,'explicit_manual_review_required',409);
      const value=h.cloud.liveUrl;
      let url;try{url=new URL(value);}catch{/* fail closed below */}
      requireThat(url?.protocol==='https:' && url.hostname==='live.browser-use.com' && !url.port && !url.username && !url.password && (url.pathname!=='/'||url.search.length>1),'live_view_unavailable',409);
      return value;
    },
    async manualReview(id) {
      const h=active.get(id);requireThat(h?.review && !h.stopped && !h.closing && h.expiresAt>Date.now() && h.browser?.isConnected(),'browser_review_expired',410);
      if(h.manual)return; // No repeated page evaluations once the student owns input.
      // Automation is finished. Only an explicit student action lets the student submit personally.
      // The guard is NOT removed: it switches to the takeover policy (employer ATS site and its
      // support hosts only), for every tab and across reloads, redirects and new pages.
      // Controlled pilot: nothing is released at all. The student can look and type, but submission
      // and every request outside the controlled form stay blocked.
      if(!pilot) {
        await h.context.addInitScript(()=>{window.__applyraManualReview=true;});
        for(const page of h.context.pages())for(const frame of page.frames())
          await frame.evaluate(()=>{window.__applyraManualReview=true;}).catch(()=>{});
      }
      h.manual=true;
    },
    async stop(id) {return close(active.get(id));},
    async stopOrphan(cloudId) {
      await cloud.api('PATCH',`/browsers/${cloudId}`,{action:'stop'});
      const result=await cloud.finalCost({id:cloudId});requireThat(result.status==='stopped','browser_cleanup_pending',503);
    },
    async shutdown(){await Promise.allSettled([...active.values()].map(close));},
    activeCount:()=>active.size,
    /** True while this process holds an open, unexpired browser for the attempt. */
    isOpen:id=>{const h=active.get(id);return Boolean(h && !h.stopped && !h.closing);},
    createRequests:()=>creates,
    pilotOnly:Boolean(pilot),
  };
}
