// This entry point has NO database client, dotenv loading, write/publish flag or scheduler.
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, dirname, sep, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ImporterError, pause, validateSnapshot } from './common.mjs';
import { importers } from './runner.mjs';
import { candidate } from './discovery.mjs';
import { apiGetter } from './source-http.mjs';
import { inspectCompany, publicCareerClient, RESEARCH_AGENT } from './public-careers.mjs';

export const WIKIDATA_SEARCH='haswbstatement:P31=Q783794 haswbstatement:P856 -haswbstatement:P576';
const API='https://www.wikidata.org/w/api.php';

export function companyFromEntity(entity) {
  const name=entity?.labels?.en?.value;
  if(!/^Q\d+$/.test(entity?.id||'') || !name?.trim() || name.length>300 ||
      !entity.claims?.P31?.some(c=>c.rank!=='deprecated' && c.mainsnak?.datavalue?.value?.id==='Q783794') ||
      entity.claims?.P576?.some(c=>c.rank!=='deprecated' && c.mainsnak?.datavalue))return null;
  const sites=(entity.claims.P856||[]).filter(c=>c.rank!=='deprecated' && !c.qualifiers?.P582 && c.mainsnak?.snaktype==='value')
    .map(c=>({value:c.mainsnak.datavalue?.value,preferred:c.rank==='preferred',statementId:c.id})).filter(c=>{
      try {const u=new URL(c.value);return ['https:','http:'].includes(u.protocol) && !u.username && !u.password && !u.port && !u.search && !u.hash && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname);}catch{return false;}
    }).sort((a,b)=>Number(b.preferred)-Number(a.preferred) || Number(b.value.startsWith('https:'))-Number(a.value.startsWith('https:')) ||
      new URL(a.value).pathname.length-new URL(b.value).pathname.length || a.value.length-b.value.length || a.value.localeCompare(b.value));
  if(!sites.length)return null;
  return {wikidataId:entity.id,company:name,officialWebsite:sites[0].value,websiteStatementId:sites[0].statementId,
    wikidataRevision:entity.lastrevid||null,wikidataUrl:`https://www.wikidata.org/wiki/${entity.id}`,websiteAlternatives:sites.length};
}

