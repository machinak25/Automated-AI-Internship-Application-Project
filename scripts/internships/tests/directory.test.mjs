import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {directoryRows,selectedBoards,directoryFeedRows,DIRECTORY_ATTRIBUTION} from '../directory.mjs';
import {checkDirectoryBoard,directorySummary,preparedDirectoryFiles} from '../directory-pilot.mjs';
import {discover} from '../discovery.mjs';
import {validateConfig} from '../source-policy.mjs';
import {normalized} from '../common.mjs';

const csv='ats_vendor,company_name,board_slug,last_crawled\n'+Array.from({length:50},(_,i)=>`${['greenhouse','lever','ashby'][i%3]},SYNTHETIC COMPANY ${i},fixture_${i},2026-08-01`).join('\n');
const rows=directoryRows(csv);const selection={version:1,boards:rows.map(({provider,boardId,company})=>({provider,boardId,company}))};
const board=rows[0];const row=normalized({externalId:'fixture_id',title:'Engineering Intern',sourceUrl:'https://example.com/job',applicationUrl:'https://example.com/apply'});
const sourceUrl='https://raw.githubusercontent.com/fyrosofttech/lastroundai-hiring-data/'+'a'.repeat(40)+'/ats-directory/lastroundai-ats-company-directory-2026-08.csv';

test('directory mapping preserves real identifiers, quoted names, dates and attribution',()=>{
  assert.equal(rows.length,50);assert.equal(rows[0].careerUrl,'https://job-boards.greenhouse.io/fixture_0');
  assert.equal(DIRECTORY_ATTRIBUTION.license,'CC-BY-4.0');
  const quoted=directoryRows('ats_vendor,company_name,board_slug,last_crawled\nlever,"SYNTHETIC, Inc.",given_id,2026-08-01');
  assert.equal(quoted[0].company,'SYNTHETIC, Inc.');
  assert.throws(()=>directoryRows(csv+'\nlever,Incomplete'));
  assert.throws(()=>directoryRows(csv+'\nlever,Duplicate,fixture_1,2026-08-01'));
});

test('dotted source identifiers are recorded without weakening existing importer/SQL restrictions',()=>{
  const dotted=directoryRows('ats_vendor,company_name,board_slug,last_crawled\nlever,SYNTHETIC,fixture.example,2026-08-01');
  assert.equal(dotted[0].boardId,'fixture.example');assert.equal(dotted[0].compatibleWithCurrentImporter,false);
  const badRows=[...rows];badRows[0]=dotted[0];
  assert.throws(()=>selectedBoards(badRows,{version:1,boards:badRows.map(({provider,boardId})=>({provider,boardId}))}));
});

test('50-company selection rejects guesses, duplicates, Stripe and source/name mismatches',()=>{
  assert.equal(selectedBoards(rows,selection).length,50);
  for(const changed of [
    {...selection,boards:selection.boards.slice(0,49)},
    {...selection,boards:selection.boards.map((b,i)=>i===0?{...b,boardId:'invented'}:b)},
    {...selection,boards:selection.boards.map((b,i)=>i===0?selection.boards[1]:b)},
    {...selection,boards:selection.boards.map((b,i)=>i===0?{...b,company:'Incorrect'}:b)},
  ])assert.throws(()=>selectedBoards(rows,changed));
  const stripe=[...rows];stripe[0]={...stripe[0],company:'Stripe'};assert.throws(()=>selectedBoards(stripe,selection));
});

