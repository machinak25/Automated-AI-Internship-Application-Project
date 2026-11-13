// Read-only 50-company pilot. No dotenv, credentials, Supabase client or write mode.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve,dirname,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {directoryRows,selectedBoards,DIRECTORY_ATTRIBUTION} from './directory.mjs';
import {importers} from './runner.mjs';
import {apiGetter,pacedFetcher} from './source-http.mjs';
import {ImporterError,validateSnapshot,safeErrorMessage} from './common.mjs';

const CSV_FILE='lastroundai-ats-company-directory-2026-08.csv';
const pendingPolicy=()=>({status:'pending',scope:'discovery_only',discover:false,apiAccess:false,store:false,publish:false,
  evidence:'Directory metadata is CC BY 4.0. Employer listing storage/republication must be reviewed separately.',reviewedBy:'',expiresAt:null});

export async function checkDirectoryBoard(board,{adapter=importers[board.provider],get=apiGetter({deadline:Date.now()+900000}),now=Date.now}={}) {
  const checkedAt=new Date(now()).toISOString();
  try {
    const snapshot=await adapter(board,{get});
    if(snapshot?.complete!==true||!Array.isArray(snapshot.rows)||!Number.isSafeInteger(snapshot.total)||snapshot.total<0||snapshot.rows.length>snapshot.total)throw new ImporterError('Invalid or incomplete source snapshot.');
    if(snapshot.rows.length)validateSnapshot(snapshot);
    const listed=snapshot.rows.filter(row=>!row.application_deadline||Date.parse(row.application_deadline)>now());
    const jobs=listed.map(({external_id,title,location,work_mode,category,opportunity_type,source_url,application_url,published_at,application_deadline})=>({
      provider:board.provider,boardId:board.boardId,company:board.company,external_id,title,location,work_mode,category,opportunity_type,
      source_url,application_url,published_at,application_deadline,observedAt:checkedAt,
    }));
    return {...board,status:snapshot.total>0?'verified':'empty_unconfirmed',reason:null,checkedAt,publishedListings:snapshot.total,
      matchedBeforeDeadlineFilter:snapshot.rows.length,elapsedDeadlines:snapshot.rows.length-listed.length,internshipCount:jobs.length,
      types:Object.fromEntries(['internship','co-op','student'].map(type=>[type,jobs.filter(j=>j.opportunity_type===type).length])),
      passesProductionSnapshotGuard:snapshot.total>0&&snapshot.rows.length>0,publicationPermission:'unreviewed',jobs};
  }catch(error){return {...board,status:'failed',checkedAt,publishedListings:null,internshipCount:null,jobs:[],reason:safeErrorMessage(error),publicationPermission:'unreviewed'};}
}

export function directorySummary(report) {
  const checked=report.boards.filter(b=>b.status!=='pending');const working=checked.filter(b=>b.status==='verified');
  const jobs=working.flatMap(b=>b.jobs||[]);const unique=new Map();const collisions=[];
  for(const job of jobs){const key=`${job.provider}:${job.external_id}`;const old=unique.get(key);
    if(old&&old.boardId!==job.boardId)collisions.push({provider:job.provider,externalId:job.external_id,boards:[old.boardId,job.boardId]});else unique.set(key,job);}
  const deduped=[...unique.values()];
  return {selectedCompanies:report.boards.length,companiesChecked:checked.length,workingBoards:working.length,
    failedBoards:checked.filter(b=>b.status==='failed').length,emptyUnconfirmedBoards:checked.filter(b=>b.status==='empty_unconfirmed').length,
    publishedSourceJobs:working.reduce((n,b)=>n+b.publishedListings,0),internshipStudentMatches:deduped.length,
    internships:deduped.filter(j=>j.opportunity_type==='internship').length,coops:deduped.filter(j=>j.opportunity_type==='co-op').length,
    studentRoles:deduped.filter(j=>j.opportunity_type==='student').length,
    excludedElapsedDeadlines:working.reduce((n,b)=>n+b.elapsedDeadlines,0),crossBoardIdCollisions:collisions.length,
    databaseWrites:0,listingsPublished:0,
    byProvider:Object.fromEntries(['greenhouse','lever','ashby'].map(provider=>[provider,{selected:report.boards.filter(b=>b.provider===provider).length,
      working:working.filter(b=>b.provider===provider).length,matches:deduped.filter(j=>j.provider===provider).length}]))};
}