export async function wikidataCompanies({limit=100,fetcher=fetch,sleep=pause,search=WIKIDATA_SEARCH,onProgress=()=>{},cacheFile,cacheOutput}={}) {
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new ImporterError('Wikidata dry run supports 1–100 companies.');
  if(cacheFile) {
    const raw=JSON.parse(await readFile(cacheFile,'utf8'));const origin=new URL(raw.searchUrl);
    if(origin.origin!=='https://www.wikidata.org' || origin.pathname!=='/w/api.php' ||
        !Array.isArray(raw.orderedIds) || !raw.entities || !Number.isFinite(Date.parse(raw.retrievedAt)) ||
        Date.now()-Date.parse(raw.retrievedAt)>86400000 || Date.parse(raw.retrievedAt)>Date.now()+60000)throw new ImporterError('Need a genuine recent Wikidata entity-response cache (maximum 24 hours).');
    const seen=new Set();const companies=[];const rejected=[];
    for(const id of raw.orderedIds) {
      if(companies.length>=limit)break;
      const company=companyFromEntity(raw.entities[id]);
      if(!company){rejected.push({wikidataId:id,reason:'missing_current_company_name_or_official_website'});continue;}
      const host=new URL(company.officialWebsite).hostname.replace(/^www\./,'');
      if(seen.has(host)){rejected.push({wikidataId:id,reason:'duplicate_official_hostname'});continue;}
      seen.add(host);companies.push(company);
    }
    return {companies,rejected,requests:[{url:raw.searchUrl,status:200,retrievedAt:raw.retrievedAt,readFromRecentRealResponseCache:true}],
      search:origin.searchParams.get('srsearch'),selection:`First ${limit} eligible distinct company records from actual Wikidata API responses captured ${raw.retrievedAt}. Direct company classification, English labels, current P856, no recorded dissolution; original search relevance order. Cached response used to respect Wikidata's live maxlag warning. Not a representative or technology-only sample.`};
  }
  const requests=[];const rejected=[];const found=[];const seen=new Set();const sites=new Set();const captured={};const orderedIds=[];let offset=0;let nextTime=0;
  async function get(params) {
    const url=new URL(API);for(const [key,value]of Object.entries({...params,format:'json',maxlag:'5'}))url.searchParams.set(key,String(value));
    for(let attempt=0;attempt<3;attempt++) {
      await sleep(Math.max(0,nextTime-Date.now()));nextTime=Date.now()+1200;
      let response;
      try {response=await fetcher(url,{headers:{Accept:'application/json','User-Agent':RESEARCH_AGENT},signal:AbortSignal.timeout(30000),redirect:'error'});}catch{if(attempt===2)throw new ImporterError('Wikidata API unavailable after bounded retries.');await sleep(5000);continue;}
      requests.push({url:url.href,status:response.status,checkedAt:new Date().toISOString()});
      if(response.status===429||response.status>=500) {
        const header=response.headers.get('retry-after');const wait=header?(/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now()):5000*(attempt+1);
        if(wait>60000||attempt===2)throw new ImporterError('Wikidata rate limit/server failure; retry later.');
        await sleep(Math.max(1200,Number.isFinite(wait)?wait:5000));continue;
      }
      if(response.status!==200||response.headers.get('content-range'))throw new ImporterError('Wikidata returned an unsuccessful or partial response.');
      const text=await response.text();if(Buffer.byteLength(text)>25_000_000)throw new ImporterError('Wikidata response exceeded the read budget.');
      let data;try{data=JSON.parse(text);}catch{throw new ImporterError('Wikidata returned invalid JSON.');}
      if(data.error?.code==='maxlag' && attempt<2){await sleep(5000);continue;}
      if(data.error)throw new ImporterError(data.error.code==='maxlag'?'Wikidata maxlag persisted; retry later or supply a recent real response cache.':'Wikidata reported an API error.');
      return data;
    }
    throw new ImporterError('Wikidata retry budget exhausted.');
  }
  for(let page=0;page<5 && found.length<limit;page++) {
    const data=await get({action:'query',list:'search',srsearch:search,srnamespace:0,srlimit:100,sroffset:offset});
    if(!Array.isArray(data.query?.search))throw new ImporterError('Missing Wikidata search results.');
    const ids=data.query.search.map(x=>x.title).filter(x=>/^Q\d+$/.test(x));
    orderedIds.push(...ids);
    for(let i=0;i<ids.length && found.length<limit;i+=50) {
      const details=await get({action:'wbgetentities',ids:ids.slice(i,i+50).join('|'),props:'labels|claims|info',languages:'en'});
      if(!details.entities)throw new ImporterError('Missing Wikidata entity response.');
      Object.assign(captured,details.entities);
      for(const id of ids.slice(i,i+50)) {
        if(found.length>=limit)break;if(seen.has(id))continue;seen.add(id);
        const company=companyFromEntity(details.entities[id]);
        if(!company){rejected.push({wikidataId:id,reason:'missing_current_company_name_or_official_website'});continue;}
        const identity=new URL(company.officialWebsite).hostname.replace(/^www\./,'');
        if(sites.has(identity)){rejected.push({wikidataId:id,reason:'duplicate_official_hostname'});continue;}
        sites.add(identity);found.push(company);
      }
    }
    onProgress({kind:'wikidata_companies',discovered:found.length});
    if(!data.continue?.sroffset)break;offset=data.continue.sroffset;
  }
  if(cacheOutput) {
    await mkdir(dirname(cacheOutput),{recursive:true,mode:0o700});
    await writeFile(cacheOutput+'.tmp',JSON.stringify({retrievedAt:new Date().toISOString(),searchUrl:requests[0]?.url,orderedIds,entities:captured},null,2)+'\n',{mode:0o600});
    await rename(cacheOutput+'.tmp',cacheOutput);
  }
  return {companies:found,rejected,requests,search,selection:'First eligible distinct companies/official hostnames in Wikidata CirrusSearch relevance order; direct P31=Q783794, English labels, non-deprecated current P856, no recorded dissolution. Not a representative or technology-only sample.'};
}

