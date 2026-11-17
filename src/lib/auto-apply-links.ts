/**
 * Public feature flag. "Apply with Aplyvio" and the Auto-Apply page stay hidden/inactive unless the
 * site was built with NEXT_PUBLIC_AUTO_APPLY_ENABLED=true. This only controls visibility: access is
 * always decided by the backend (verified e-mail + allowlist).
 */
export function autoApplyEnabled(){return process.env.NEXT_PUBLIC_AUTO_APPLY_ENABLED==='true';}
/** Restrict auth return links to this one internal feature, never arbitrary URLs. */
export function autoApplyReturn(value:string|null){
  if(!value)return '/dashboard';
  try{const u=new URL(value,'https://applyra.invalid');const id=u.searchParams.get('job');
    if(u.origin==='https://applyra.invalid' && u.pathname==='/live-browser'){
      const session=u.searchParams.get('session');
      return !session?'/live-browser':/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(session)?`/live-browser?session=${encodeURIComponent(session)}`:'/dashboard';
    }
    return u.origin==='https://applyra.invalid' && u.pathname==='/auto-apply' && /^[a-f0-9-]{36}$/i.test(id??'')?`/auto-apply?job=${encodeURIComponent(id!)}`:'/dashboard';
  }catch{return '/dashboard';}
}

/** Application systems the assisted-autofill backend can work with (it re-checks every target itself). */
export const AUTOFILL_HOSTS=['boards.greenhouse.io','job-boards.greenhouse.io','jobs.lever.co','jobs.ashbyhq.com'];
export function autofillSupported(url:string){try{const u=new URL(url);return u.protocol==='https:'&&AUTOFILL_HOSTS.includes(u.hostname);}catch{return false;}}