export function preparedDirectoryFiles(report) {
  const working=report.boards.filter(b=>b.status==='verified');
  const sourceUrl=report.provenance.files.find(f=>f.file.endsWith('.csv')).url;
  const source={id:'lastround-pilot',kind:'csv_feed',adapter:'lastround-ats-directory',url:sourceUrl,enabled:false,autoOnboard:false,
    intervalHours:168,boardIntervalHours:24,policy:pendingPolicy(),attribution:DIRECTORY_ATTRIBUTION,
    boardAllowlist:working.map(({provider,boardId})=>({provider,boardId}))};
  return {
    feed:{version:1,next:null,companies:working.map(({company,provider,boardId,careerUrl,region})=>({company,provider,boardId,careerUrl,region})),
      provenance:{...report.provenance,attribution:DIRECTORY_ATTRIBUTION,publicationPermission:'unreviewed'}},
    legacy:{boards:working.map(({company,provider,boardId,region,checkedAt})=>({company,provider,boardId,region,enabled:false,accessReviewed:false,lastVerifiedAt:checkedAt})),
      attribution:DIRECTORY_ATTRIBUTION},
    sourceConfig:{version:1,sources:working.length?[source]:[],boards:[]},
    boardPolicies:{version:1,sources:[],boards:working.map(({provider,boardId})=>({provider,boardId,enabled:false,blocked:false,policy:pendingPolicy()}))},
  };
}

const cell=value=>String(value??'—').replace(/\|/g,'\\|').replace(/[\r\n]/g,' ');
export function directoryMarkdown(report) {
  const s=directorySummary(report);
  const lines=[`# Applyra: ${report.realData?'REAL public-API':'SYNTHETIC TEST'} 50-company directory pilot`,'',
    `Started: ${report.startedAt}`,`Completed: ${report.finishedAt||'in progress'}`,`Source commit: ${report.provenance.commit}`,'',
    `Directory credit: [LastRound AI](${DIRECTORY_ATTRIBUTION.study}), [CC BY 4.0](${DIRECTORY_ATTRIBUTION.licenseUrl}). ${DIRECTORY_ATTRIBUTION.changes}`,'',
    `Selection: ${report.selectionMethod}`,'','## Observed results','',
    ...Object.entries(s).filter(([,v])=>typeof v==='number').map(([key,value])=>`- ${key}: ${value}`),'',
    '| Provider | Selected | Working boards | Internship/student matches |','|---|---:|---:|---:|',
    ...Object.entries(s.byProvider).map(([provider,counts])=>`| ${provider} | ${counts.selected} | ${counts.working} | ${counts.matches} |`),'',
    'These are observations from complete public API snapshots, using the existing importer classifier. Known elapsed structured deadlines are excluded. Unknown deadlines remain unknown. Being published in an ATS is not a guarantee the employer is still accepting applications. Failed boards have unknown counts, not zero vacancies. No Supabase connection, publication, scheduling, deployment or purchases.','',
    '## All 50 company results','',
    '| # | Company (directory name) | Provider | Actual board ID | Status | All published jobs | Internships | Co-ops | Student roles | Total matches | Checked UTC |','|---:|---|---|---|---|---:|---:|---:|---:|---:|---|'];
  report.boards.forEach((b,i)=>lines.push(`| ${i+1} | ${cell(b.company)} | ${b.provider} | ${cell(b.boardId)} | ${b.status} | ${b.publishedListings??'unknown'} | ${b.types?.internship??'unknown'} | ${b.types?.['co-op']??'unknown'} | ${b.types?.student??'unknown'} | ${b.internshipCount??'unknown'} | ${b.checkedAt||'—'} |`));
  lines.push('','## Failed or empty boards','');
  for(const b of report.boards.filter(b=>['failed','empty_unconfirmed'].includes(b.status)))lines.push(`- ${b.company} (${b.provider}/${b.boardId}): ${b.reason||'HTTP/API snapshot returned no published jobs; board identity/closure is not confirmed.'}`);
  lines.push('','## Matching published opportunities','', '| Company | Opportunity | Type | Location | Employer application URL |','|---|---|---|---|---|');
  const seen=new Set();
  for(const b of report.boards)for(const j of b.jobs||[]){const key=`${j.provider}:${j.external_id}`;if(seen.has(key))continue;seen.add(key);
    lines.push(`| ${cell(j.company)} | ${cell(j.title)} | ${j.opportunity_type} | ${cell(j.location)} | ${cell(j.application_url)} |`);}
  lines.push('','## Preparation and permission boundary','',
    'The accompanying .feed.json, .boards.json, .source-config.json and .board-policies.json reuse the existing pipeline. All prepared board flags are disabled/unreviewed; the directory source is discovery-only. CC BY 4.0 licenses the directory metadata, not an automatic grant to republish each employer job description. Review the applicable storage/publication permission before enabling those board policies. Re-fetch listings with the existing importer after approval; this local metadata report is not a production write payload.');
  return lines.join('\n')+'\n';
}