test('directory adapter filters a reviewed allowlist and cannot grant job-content publication',async()=>{
  const allowlist=selection.boards.slice(0,3);assert.equal(directoryFeedRows(csv,allowlist).length,3);
  assert.throws(()=>directoryFeedRows(csv,[{provider:'lever',boardId:'not_in_file'}]));
  const policy={status:'approved',scope:'discovery_only',discover:true,apiAccess:false,store:false,publish:false,
    evidence:'SYNTHETIC REVIEW OF CC-BY DIRECTORY',reviewedBy:'Test fixture',expiresAt:'2099-01-01T00:00:00Z'};
  const source={id:'fixture-directory',kind:'csv_feed',adapter:'lastround-ats-directory',url:sourceUrl,enabled:true,autoOnboard:false,
    intervalHours:168,boardIntervalHours:24,boardAllowlist:allowlist,policy};
  const found=await discover(source,{sleep:async()=>{},fetcher:async()=>new Response(csv)});
  assert.equal(found.candidates.length,3);assert.equal(found.candidates[0].policy,undefined);
  assert.throws(()=>validateConfig({version:1,sources:[{...source,autoOnboard:true}],boards:[]}));
  assert.throws(()=>validateConfig({version:1,sources:[{...source,policy:{...policy,store:true,publish:true,scope:'all_records'}}],boards:[]}));
});

test('complete internship snapshots exclude only explicit elapsed deadlines and keep unknown facts',async()=>{
  const result=await checkDirectoryBoard({...board,reason:'Previous attempt failed'},{adapter:async()=>({complete:true,total:3,rows:[row,{...row,external_id:'expired',application_deadline:'2000-01-01T00:00:00Z'}]})});
  assert.equal(result.status,'verified');assert.equal(result.internshipCount,1);assert.equal(result.elapsedDeadlines,1);
  assert.equal(result.reason,null);
  assert.equal(result.jobs[0].location,null);assert.equal(result.jobs[0].description,undefined);assert.equal(result.publicationPermission,'unreviewed');
  const zero=await checkDirectoryBoard(board,{adapter:async()=>({complete:true,total:10,rows:[]})});assert.equal(zero.status,'verified');assert.equal(zero.internshipCount,0);assert.equal(zero.passesProductionSnapshotGuard,false);
  const empty=await checkDirectoryBoard(board,{adapter:async()=>({complete:true,total:0,rows:[]})});assert.equal(empty.status,'empty_unconfirmed');
});

test('partial, invalid and failed boards have unknown counts and never become future import candidates',async()=>{
  for(const adapter of [async()=>({complete:false,total:2,rows:[row]}),async()=>({complete:true,total:0,rows:[row]}),async()=>{throw new Error('RAW PRIVATE KEY');}]) {
    const result=await checkDirectoryBoard(board,{adapter});assert.equal(result.status,'failed');assert.equal(result.internshipCount,null);assert.ok(!result.reason.includes('PRIVATE KEY'));
    const files=preparedDirectoryFiles({boards:[result],provenance:{files:[{file:'source.csv',url:sourceUrl}]}});
    assert.equal(files.feed.companies.length,0);assert.equal(files.sourceConfig.sources.length,0);
  }
});

test('successful pilot artifacts remain disabled with pending policies and zero database writes',async()=>{
  const checked=await checkDirectoryBoard(board,{adapter:async()=>({complete:true,total:1,rows:[row]})});
  const report={boards:[checked],provenance:{files:[{file:'source.csv',url:sourceUrl}]}};
  const files=preparedDirectoryFiles(report);
  assert.equal(files.legacy.boards[0].enabled,false);assert.equal(files.legacy.boards[0].accessReviewed,false);
  assert.equal(files.boardPolicies.boards[0].policy.publish,false);assert.equal(files.sourceConfig.sources[0].policy.scope,'discovery_only');
  validateConfig(files.sourceConfig);validateConfig(files.boardPolicies);
  assert.equal(directorySummary(report).databaseWrites,0);assert.equal(directorySummary(report).internships,1);
});

test('pilot CLI does not load credential files or a database client',async()=>{
  const pkg=JSON.parse(await readFile(new URL('../../../package.json',import.meta.url),'utf8'));assert.equal(pkg.scripts['internships:directory'],'node scripts/internships/directory-pilot.mjs');
  const source=await readFile(new URL('../directory-pilot.mjs',import.meta.url),'utf8');assert.doesNotMatch(source,/createBackendClient|from ['"].*backend|\.rpc\(/);
});