export async function verifyBoard(board,{adapters=importers,get=apiGetter()}={}) {
  try {
    const snapshot=await adapters[board.provider](board,{get});
    if(!snapshot || snapshot.complete!==true || !Array.isArray(snapshot.rows) || !Number.isSafeInteger(snapshot.total) || snapshot.total<snapshot.rows.length)throw new ImporterError('Incomplete snapshot.');
    if(snapshot.rows.length)validateSnapshot(snapshot);
    if(snapshot.total===0)return {...board,verification:'empty_unconfirmed',publishedListings:0,internshipCount:0,checkedAt:new Date().toISOString()};
    return {...board,verification:'verified',publishedListings:snapshot.total,internshipCount:snapshot.rows.length,
      checkedAt:new Date().toISOString(),publicationPermission:'unreviewed',passesNonemptySnapshotGuard:snapshot.rows.length>0};
  }catch(error){return {...board,verification:'failed',internshipCount:null,publishedListings:null,
    reason:error instanceof ImporterError?error.message:'Public API request failed; raw diagnostics suppressed.',checkedAt:new Date().toISOString()};}
}

export function pipelineFeed(report) {
  const companies=[];const seen=new Set();const associations=new Map();
  for(const company of report.companies)for(const board of company.boards||[])if(board.verification==='verified') {
    const key=`${board.provider}:${board.boardId.toLowerCase()}`;
    if(!associations.has(key))associations.set(key,new Set());
    associations.get(key).add(company.company.trim().toLowerCase()+':'+(board.region||'global'));
  }
  for(const company of report.companies)for(const board of company.boards||[])if(board.verification==='verified') {
    const key=`${board.provider}:${board.boardId.toLowerCase()}`;if(seen.has(key)||associations.get(key).size>1)continue;seen.add(key);
    companies.push(candidate({company:company.company,careerUrl:board.careerUrl,provider:board.provider,boardId:board.boardId,region:board.region}));
  }
  return {version:1,companies,next:null,provenance:{source:'Wikidata official websites + explicit employer links + documented public ATS APIs',
    researchOnly:true,sourceReport:report.runId,publicationPermission:'unreviewed',storagePermission:'unreviewed',
    sharedOrConflictingBoardsHeld:[...associations.values()].filter(s=>s.size>1).length}};
}

export function summarize(report) {
  const boards=[...new Map(report.companies.flatMap(c=>c.boards||[]).map(b=>[`${b.provider}:${b.boardId.toLowerCase()}:${b.region||'global'}`,b])).values()];
  const checked=report.companies.filter(c=>c.status!=='pending');
  const verified=boards.filter(b=>b.verification==='verified');
  return {companiesDiscovered:report.companies.length,companiesChecked:checked.length,
    companiesWithVerifiedBoards:report.companies.filter(c=>(c.boards||[]).some(b=>b.verification==='verified')).length,
    explicitBoardsFound:boards.length,boardsVerified:verified.length,boardVerificationsFailed:boards.filter(b=>b.verification==='failed').length,
    emptyBoardsUnconfirmed:boards.filter(b=>b.verification==='empty_unconfirmed').length,
    internshipListingsFound:verified.reduce((n,b)=>n+b.internshipCount,0),
    officialPagesRead:report.companies.filter(c=>(c.pages||[]).some(p=>p.kind==='official'&&p.ok)).length,
    careerPagesRead:report.companies.flatMap(c=>c.pages||[]).filter(p=>p.kind==='career'&&p.ok).length,
    databaseWrites:0,listingsPublished:0,
    companyOutcomes:Object.fromEntries([...new Set(checked.map(c=>c.status))].map(status=>[status,checked.filter(c=>c.status===status).length]))};
}

