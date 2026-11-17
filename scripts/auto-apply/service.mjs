import { randomUUID } from 'node:crypto';
import { sha256, requireThat, targetFromListing, BetaError } from './security.mjs';
import { preparation, profileVersion, authorizedResume, writingFacts } from './applicant.mjs';
import { describeQuestions, studentAnswer, verifyPreparation } from './questions.mjs';
import { verifyResumeBytes } from '../application/resume-store.mjs';
import { draftAnswer } from '../browser-use-test/real-forms/ai-drafter.mjs';
import { textPdf } from '../browser-use-test/autofill/text-pdf.mjs';
import { extractResume } from '../../supabase/functions/resume-prefill/extract.ts';
import { parseWithModel } from '../../supabase/functions/resume-prefill/model.ts';
import { estimateLunaCostUsd } from '../../supabase/functions/_shared/openai-model.ts';

const BUSY=new Set(['inspecting','generating','opening','filling','verifying','ready_for_review','manual_review']);
const safeFailure=e=>e instanceof BetaError?e.code:'operation_failed';
// Versions of the consent wording the student agreed to (stored with each durable record).
export const CONSENT={ai:'ai-draft-processing-v1',sharing:'autofill-transmit-v1',control:'browser-control-v1'};
const RECOVERY_MS=4*60000; // longer than any un-leased working step (an AI draft is bounded at ~155 s)
const approvalDigest=s=>sha256(JSON.stringify([s.answers,s.cover,s.questions.map(q=>[q.id,q.autoAnswer??null])]));
const publicResume=r=>({id:r.id,fileName:r.file_name,size:r.file_size,mimeType:r.mime_type,isDefault:r.is_default,label:r.label});
export function publicSession(row) {
  const s=row.state;
  return {id:row.id,revision:row.revision,status:s.status,error:s.error??null,target:s.target,selectedResumeId:s.selectedResumeId,
    questions:s.questions.map(({field,...q})=>{void field;return q;}),answers:s.answers,drafts:s.drafts,cover:s.cover,
    permission:s.permission?{at:s.permission.at,expiresAt:s.permission.expiresAt,resumeId:s.permission.resumeId,
      resumeSha:s.permission.resumeSha,version:s.permission.version}:null,rows:s.rows??[],usage:s.usage,
    liveAvailable:s.liveAvailable===true,browserCost:s.browserCost??null,expiresAt:row.expires_at};
}
export function betaService({store,authenticate,userClient,driver,luna,apiKey,enabled=false,allowLive=false,clock=Date.now,log=()=>{}}) {
  const workerId=randomUUID(), jobs=new Map(), files=new Map(), parsedResumes=new Map(), held=new Map();
  let shuttingDown=false;
  const limit=async(key,n,seconds)=>requireThat(await store.limit(key,n,seconds),'rate_limit_exceeded',429);
  const owned=(user,id)=>store.get(id,user.id);
  const sessionView=row=>({...publicSession(row),browser:driver.sessionInfo?.(row.id)??null});
  const data=user=>preparation(userClient(user),user.id);
  const mutable=row=>requireThat(!BUSY.has(row.state.status),'application_busy',409);
  async function identity(jwt) {
    requireThat(enabled && !shuttingDown,'beta_unavailable',503);
    requireThat(typeof jwt==='string' && jwt.length<10000,'sign_in_required',401);
    const user=await authenticate(jwt);
    requireThat(user?.id && user.is_anonymous!==true,'sign_in_required',401);
    // JWT is kept only in this request / bounded worker job, never in session state.
    return {...user,jwt};
  }
  // Beta access is ALWAYS an explicit server-side decision: a verified e-mail address and an
  // unexpired, unrevoked allowlist entry for this exact user. There is no shared password and
  // no configuration that opens the beta to every account.
  async function gate(user) {
    if(!(user.email_confirmed_at??user.confirmed_at))return 'email_verification_required';
    const decision=await store.access(user.id);
    return decision==='allowed'?null:decision==='email_unverified'?'email_verification_required'
      :decision==='expired'?'beta_access_expired':'beta_not_approved';
  }
  async function protect(jwt) {
    const user=await identity(jwt);
    const reason=await gate(user);
    requireThat(!reason,reason??'beta_not_approved',403);
    await limit(`api:${user.id}`,120,60);
    return user;
  }
  /** Durable, append-only consent record. Callers treat a failed write as "no consent". */
  const consent=(user,row,event,version,scope)=>store.record({user_id:user.id,attempt_id:row.id,event,consent_version:version,
    employer_name:String(row.state.target.company??'').slice(0,200),application_url:row.state.target.url,
    authorized_origin:new URL(row.state.target.url).origin,internship_id:row.state.target.internshipId??null,scope});
  async function update(user,id,fn) {
    for(let i=0;i<3;i++) {
      const row=await owned(user,id);
      if(['cancelled','completed','expired'].includes(row.state.status))return row;
      try{return await store.save(row,fn(structuredClone(row.state)));}
      catch(e){if(e.code!=='application_changed_reload'||i===2)throw e;}
    }
  }
  async function browserBudget(user,id) {
    requireThat(allowLive || driver.testOnly===true,'live_employer_access_disabled',503);
    // Capacity first: a refused claim (busy / at capacity) consumes no quota at all.
    requireThat(await store.claim(user.id,id,workerId,490),'browser_capacity_busy',409);
    // Then all three quotas together: either every counter moves or none does.
    let reserved=false;
    try{reserved=await store.reserve([[`browser:application:${id}`,4,86400],[`browser:user:${user.id}`,6,86400],['browser:global',20,86400]]);}
    finally{if(!reserved)await store.release(user.id,id,workerId).catch(()=>{});}
    requireThat(reserved,'rate_limit_exceeded',429);
  }
  async function launch(user,row,kind,run) {
    requireThat(!jobs.has(row.id),'application_busy',409);
    await browserBudget(user,row.id);
    try {row=await store.save(row,{...row.state,status:kind,error:null,permission:kind==='inspecting'?null:row.state.permission});}
    catch(e){await store.release(user.id,row.id,workerId);throw e;}
    const job={cancelled:false}; jobs.set(row.id,job);
    job.promise=(async()=>{
      let keepLease=false;
      const onCloud=async cloudId=>{await store.cloud(user.id,row.id,workerId,cloudId);requireThat(!job.cancelled,'application_cancelled',409);};
      const onTimeout=async()=>{
        job.cancelled=true;held.delete(row.id);
        await update(user,row.id,s=>({...s,status:'expired',permission:null,liveAvailable:false,error:'browser_review_expired'})).catch(()=>{});
        await store.release(user.id,row.id,workerId).catch(()=>{});
      };
      try {
        keepLease=await run(row,{job,onCloud,onTimeout});
      } catch(e) {
        try{await driver.stop(row.id);}catch{keepLease=true;}
        if(e.code==='browser_cleanup_pending')keepLease=true;
        log('beta_job_failed',{code:safeFailure(e),reason:kind});
        await update(user,row.id,s=>({...s,status:job.cancelled?'cancelled':'needs_attention',permission:null,liveAvailable:false,error:safeFailure(e)})).catch(()=>{});
      } finally {
        jobs.delete(row.id);
        if(keepLease)held.set(row.id,user.id);
        else await store.release(user.id,row.id,workerId).catch(()=>{});
      }
    })();
    return publicSession(row);
  }
  async function aiCall(user,row,call) {
    // Reserve worst-case $0.01 per call before contacting OpenAI. A failed request
    // still consumes a reservation. Calls are never silently retried.
    requireThat(await store.reserve([[`ai:application:${row.id}`,10,86400],[`ai:user:${user.id}`,20,86400],['ai:global',100,86400]]),'rate_limit_exceeded',429);
    return call();
  }
  // Attempts left in a working state by a crash, restart or lost browser are returned to the
  // student ("needs attention") instead of staying locked. Never touches attempts that this
  // worker is running or that still hold a browser lease.
  async function recover() {
    const leased=new Set(await store.leasedSessions());
    let recovered=0;
    for(const row of await store.staleSessions([...BUSY],new Date(clock()-RECOVERY_MS).toISOString())) {
      if(jobs.has(row.id) || held.has(row.id) || leased.has(row.id))continue;
      try{await store.save(row,{...row.state,status:'needs_attention',permission:null,liveAvailable:false,error:'session_interrupted'});recovered++;}
      catch{/* changed concurrently: leave it */}
    }
    if(recovered)log('beta_sessions_recovered',{count:recovered});
    return recovered;
  }
  async function getListing(user,id) {
    requireThat(/^[a-f0-9-]{36}$/i.test(id??''),'invalid_internship');
    const {data:job,error}=await userClient(user).from('internships').select('*').eq('id',id).eq('is_active',true).eq('is_approved',true).maybeSingle();
    requireThat(!error && job,'internship_unavailable',404);return targetFromListing(job);
  }
  return {
    /** Tells the signed-in student whether they are approved. Grants nothing by itself. */
    async access(jwt){
      const user=await identity(jwt);await limit(`access:${user.id}`,60,60);
      const reason=await gate(user);return reason?{allowed:false,reason}:{allowed:true};
    },
    protect,recover,
    async prepare(user) {
      const own=await data(user);
      return {resumes:own.resumes.map(publicResume),primaryResumeId:own.primaryResumeId,
        profile:{fullName:own.data.profile.full_name,school:own.data.profile.school,major:own.data.profile.major,
          email:own.data.profile.contact_email,graduationYear:own.data.profile.graduation_year}};
    },
    async create(user,body) {
      await limit(`applications:${user.id}`,3,86400);
      const [target,own]=await Promise.all([getListing(user,body.internshipId),data(user)]);
      return publicSession(await store.create(user.id,{target,status:'preparing',selectedResumeId:own.primaryResumeId,
        questions:[],answers:{},drafts:{},cover:{mode:'skip'},permission:null,authorizationHistory:[],usage:{calls:0,inputTokens:0,outputTokens:0,estimatedUsd:0}}));
    },
    async get(user,id){
      const row=await owned(user,id);
      return sessionView(row);
    },
    async active(user){
      const id=await store.activeSession(user.id);
      if(!id)return {session:null};
      try{return {session:sessionView(await owned(user,id))};}
      catch(e){if(e.code==='application_not_found')return {session:null};throw e;}
    },
    async inspect(user,id) {
      const row=await owned(user,id);mutable(row);
      return launch(user,row,'inspecting',async(row,options)=>{
        const result=await driver.inspect(row.state.target,{sessionId:id,...options});
        requireThat(!options.job.cancelled,'application_cancelled',409);
        const own=await data(user);
        const questions=describeQuestions(result.fields,own.data,row.state.target);
        requireThat(new Set(questions.map(q=>q.id)).size===questions.length,'ambiguous_duplicate_questions',409);
        await update(user,id,s=>({...s,status:'questions_ready',target:{...s.target,url:result.landedUrl},questions,answers:{},drafts:{},permission:null}));
        return false;
      });
    },
    async options(user,id,body) {
      const row=await owned(user,id);mutable(row);
      const own=await data(user);
      requireThat(body.resumeId===null || own.resumes.some(r=>r.id===body.resumeId),'resume_not_found');
      requireThat(['skip','ai','existing'].includes(body.coverMode),'invalid_cover_letter_mode');
      files.get(id)?.buffer.fill(0);files.delete(id);parsedResumes.delete(id);
      return publicSession(await store.save(row,{...row.state,selectedResumeId:body.resumeId,permission:null,
        cover:row.state.cover.mode===body.coverMode && body.resumeId===row.state.selectedResumeId?row.state.cover:{mode:body.coverMode}}));
    },
    async answer(user,id,body) {
      const row=await owned(user,id);mutable(row);
      const q=row.state.questions.find(q=>q.id===body.questionId);
      const value=studentAnswer(q,body.value);
      // Where the approved text came from, for the durable consent record (never the text itself).
      const draft=row.state.drafts[q.id];
      const provenance=q.policy==='ai_draft' && draft?.text && typeof value==='string'
        ?(value===draft.text?'ai_draft_approved':'ai_draft_edited'):'student_provided';
      return publicSession(await store.save(row,{...row.state,permission:null,
        answers:{...row.state.answers,[q.id]:{value,approvedAt:new Date(clock()).toISOString(),provenance}}}));
    },
    async coverUpload(user,id,body) {
      const row=await owned(user,id);mutable(row);requireThat(row.state.cover.mode==='existing','select_existing_cover_first');
      requireThat(typeof body.name==='string' && body.name.length<200 && !/[\/\\\x00-\x1f]/.test(body.name),'invalid_file_name');
      requireThat(typeof body.base64==='string' && body.base64.length<=7*1024*1024,'file_too_large');
      const buffer=Buffer.from(body.base64,'base64');
      verifyResumeBytes({file_name:body.name,mime_type:body.mimeType,file_size:buffer.length},buffer);
      const file={buffer,name:body.name,mimeType:body.mimeType,sha256:sha256(buffer)};
      const result=await store.save(row,{...row.state,permission:null,cover:{mode:'existing',fileName:file.name,
        fileSha:file.sha256,approvedAt:new Date(clock()).toISOString()}});
      files.get(id)?.buffer.fill(0);files.set(id,{...file,expiresAt:clock()+3600000,userId:user.id});return publicSession(result);
    },
    async coverApprove(user,id,body) {
      const row=await owned(user,id);mutable(row);
      requireThat(row.state.cover.mode==='ai' && typeof body.text==='string' && body.text.trim().length>0 && body.text.length<=12000,'invalid_cover_letter');
      if(row.state.questions.some(q=>q.intent==='coverLetter' && q.kind==='file')) {
        requireThat(!/[^\x09\x0a\x0d\x20-\x7e]/.test(body.text),'non_ascii_cover_upload_required');
        try{textPdf({title:'Approved cover letter',text:body.text});}catch{throw new BetaError('cover_letter_too_long_for_pdf');}
      }
      const coverDraft=row.state.drafts.cover?.text;
      return publicSession(await store.save(row,{...row.state,permission:null,cover:{...row.state.cover,
        text:body.text,approvedAt:new Date(clock()).toISOString(),
        provenance:coverDraft?(body.text===coverDraft?'ai_draft_approved':'ai_draft_edited'):'student_provided'}}));
    },
    async rejectDraft(user,id,body) {
      const row=await owned(user,id);mutable(row);
      requireThat(body.questionId==='cover'||row.state.questions.some(q=>q.id===body.questionId),'invalid_question');
      const drafts={...row.state.drafts},answers={...row.state.answers};delete drafts[body.questionId];delete answers[body.questionId];
      return publicSession(await store.save(row,{...row.state,drafts,answers,permission:null,
        ...(body.questionId==='cover'?{cover:{mode:row.state.cover.mode}}:{})}));
    },
    async draft(user,id,body) {
      const row=await owned(user,id);mutable(row);
      requireThat(body.allowAi===true,'ai_processing_authorization_required',403);
      const isCover=body.questionId==='cover';
      const q=row.state.questions.find(q=>q.id===body.questionId);
      requireThat(isCover?row.state.cover.mode==='ai':q?.policy==='ai_draft' && q.kind!=='file','ai_not_allowed_for_question');
      requireThat(['professional','personable'].includes(body.style),'invalid_writing_style');
      const useResume=body.useResume===true && Boolean(row.state.selectedResumeId);
      // Durable record of this explicit AI-processing consent BEFORE anything is sent to OpenAI.
      // If it cannot be written, nothing is sent.
      await consent(user,row,'ai_processing',CONSENT.ai,{purpose:isCover?'cover_letter_draft':'answer_draft',
        questionId:isCover?'cover':q.id,model:luna.model,savedProfileFacts:true,jobDescription:true,
        resume:useResume?{id:row.state.selectedResumeId}:null});
      const preparing=await store.save(row,{...row.state,status:'generating',permission:null,
        ...(isCover?{cover:{mode:'ai',approvedAt:null}}:{answers:{...row.state.answers,[q.id]:null}})});
      try {
        const own=await data(user),facts=writingFacts(own.data);
        let parseUsage=null;
        if(useResume) {
          const record=own.resumes.find(r=>r.id===row.state.selectedResumeId);
          requireThat(record?.storage_path.startsWith(user.id+'/'),'resume_not_found');
          // Separate explicit AI-processing permission; no employer-sharing
          // authorization is fabricated to download the student's own file.
          const r=await userClient(user).storage.from('resumes').download(record.storage_path);
          requireThat(!r.error && r.data,'resume_download_failed');
          const bytes=Buffer.from(await r.data.arrayBuffer());verifyResumeBytes(record,bytes);
          const digest=sha256(bytes);let parsed=parsedResumes.get(id);
          if(parsed?.sha!==digest || parsed.expiresAt<=clock()) {
            const text=await extractResume(bytes,record.mime_type);
            parsed={sha:digest,expiresAt:clock()+3600000,result:await aiCall(user,row,()=>parseWithModel(text,apiKey,async(input,init)=>{
              const response=await fetch(input,init);parseUsage=(await response.clone().json().catch(()=>({}))).usage;return response;
            }))};
            parsedResumes.set(id,parsed);
          }
          bytes.fill(0);
          // Evidence-validated resume experiences augment writing only. They
          // never overwrite saved fields or become automatic factual answers.
          const resumeEntries=parsed.result.entries.map(e=>({entry_type:e.entry_type,...Object.fromEntries(e.fields.map(f=>[f.key,
            /_(month|year)$/.test(f.key)?Number(f.value):f.key==='is_current'?f.value==='true':f.value]))}));
          facts.entries=[...facts.entries,...resumeEntries].slice(0,30);
        }
        const draft=await draftAnswer({model:luna.model,structured:args=>aiCall(user,row,()=>luna.structured(args))},
          {question:isCover?'Cover letter':q.wording,kind:isCover?'cover_letter':'essay',job:row.state.target,
            student:facts,maxWords:isCover?250:150,style:body.style});
        const usage={calls:(draft.aiCalled?1:0)+(parseUsage?1:0),
          inputTokens:(draft.usage?.input_tokens??0)+(parseUsage?.input_tokens??0),outputTokens:(draft.usage?.output_tokens??0)+(parseUsage?.output_tokens??0),
          estimatedUsd:(draft.costUsd??0)+estimateLunaCostUsd(parseUsage??{}).totalUsd};
        const safeDraft={text:draft.draft,status:draft.status,requiresApproval:true,groundingPassed:draft.grounding.passed,
          missingInformation:draft.missingInformation,style:body.style};
        return publicSession(await store.save(preparing,{...preparing.state,status:'questions_ready',drafts:{...preparing.state.drafts,[body.questionId]:safeDraft},
          usage:Object.fromEntries(Object.keys(usage).map(k=>[k,(row.state.usage[k]??0)+usage[k]]))}));
      } catch(e) {
        await update(user,id,s=>({...s,status:'needs_attention',error:safeFailure(e),permission:null}));throw e;
      }
    },
    async authorize(user,id,body) {
      const row=await owned(user,id);mutable(row);
      requireThat(body.accept===true && body.version==='autofill-transmit-v1' && body.revision===row.revision,'review_current_authorization',409);
      requireThat(row.state.questions.length>0,'inspect_application_first');verifyPreparation(row.state);
      const own=await data(user),record=own.resumes.find(r=>r.id===row.state.selectedResumeId);
      requireThat(!row.state.selectedResumeId || record,'resume_not_found');
      if(row.state.cover.mode==='existing')requireThat(files.get(id)?.userId===user.id,'cover_letter_reupload_required',409);
      const permission={at:new Date(clock()).toISOString(),expiresAt:clock()+15*60000,version:body.version,
        resumeId:record?.id??null,resumePath:record?.storage_path??null,profileVersion:profileVersion(own.data)};
      const state={...row.state,permission};
      const file=await authorizedResume(userClient(user),user.id,state);
      permission.resumeSha=file?.sha256??null;
      if(file)file.buffer.fill(0);
      permission.approvalDigest=approvalDigest(state);
      const receipt={...permission,employer:state.target.company,applicationUrl:state.target.url,userId:user.id,internshipId:state.target.internshipId};
      // Durable authorization record (identifiers, hashes and counts only). Written before the
      // attempt becomes "authorized": no record, no authorization.
      const decided=state.questions.filter(q=>state.answers[q.id]?.approvedAt);
      const ai=decided.filter(q=>String(state.answers[q.id].provenance??'').startsWith('ai_draft') && state.answers[q.id].value!==null);
      await consent(user,row,'sharing_authorization',body.version,{
        shareSavedInformation:true,permissionExpiresAt:new Date(permission.expiresAt).toISOString(),
        resume:record?{id:record.id,sha256:permission.resumeSha}:null,
        coverLetter:state.cover.mode==='skip'||!state.cover.approvedAt?null:{mode:state.cover.mode,
          sha256:state.cover.fileSha??(state.cover.text?sha256(state.cover.text):null),
          aiGenerated:String(state.cover.provenance??'').startsWith('ai_draft'),edited:state.cover.provenance==='ai_draft_edited'},
        answers:{automaticFromSavedProfile:state.questions.filter(q=>q.policy==='auto' && q.kind!=='file').length,
          decidedByStudent:decided.filter(q=>state.answers[q.id].value!==null).length,
          skippedByStudent:decided.filter(q=>state.answers[q.id].value===null).length,
          aiGeneratedApproved:ai.slice(0,30).map(q=>({questionId:q.id,question:q.wording.slice(0,120),
            answerSha256:sha256(String(state.answers[q.id].value)),edited:state.answers[q.id].provenance==='ai_draft_edited'}))},
        approvalDigest:permission.approvalDigest,profileVersion:permission.profileVersion});
      return publicSession(await store.save(row,{...state,status:'authorized',authorizationHistory:[...(state.authorizationHistory??[]),receipt].slice(-8)}));
    },
    async fill(user,id) {
      const row=await owned(user,id);mutable(row);
      const s=row.state;
      requireThat(s.status==='authorized' && s.permission?.expiresAt>clock(),'authorization_required',403);
      requireThat(s.permission.approvalDigest===approvalDigest(s),'authorization_changed',409);
      verifyPreparation(s);
      const freshTarget=await getListing(user,s.target.internshipId);
      requireThat(freshTarget.boardId===s.target.boardId && freshTarget.externalId===s.target.externalId,'application_changed',409);
      const own=await data(user);requireThat(profileVersion(own.data)===s.permission.profileVersion,'profile_changed_review_again',409);
      const coverFile=files.get(id);
      if(s.cover.mode==='existing')requireThat(coverFile?.userId===user.id && coverFile.expiresAt>clock() && coverFile.sha256===s.cover.fileSha,'cover_letter_reupload_required',409);
      return launch(user,row,'opening',async(row,options)=>{
        const resume=await authorizedResume(userClient(user),user.id,row.state);
        requireThat(!options.job.cancelled,'application_cancelled',409);
        const result=await driver.fill(row.state,{sessionId:id,data:own.data,resume,coverFile,...options,
          isCancelled:async()=>options.job.cancelled || ['cancelled','completed','expired'].includes((await owned(user,id)).state.status),
          onStage:status=>update(user,id,s=>({...s,status}))});
        requireThat(!options.job.cancelled,'application_cancelled',409);
        await update(user,id,s=>({...s,status:'ready_for_review',rows:result.rows,liveAvailable:result.liveAvailable,permission:s.permission}));
        return true; // lease held until explicit completion, cancellation or timeout
      });
    },
    // The provider's live link is a browser-control credential: anyone holding it can use the
    // browser. It is released only to the attempt's owner, only AFTER their explicit takeover,
    // only on request, and is never stored, logged or included in any other response.
    async live(user,id) {
      const row=await owned(user,id);requireThat(row.state.status==='manual_review','explicit_manual_review_required',409);
      await limit(`live:${id}`,12,600);
      return {url:await driver.reviewUrl(id)};
    },
    async manual(user,id,body) {
      const row=await owned(user,id);requireThat(row.state.status==='ready_for_review' && body.takeControl===true,'explicit_manual_review_required');
      await consent(user,row,'browser_control',CONSENT.control,{studentTookControl:true,studentSubmitsPersonally:true,automationFinished:true});
      await driver.manualReview(id);
      return publicSession(await store.save(row,{...row.state,status:'manual_review'}));
    },
    async cancel(user,id,complete=false) {
      const row=await owned(user,id);
      if(jobs.has(id))jobs.get(id).cancelled=true;
      const cost=await driver.stop(id);
      await store.release(user.id,id,workerId);held.delete(id);
      const f=files.get(id);f?.buffer.fill(0);files.delete(id);parsedResumes.delete(id);
      return publicSession(await store.save(row,{...row.state,status:complete?'completed':'cancelled',permission:null,liveAvailable:false,
        browserCost:cost??null}));
    },
    async maintain() {
      for(const lease of await store.expiredLeases()) {
        // One browser that cannot be confirmed stopped must not block cleanup of the others.
        // Its lease is kept (and keeps counting against capacity) until a later pass succeeds.
        try{
          if(lease.cloud_id)await driver.stopOrphan(lease.cloud_id);
          await store.release(lease.user_id,lease.session_id,lease.worker_id);held.delete(lease.session_id);
        }catch{log('beta_cleanup_pending',{reason:'expired_lease'});}
      }
      await recover();
      for(const [id,file] of files)if(file.expiresAt<=clock()){file.buffer.fill(0);files.delete(id);parsedResumes.delete(id);}
      for(const [id,parsed] of parsedResumes)if(parsed.expiresAt<=clock())parsedResumes.delete(id);
      await store.purge();
    },
    async shutdown(){
      shuttingDown=true;for(const j of jobs.values())j.cancelled=true;await driver.shutdown();
      // Browsers held for student review are now closed: free their leases and tell the student,
      // rather than leaving the attempt locked until the lease expires.
      for(const [id,userId] of held) {
        try{
          await store.release(userId,id,workerId);const row=await store.get(id,userId);
          if(BUSY.has(row.state.status))await store.save(row,{...row.state,status:'needs_attention',permission:null,liveAvailable:false,error:'session_interrupted'});
        }catch{/* recovered by maintenance after restart */}
      }
      held.clear();for(const f of files.values())f.buffer.fill(0);files.clear();parsedResumes.clear();
    },
    async idle(){await Promise.allSettled([...jobs.values()].map(j=>j.promise));},
    workerId, // non-secret identifier, useful only for lease ownership
  };
}