export async function runDirectoryPilot({sourceDir='reports/ats-directory-source',selectionFile='config/internship-directory-pilot.json',
  reportFile='reports/ats-directory-pilot.json',resume=false,retryBoard,checker=checkDirectoryBoard,fetcher=fetch,log=console.log}={}) {
  let report;
  if(resume){report=JSON.parse(await readFile(reportFile,'utf8'));if(report.realData!==true||report.dryRun!==true||report.boards?.length!==50)throw new ImporterError('Invalid real pilot checkpoint.');}
  else {
    const [csv,license,provenanceText,selectionText]=await Promise.all([readFile(resolve(sourceDir,CSV_FILE),'utf8'),readFile(resolve(sourceDir,'LICENSE'),'utf8'),
      readFile(resolve(sourceDir,'provenance.json'),'utf8'),readFile(resolve(selectionFile),'utf8')]);
    if(!/Creative Commons Attribution 4\.0/.test(license)||!license.includes(DIRECTORY_ATTRIBUTION.study))throw new ImporterError('Directory license/attribution does not match the reviewed source.');
    const provenance=JSON.parse(provenanceText);const selection=JSON.parse(selectionText);
    if(provenance.commit!==selection.sourceCommit||!/^[0-9a-f]{40}$/.test(provenance.commit))throw new ImporterError('Selection/source commit mismatch.');
    const rows=directoryRows(csv);
    report={version:1,realData:checker===checkDirectoryBoard&&fetcher===fetch,dryRun:true,startedAt:new Date().toISOString(),
      selectionMethod:selection.selectionMethod,attribution:DIRECTORY_ATTRIBUTION,
      provenance:{...provenance,csvSha256:createHash('sha256').update(csv).digest('hex'),directoryRows:rows.length,
        unsupportedDottedIdentifiers:rows.filter(row=>!row.compatibleWithCurrentImporter).length},boards:selectedBoards(rows,selection)};
  }
  if(retryBoard) {
    const board=report.boards.find(b=>`${b.provider}:${b.boardId}`===retryBoard);
    if(!resume||!board||!['failed','empty_unconfirmed'].includes(board.status))throw new ImporterError('Retry must target a failed/empty board already in the original resumed 50-company selection.');
    board.previousAttempts=[...(board.previousAttempts||[]),{status:board.status,checkedAt:board.checkedAt,reason:board.reason}];
    board.status='pending';report.finishedAt=null;
  }
  const base=reportFile.slice(0,-extname(reportFile).length);
  const transport=pacedFetcher(fetcher,{intervalMs:1200});
  async function save() {
    report.summary=directorySummary(report);await mkdir(dirname(resolve(reportFile)),{recursive:true,mode:0o700});
    await writeFile(reportFile+'.tmp',JSON.stringify(report,null,2)+'\n',{mode:0o600});await rename(reportFile+'.tmp',reportFile);
    await writeFile(base+'.md',directoryMarkdown(report),{mode:0o600});
    const files=preparedDirectoryFiles(report);
    for(const [key,suffix]of [['feed','feed'],['legacy','boards'],['sourceConfig','source-config'],['boardPolicies','board-policies']])
      await writeFile(base+'.'+suffix+'.json',JSON.stringify(files[key],null,2)+'\n',{mode:0o600});
  }
  await save();
  for(let i=0;i<report.boards.length;i++) {
    const board=report.boards[i];if(board.status!=='pending')continue;
    const get=apiGetter({fetcher:transport,deadline:Date.now()+900000});
    const result=await checker(board,{get});report.boards[i]=result;await save();
    log(JSON.stringify({company:i+1,of:50,name:result.company,provider:result.provider,boardId:result.boardId,status:result.status,
      published:result.publishedListings,internships:result.types?.internship??null,coops:result.types?.['co-op']??null,studentRoles:result.types?.student??null,matches:result.internshipCount,reason:result.reason}));
  }
  report.finishedAt=new Date().toISOString();await save();log(JSON.stringify(report.summary));return report;
}

export async function main(args=process.argv.slice(2)) {
  try {
    const options={};
    for(let i=0;i<args.length;i++) {
      if(args[i]==='--help'){console.log('Usage: npm run internships:directory -- [--resume] [--retry-board provider:ID] [--source-dir reports/DIR] [--selection config/FILE.json] [--report reports/FILE.json]\nAlways read-only public API verification of exactly 50 preselected companies. No credentials or database access. Prepared boards stay disabled. Source files must already be downloaded with pinned provenance and license.');return 0;}
      if(args[i]==='--resume')options.resume=true;
      else if(['--source-dir','--selection','--report','--retry-board'].includes(args[i])&&args[i+1])options[{'--source-dir':'sourceDir','--selection':'selectionFile','--report':'reportFile','--retry-board':'retryBoard'}[args[i]]]=args[++i];
      else throw new ImporterError('Unknown argument; there is no write/publish option.');
    }
    options.reportFile=resolve(options.reportFile||'reports/ats-directory-pilot.json');
    if(!options.reportFile.startsWith(resolve('reports')+sep)||!options.reportFile.endsWith('.json'))throw new ImporterError('Report must be JSON inside the Git-ignored reports directory.');
    await runDirectoryPilot(options);return 0;
  }catch(error){console.error(safeErrorMessage(error));return 1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)process.exitCode=await main();
