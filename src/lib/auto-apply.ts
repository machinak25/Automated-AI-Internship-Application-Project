import { supabase } from './supabase';
import { autoApplyEnabled } from './auto-apply-links';
export type BetaResume={id:string;fileName:string;size:number;mimeType:string;isDefault:boolean;label:string|null};
export type BetaPreparation={resumes:BetaResume[];primaryResumeId:string|null;profile:{fullName:string|null;school:string|null;major:string|null;email:string|null;graduationYear:number|null}};
export type BetaQuestion={id:string;wording:string;kind:string;required:boolean;options:string[];policy:string;intent:string;draftKind:string;autoAnswer?:string|null};
export type BetaDraft={text:string;status:string;requiresApproval:boolean;groundingPassed:boolean;missingInformation:string[]};
export type BetaSession={id:string;revision:number;status:string;error:string|null;selectedResumeId:string|null;
  target:{company:string;title:string;location:string|null;url:string;boardId:string;internshipId?:string};questions:BetaQuestion[];
  answers:Record<string,{value:string|string[]|boolean|null;approvedAt:string}|null>;drafts:Record<string,BetaDraft>;
  cover:{mode:'skip'|'ai'|'existing';text?:string;fileName?:string;approvedAt?:string|null};
  permission:{at:string;expiresAt:number;resumeId:string|null;resumeSha:string|null;version:string}|null;
  rows:{question:string;required:boolean;status:string;requiredUnanswered:boolean;upload?:{status:string;message?:string|null}}[];
  usage:{calls:number;inputTokens:number;outputTokens:number;estimatedUsd:number};liveAvailable:boolean;
  browser?:{id:string;expiresAt:string;connected:boolean}|null;
  browserCost?:{totalUsd:number}|null;expiresAt:string;
};
export const BETA_STATUS:Record<string,string>={preparing:'Preparing your application',inspecting:'Reading employer questions',questions_ready:'Waiting for your review',
  generating:'Generating an AI draft',authorized:'Ready to start autofill',opening:'Opening employer application',filling:'Filling approved fields and attaching files',
  verifying:'Verifying responses',ready_for_review:'Ready for your final review',manual_review:'You are in control',needs_attention:'Needs your attention',
  cancelled:'Application preparation cancelled',completed:'Browser session closed',expired:'Browser session expired'};
export const BETA_BUSY=['inspecting','generating','opening','filling','verifying'];
const MESSAGES:Record<string,string>={
  application_not_found:'This application is unavailable or has expired. Choose your own active application to continue.',
  backend_unreachable:'The application service cannot be reached. The private viewer has been disconnected; retry to check your session.',
  live_view_unavailable:'The private viewer is unavailable. Your application has not been submitted by Aplyvio.',
  beta_access_expired:'Your private beta access has expired. Ask the Aplyvio team to renew it.',
  beta_not_approved:'Auto-Apply is in a private beta for approved testers. Your account has not been approved yet.',
  email_verification_required:'Verify your email address first, then return to this page.',
  shared_password_retired:'The beta password is no longer used. Access is granted to approved accounts only.',
  session_interrupted:'This attempt was interrupted and its browser was closed. Nothing was submitted. Inspect the form again to continue.',
  explicit_manual_review_required:'Take control of the browser first to review and submit the application yourself.',
  sign_in_required:'Sign in again to continue.',
  rate_limit_exceeded:'The testing limit has been reached. Wait before trying again.',beta_unavailable:'The private beta is not enabled yet.',
  live_employer_access_disabled:'Live employer access is disabled on the backend. An owner must activate it after testing.',
  profile_schema_not_ready:'The beta database setup is not complete. Your profile has not been changed.',
  browser_capacity_busy:'A browser is already active or the beta is at capacity. Close your existing session or try again later.',
  employer_questions_changed:'The employer changed its questions. Inspect the form again and review your answers before authorizing.',
  profile_changed_review_again:'Your profile changed. Inspect and authorize this application again.',
  resume_version_changed:'Your résumé changed. Select and authorize the current file again.',
  cover_letter_reupload_required:'Please upload your cover letter again. Temporary files are cleared after a restart or timeout.',
  unsupported_application:'This application URL is not supported by the beta. You can still apply on the employer site.',
  application_identity_mismatch:'This application URL could not be securely matched to its employer and posting.',
  required_answers_missing:'Answer or approve every required question before authorizing.',resume_required:'The employer requires a résumé.',
  cover_letter_required:'The employer requires a cover letter. Choose a letter and approve it first.',
  cover_letter_not_approved:'Review and approve your cover letter first.',
  browser_review_expired:'This browser has expired. Inspect and authorize a new attempt.',
  employer_needs_manual_attention:'The employer requires a login or human verification. Continue on the employer site, or retry after checking access.',
  browser_cleanup_pending:'Browser shutdown could not be confirmed. The backend will retry; do not start another browser yet.',
  authorization_required:'Review the application and explicitly authorize sharing before autofill.',
  authorization_expired:'The sharing permission expired. Review and authorize again.',
  non_ascii_cover_upload_required:'This cover letter needs a PDF with full language support. Upload your own PDF or DOCX instead.',
  cover_letter_too_long_for_pdf:'Shorten the cover letter to fit one page, or upload your own PDF or DOCX.',
};
export class BetaApiError extends Error{constructor(public code:string){super(MESSAGES[code]??'This step could not be completed. Your application was not submitted.');}}
export function betaEndpoint(){
  const value=process.env.NEXT_PUBLIC_AUTO_APPLY_API_URL;
  if(!value||!autoApplyEnabled())return null;
  try{const u=new URL(value);return u.origin===value && (u.protocol==='https:'||/^http:\/\/localhost:\d+$/.test(value))?value:null;}catch{return null;}
}
/** `_access` is kept for call-site compatibility; access is decided by the backend for every request. */
export async function betaRequest<T>(path:string,_access:string|null,body?:unknown,options:{signal?:AbortSignal;timeoutMs?:number}={}):Promise<T>{
  const base=betaEndpoint();if(!base)throw new BetaApiError('beta_unavailable');
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new BetaApiError('sign_in_required');
  let response:Response;
  try{response=await fetch(base+path,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'omit',redirect:'error',
    headers:{Authorization:`Bearer ${data.session.access_token}`,'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(options.timeoutMs??120000)]):AbortSignal.timeout(options.timeoutMs??120000)});}catch{throw new BetaApiError('backend_unreachable');}
  const result=await response.json().catch(()=>({error:'operation_failed'}));
  if(!response.ok)throw new BetaApiError(typeof result.error==='string'?result.error:'operation_failed');return result;
}