const cell=value=>String(value??'').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
export function markdownReport(report) {
  const totals=summarize(report);
  const lines=[`# Applyra Wikidata discovery — ${report.realData?'REAL read-only run':'SIMULATED UNIT TEST'}`,'',`Run: ${report.runId}`,`Started: ${report.startedAt}`,`Finished: ${report.finishedAt||'in progress'}`,'',
    report.realData?'**These are real public-data results, not synthetic fixtures. No Supabase connection, production writes, publication, scheduling or deployment.**':'**Synthetic unit-test data only. Not real discovery evidence.**','',
    `Selection: ${report.selection}`,'','## Counts','',...Object.entries(totals).filter(([,v])=>typeof v==='number').map(([k,v])=>`- ${k}: ${v}`),'',
    'Counts are observed matches under the existing importer classifier, not guaranteed current vacancies. Failed/blocked pages are unknown coverage, not zero internships. Wikidata CC0 does not license employer content. All board publication/storage permissions remain unreviewed.','',
    '## Verified boards','', '| Company | ATS | Actual board ID | Internships/student roles | All published jobs | Evidence |','|---|---|---|---:|---:|---|'];
  for(const company of report.companies)for(const board of company.boards||[])if(board.verification==='verified')lines.push(`| ${cell(company.company)} | ${board.provider} | ${cell(board.boardId)} | ${board.internshipCount} | ${board.publishedListings} | ${cell(board.evidenceUrl)} |`);
  if(!totals.boardsVerified)lines.push('| No boards verified | — | — | — | — | — |');
  lines.push('','## All companies','', '| # | Company | Wikidata | Official website statement | Outcome | Board IDs / counts |','|---:|---|---|---|---|---|');
  report.companies.forEach((company,i)=>lines.push(`| ${i+1} | ${cell(company.company)} | ${company.wikidataId} | ${cell(company.officialWebsite)} | ${cell(company.status)} | ${cell((company.boards||[]).map(b=>`${b.provider}/${b.boardId}: ${b.verification}, ${b.internshipCount??'unknown'}`).join('; '))} |`));
  lines.push('','## Coverage limits','',
    'Only one Wikidata official-site statement and at most two explicitly linked career pages per company were checked. Public HTTPS only. Robots exclusions, clear anti-automation terms, access errors, unsafe redirects and unsupported ATSs are not bypassed. JavaScript is not executed. Labels/official sites can be stale or misclassified in Wikidata. This is a bounded convenience sample, not a census or proof of absence.',
    '', 'A pipeline-compatible feed is exported alongside this report. It is not installed in Supabase. Before enabling recurring imports or publication, establish employer/ATS/partner permissions separately.');
  return lines.join('\n')+'\n';
}

