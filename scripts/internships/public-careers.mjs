// Bounded, public, read-only research. Never imports backend.mjs or reads credentials.
import { boardFromUrl } from './discovery.mjs';
import { plainText, pause } from './common.mjs';
import { sourceFetch } from './source-http.mjs';
import { publicSourceUrl } from './source-policy.mjs';

export const RESEARCH_AGENT='ApplyraDiscovery/1.0 (+https://applyra-8a15d.web.app; read-only employer discovery)';
export const CAREER=/\b(?:careers?|jobs?|join[\s_-]*us|work[\s_-]*(?:with|for)[\s_-]*us|open[\s_-]*positions?|vacancies|karriere|stellenangebote|carri[eè]res|carreras|carreiras|recrutement)\b/i;
const UNSUPPORTED=/\.(?:myworkdayjobs|wd\d\.myworkdayjobs|icims|taleo|smartrecruiters|successfactors|bamboohr)\.(?:com|eu)|careers\.google\.com/i;

/** RFC 9309 path precedence and matching-agent groups; additionally honors Crawl-delay. */
export function robotsRules(text, product='applyradiscovery') {
  const normalized=value=>value.replace(/[^\x21-\x7e]/gu,c=>encodeURIComponent(c)).replace(/%[0-9a-f]{2}/gi,code=>{
    const c=String.fromCharCode(parseInt(code.slice(1),16));return /[A-Za-z0-9._~-]/.test(c)?c:code.toUpperCase();
  });
  const groups=[];let group={agents:[],rules:[],delay:0};let directives=false;
  for(const raw of text.split(/\r?\n/)) {
    const line=raw.replace(/#.*/,'').trim();const match=/^([^:]+):\s*(.*)$/.exec(line);if(!match)continue;
    const key=match[1].trim().toLowerCase();const value=match[2].trim();
    if(key==='user-agent') {
      if(directives){groups.push(group);group={agents:[],rules:[],delay:0};directives=false;}
      group.agents.push(value.toLowerCase());
    } else if(group.agents.length) {
      if(key==='allow'||key==='disallow') { directives=true;if(value)group.rules.push({allow:key==='allow',path:value}); }
      if(key==='crawl-delay') { directives=true;const n=Number(value);if(Number.isFinite(n)&&n>=0)group.delay=Math.max(group.delay,n*1000); }
    }
  }
  if(group.agents.length)groups.push(group);
  const specificity=g=>Math.max(-1,...g.agents.map(a=>a==='*'?0:product.includes(a)?a.length:-1));
  const best=Math.max(-1,...groups.map(specificity));
  const chosen=groups.filter(g=>specificity(g)===best && best>=0);
  return {
    delayMs:Math.max(0,...chosen.map(g=>g.delay)),
    allowed(url) {
      const parsed=new URL(url);const target=normalized(parsed.pathname+parsed.search);
      let winning=-1;let allowed=true;
      for(const rule of chosen.flatMap(g=>g.rules)) {
        const path=normalized(rule.path);const anchored=path.endsWith('$');
        const pattern=path.slice(0,anchored?-1:undefined).split('*').map(p=>p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');
        if(!new RegExp('^'+pattern+(anchored?'$':'')).test(target))continue;
        const length=rule.path.replace(/\*/g,'').length;
        if(length>winning || (length===winning && rule.allow)){winning=length;allowed=rule.allow;}
      }
      return allowed;
    },
  };
}

function decode(value) {
  return value.replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
    .replace(/&#(\d+);/g,(_all,n)=>Number(n)>0 && Number(n)<=0x10ffff?String.fromCodePoint(Number(n)):'');
}

export function pageLinks(html,base) {
  let documentBase=base;
  const baseTag=/<base\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(html);
  if(baseTag){try{const value=new URL(decode(baseTag[1]),base);if(value.origin===new URL(base).origin)documentBase=value.href;}catch{/* Ignore invalid bases. */}}
  const links=[];
  for(const match of html.matchAll(/<(a|iframe|script)\b([^>]*)>/gi)) {
    const href=/\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(match[2]);
    if(!href || /\brel\s*=\s*["'][^"']*\bnofollow\b/i.test(match[2]))continue;
    try {
      const url=new URL(decode(href[1]||href[2]||href[3]),documentBase);
      if(url.protocol==='http:')url.protocol='https:';
      if(url.protocol!=='https:' || url.username || url.password || url.port)continue;
      const board=boardFromUrl(url.href);
      // Keep only the ID-bearing Greenhouse embed parameter; discard tracking parameters.
      if(board){url.pathname=`/${board.boardId}`;url.search='';}
      else if(url.search)continue;
      url.hash='';
      const tail=html.slice(match.index+match[0].length,match.index+match[0].length+10000);
      const end=/<\/a\s*>/i.exec(tail);
      const text=match[1].toLowerCase()==='a'&&end?plainText(tail.slice(0,end.index)).trim().slice(0,160):'';
      links.push({url:url.href,text,board,tag:match[1].toLowerCase()});
    } catch{/* Not a public link. */}
  }
  return [...new Map(links.map(link=>[link.url,link])).values()];
}

export function automationRestricted(text) {
  const normalized=plainText(text).replace(/\s+/g,' ');
  return /(?:may not|must not|shall not|prohibit(?:ed|s)?|not permitted|agree not|not allowed)[^.]{0,450}(?:scrap(?:e|ing)|crawl(?:er|ing|s)?|spider|automated (?:access|means|systems?|tools?|data)|robots?\b)|(?:scrap(?:e|ing)|automated access|crawling)[^.]{0,220}(?:prohibited|not permitted|not allowed)/i.test(normalized);
}

function noFollow(html,headers) {
  return /nofollow|none/i.test(headers.get('x-robots-tag')||'') ||
    /<meta\b(?=[^>]*\bname\s*=\s*["'](?:robots|applyradiscovery)["'])(?=[^>]*\bcontent\s*=\s*["'][^"']*\b(?:nofollow|none)\b)[^>]*>/i.test(html);
}

export function publicCareerClient({fetcher=sourceFetch,sleep=pause,intervalMs=1200,timeoutMs=12000,now=Date.now}={}) {
  const policies=new Map();const nextByOrigin=new Map();const rateLimited=new Set();let nextGlobal=0;
  async function request(url,delay=0) {
    publicSourceUrl(url);
    const origin=new URL(url).origin;
    await sleep(Math.max(0,nextGlobal-now(),(nextByOrigin.get(origin)||0)-now()));
    nextGlobal=now()+intervalMs;nextByOrigin.set(origin,now()+Math.max(intervalMs,delay));
    return fetcher(url,{signal:AbortSignal.timeout(timeoutMs),userAgent:RESEARCH_AGENT});
  }
  async function policy(url) {
    const origin=new URL(url).origin;
    if(!policies.has(origin))policies.set(origin,(async()=>{
      try {
        let response;let robotsUrl=origin+'/robots.txt';const seen=new Set();
        for(let hop=0;hop<6;hop++) {
          if(seen.has(robotsUrl))return {ok:false,reason:'robots_redirect_loop'};seen.add(robotsUrl);
          response=await request(robotsUrl);
          if(![301,302,303,307,308].includes(response.status))break;
          const location=response.headers.get('location');if(!location)return {ok:false,reason:'robots_redirect_without_location'};
          const target=new URL(location,robotsUrl);target.hash='';robotsUrl=publicSourceUrl(target.href).href;
        }
        if(response.status===404 || response.status===410)return {ok:true,rules:robotsRules(''),robotsStatus:response.status};
        if(response.status!==200)return {ok:false,reason:`robots_http_${response.status}`};
        const text=await response.text();
        if(/<html\b/i.test(text))return {ok:false,reason:'robots_not_text'};
        const rules=robotsRules(text);
        return rules.delayMs>30000?{ok:false,reason:'robots_crawl_delay_exceeds_budget'}:{ok:true,rules,robotsStatus:200};
      }catch{return {ok:false,reason:'robots_unavailable'};}
    })());
    return policies.get(origin);
  }
  async function page(input,{maxRedirects=3,allowBoard=true}={}) {
    let url=input;const trail=[];
    for(let hop=0;hop<=maxRedirects;hop++) {
      const board=allowBoard?boardFromUrl(url):null;
      if(board)return {ok:true,url,board,trail};
      if(UNSUPPORTED.test(new URL(url).hostname))return {ok:false,url,reason:'unsupported_ats',trail};
      if(rateLimited.has(new URL(url).origin))return {ok:false,url,reason:'host_rate_limited_skip',trail};
      const permission=await policy(url);
      if(!permission.ok)return {ok:false,url,reason:permission.reason,trail};
      if(!permission.rules.allowed(url))return {ok:false,url,reason:'robots_disallowed',trail};
      try {
        const response=await request(url,permission.rules.delayMs);
        trail.push({url,status:response.status,robotsStatus:permission.robotsStatus});
        if([301,302,303,307,308].includes(response.status)) {
          const location=response.headers.get('location');if(!location)return {ok:false,url,reason:'redirect_without_location',trail};
          const target=new URL(location,url);target.hash='';
          if(target.protocol!=='https:' || target.username || target.password || target.port || target.search)return {ok:false,url,reason:'unsafe_redirect',trail};
          url=publicSourceUrl(target.href).href;continue;
        }
        if(response.status===429)rateLimited.add(new URL(url).origin);
        if(response.status!==200)return {ok:false,url,reason:`page_http_${response.status}`,trail};
        const html=await response.text();
        if(!/<(?:html|body|a|iframe)\b/i.test(html))return {ok:false,url,reason:'not_html',trail};
        return {ok:true,url,html,links:noFollow(html,response.headers)?[]:pageLinks(html,url),noFollow:noFollow(html,response.headers),trail};
      }catch{return {ok:false,url,reason:'page_unavailable_or_oversized',trail};}
    }
    return {ok:false,url,reason:'redirect_limit',trail};
  }
  return {page};
}

/** Only paths actually linked by the company are visited. No /careers guessing. */
export async function inspectCompany(company,{client=publicCareerClient(),careerPageLimit=2}={}) {
  const result={...company,status:'checking',pages:[],boards:[],unsupportedAts:[],restrictions:[],publicationPermission:'unreviewed'};
  let official;
  try {official=new URL(company.officialWebsite);official.protocol='https:';official.hash='';publicSourceUrl(official.href);}catch{return {...result,status:'unsafe_official_website'};}
  const home=await client.page(official.href);
  result.pages.push({kind:'official',url:home.url,ok:home.ok,reason:home.reason,trail:home.trail});
  if(!home.ok)return {...result,status:home.reason};
  const boards=new Map();
  const add=(board,evidenceUrl,url)=>boards.set(`${board.provider}:${board.boardId.toLowerCase()}:${board.region||'global'}`,{...board,region:board.region||'global',careerUrl:url,evidenceUrl,company:company.company});
  if(home.board)add(home.board,official.href,home.url);
  const homeLinks=home.links||[];
  const root=official.hostname.replace(/^www\./,'');
  const terms=homeLinks.find(link=>/(?:terms of (?:use|service)|terms (?:and|&) conditions|terms$|nutzungsbedingungen)/i.test(link.text) &&
    (new URL(link.url).hostname===root || new URL(link.url).hostname.endsWith('.'+root)));
  if(terms) {
    const legal=await client.page(terms.url,{allowBoard:false});
    result.pages.push({kind:'terms',url:legal.url,ok:legal.ok,reason:legal.reason,trail:legal.trail});
    if(!legal.ok)return {...result,status:'terms_unavailable_skip'};
    if(automationRestricted(legal.html||''))return {...result,status:'terms_restrict_automation',restrictions:[legal.url]};
  }
  for(const link of homeLinks)if(link.board)add(link.board,home.url,link.url);
  const careers=homeLinks.filter(link=>!link.board && CAREER.test(link.text+' '+new URL(link.url).pathname) &&
    !/\/(?:blog|news|articles|legal|privacy|terms)\b/i.test(new URL(link.url).pathname))
    .sort((a,b)=>new URL(a.url).pathname.length-new URL(b.url).pathname.length).slice(0,careerPageLimit);
  for(const link of careers) {
    const page=await client.page(link.url);
    result.pages.push({kind:'career',url:page.url,ok:page.ok,reason:page.reason,trail:page.trail});
    if(!page.ok){if(page.reason==='unsupported_ats')result.unsupportedAts.push(page.url);continue;}
    if(automationRestricted(page.html||'')){result.restrictions.push(page.url);continue;}
    if(page.board)add(page.board,home.url,page.url);
    for(const target of page.links||[])if(target.board)add(target.board,page.url,target.url);
  }
  result.boards=[...boards.values()];
  result.status=result.boards.length?'ats_links_found':home.noFollow?'page_nofollow':'no_supported_ats_link';
  return result;
}
