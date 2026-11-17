import type { BetaSession } from './auto-apply';

export const APPLICATION_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TERMINAL=['cancelled','completed','expired','needs_attention'];
/** The viewer URL is a credential. Accept only the documented viewer origin. */
export function safeViewerUrl(value:unknown):string|null {
  if(typeof value!=='string')return null;
  try{const url=new URL(value);return url.protocol==='https:' && url.hostname==='live.browser-use.com' && !url.port && !url.username && !url.password && (url.pathname!=='/'||url.search.length>1)?url.href:null;}catch{return null;}
}
export function liveBrowserHref(id:string){return APPLICATION_ID.test(id)?`/live-browser?session=${encodeURIComponent(id)}`:'/live-browser';}
export function browserRemainingSeconds(session:BetaSession|null,now=Date.now()){
  if(!session?.browser || TERMINAL.includes(session.status))return 0;
  const deadline=Math.min(Date.parse(session.browser.expiresAt),Date.parse(session.expiresAt));
  return Number.isFinite(deadline)?Math.max(0,Math.ceil((deadline-now)/1000)):0;
}
export function canViewBrowser(session:BetaSession|null,now=Date.now()){
  return Boolean(session?.status==='manual_review' && session.liveAvailable && session.browser?.connected && browserRemainingSeconds(session,now)>0);
}
export function returnToApplication(session:BetaSession|null){
  const job=session?.target.internshipId;
  return session && APPLICATION_ID.test(session.id) && job && APPLICATION_ID.test(job)?`/auto-apply?job=${encodeURIComponent(job)}&session=${encodeURIComponent(session.id)}`:'/internships';
}
/** Only fields rendered by Live Browser. Ignore answer/draft payloads on a heartbeat. */
export function sameViewerMetadata(a:BetaSession|null,b:BetaSession|null){
  if(a===b)return true;
  if(!a||!b)return false;
  return a.id===b.id && a.status===b.status && a.error===b.error && a.liveAvailable===b.liveAvailable && a.expiresAt===b.expiresAt
    && a.target.title===b.target.title && a.target.company===b.target.company && a.target.internshipId===b.target.internshipId
    && a.browser?.id===b.browser?.id && a.browser?.connected===b.browser?.connected && a.browser?.expiresAt===b.browser?.expiresAt;
}