export async function runResearch({reportFile,limit=100,resume=false,retryRedirects=false,wikidataCache,companiesProvider=wikidataCompanies,inspector=inspectCompany,
  verifier=verifyBoard,log=console.log}={}) {
  let report;
  if(resume) {
    report=JSON.parse(await readFile(reportFile,'utf8'));
    if(report.realData!==true || report.dryRun!==true || !Array.isArray(report.companies))throw new ImporterError('Not a real dry-run checkpoint.');
  } else {
    const seed=await companiesProvider({limit,cacheFile:wikidataCache,cacheOutput:reportFile.slice(0,-extname(reportFile).length)+'.wikidata-cache.json',onProgress:event=>log(JSON.stringify(event))});
    report={version:1,runId:`wikidata-${new Date().toISOString().replace(/[:.]/g,'-')}`,
      realData:companiesProvider===wikidataCompanies && inspector===inspectCompany && verifier===verifyBoard,dryRun:true,startedAt:new Date().toISOString(),
      selection:seed.selection,query:seed.search,wikidataRequests:seed.requests,rejectedEntities:seed.rejected,
      companies:seed.companies.map(c=>({...c,status:'pending',boards:[]}))};
  }
  if(retryRedirects)report.finishedAt=null;
  if(retryRedirects)for(const company of report.companies)if(/^robots_http_30[12378]$/.test(company.status) && !company.redirectRetryAt) {
    company.previousAttempts=[...(company.previousAttempts||[]),{status:company.status,checkedAt:company.checkedAt,pages:company.pages}];
    company.status='pending';company.redirectRetryAt=new Date().toISOString();
  }
  const base=reportFile.slice(0,-extname(reportFile).length);const client=publicCareerClient();const boardCache=new Map();
  for(const company of report.companies)for(const board of company.boards||[])if(board.checkedAt)boardCache.set(`${board.provider}:${board.boardId.toLowerCase()}:${board.region||'global'}`,board);
  async function save() {
    report.summary=summarize(report);
    await mkdir(dirname(reportFile),{recursive:true,mode:0o700});
    await writeFile(reportFile+'.tmp',JSON.stringify(report,null,2)+'\n',{mode:0o600});await rename(reportFile+'.tmp',reportFile);
    await writeFile(base+'.md',markdownReport(report),{mode:0o600});
    await writeFile(base+'.feed.json',JSON.stringify(pipelineFeed(report),null,2)+'\n',{mode:0o600});
  }
  await save();
  for(let i=0;i<report.companies.length;i++) {
    const company=report.companies[i];if(company.status!=='pending')continue;
    let checked;
    try {checked=await inspector(company,{client});}catch{checked={...company,status:'inspection_failed',boards:[],pages:[]};}
    const verified=[];
    for(const board of checked.boards||[]) {
      const key=`${board.provider}:${board.boardId.toLowerCase()}:${board.region||'global'}`;
      const cached=boardCache.get(key);
      const result=cached?{...board,...cached,evidenceUrl:board.evidenceUrl,company:company.company}:await verifier(board);
      boardCache.set(key,result);verified.push(result);
    }
    report.companies[i]={...checked,boards:verified,checkedAt:new Date().toISOString()};
    await save();
    log(JSON.stringify({kind:'company_checked',position:i+1,total:report.companies.length,company:company.company,
      status:checked.status,boards:verified.map(b=>({provider:b.provider,boardId:b.boardId,verification:b.verification,internships:b.internshipCount}))}));
  }
  report.finishedAt=new Date().toISOString();await save();log(JSON.stringify(report.summary));return report;
}

export async function main(args=process.argv.slice(2)) {
  try {
    let limit=100;let reportFile='reports/wikidata-discovery.json';let resume=false;let retryRedirects=false;let wikidataCache;
    for(let i=0;i<args.length;i++) {
      if(args[i]==='--help'){console.log('Usage: npm run internships:wikidata -- [--limit 1..100] [--report reports/NAME.json] [--resume] [--retry-redirects] [--wikidata-cache FILE]\nAlways a real-data read-only dry run. A cache must contain real Wikidata entity responses captured within 24h. --retry-redirects retries only prior robots 3xx skips, once, when resuming. No credentials or database connection. Writes only local ignored reports and an unapproved pipeline-compatible feed.');return 0;}
      if(args[i]==='--resume')resume=true;
      else if(args[i]==='--retry-redirects')retryRedirects=true;
      else if(args[i]==='--limit' && /^\d+$/.test(args[i+1]||''))limit=Number(args[++i]);
      else if(args[i]==='--report' && args[i+1])reportFile=args[++i];
      else if(args[i]==='--wikidata-cache' && args[i+1])wikidataCache=args[++i];
      else throw new ImporterError('Unknown/incomplete argument. There is no --write option.');
    }
    reportFile=resolve(reportFile);
    if(limit<1||limit>100||!reportFile.startsWith(resolve('reports')+sep)||!reportFile.endsWith('.json'))throw new ImporterError('Use a limit of 1–100 and a JSON report path under reports/.');
    if(wikidataCache && (!resolve(wikidataCache).startsWith(resolve('reports')+sep)||!wikidataCache.endsWith('.json')))throw new ImporterError('Wikidata caches must be JSON response files inside reports/.');
    if(retryRedirects&&!resume)throw new ImporterError('--retry-redirects requires --resume.');
    await runResearch({reportFile,limit,resume,retryRedirects,wikidataCache});return 0;
  }catch(error){console.error(error instanceof ImporterError?error.message:'Discovery did not complete. Raw diagnostics suppressed; use the saved checkpoint to resume.');return 1;}
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)process.exitCode=await main();
