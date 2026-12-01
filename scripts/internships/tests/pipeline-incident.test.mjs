// Offline regression of the November 29/30 incident. No credentials or production writes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { normalized } from '../common.mjs';
import { PipelineDatabaseError, failureCode, main, needsAttention, rpc, runPipeline, runPipelineBatches } from '../pipeline.mjs';
import { batchDatabase } from './helpers/batch-database.mjs';
const noop=()=>{};
const guard={code:'P0001',message:'Source count fell by more than 25 percent; manual investigation required'};
const batch=(n=100,extra={})=>({runId:randomUUID(),sources:0,boards:n,refreshed:n,published:n,failures:0,failuresByCode:{},...extra});

test('only the exact confirmed source-count guard is classified as a safety hold; writes never retry',async()=>{
  for(const[action,error,expected]of [['refresh',guard,'source_count_collapsed'],['ingest',guard,'database_outcome_unknown'],['refresh',{...guard,code:'57014'},'database_outcome_unknown'],['refresh',{code:'P0001',message:'PRIVATE SECRET'},'database_outcome_unknown'],['refresh',{code:'PRIVATE SECRET',message:guard.message},'database_outcome_unknown']]){
    let calls=0;await assert.rejects(rpc({rpc:async()=>{calls++;return{data:null,error};}},action),e=>{
      assert.ok(e instanceof PipelineDatabaseError);assert.equal(failureCode(e),expected);assert.doesNotMatch(JSON.stringify(e)+e.message,/PRIVATE SECRET/);return true;});assert.equal(calls,1);
  }
  let calls=0;await assert.rejects(rpc({rpc:async()=>{calls++;throw Error('PRIVATE TOKEN');}},'refresh'),e=>failureCode(e)==='database_outcome_unknown'&&!JSON.stringify(e).includes('PRIVATE'));assert.equal(calls,1);
  assert.equal(needsAttention({boards:50,failures:2,failuresByCode:{source_count_collapsed:2}}),false);
  assert.equal(needsAttention({boards:50,failures:1,failuresByCode:{database_outcome_unknown:1}}),true);
});

test('catch-up processes 1,000 synthetic boards as ten sequential bounded batches with checkpoints',async()=>{
  let active=0,max=0;const calls=[],checkpoints=[];let clock=0;
  const result=await runPipelineBatches({batchCount:10,boardLimit:100,budgetMs:1200000,sourceLimit:5,now:()=>clock,
    checkpoint:async r=>checkpoints.push(r),run:async args=>{active++;max=Math.max(max,active);calls.push(args);clock+=100000;await Promise.resolve();active--;return batch();}});
  assert.equal(result.boards,1000);assert.equal(result.refreshed,1000);assert.equal(result.batches,10);assert.equal(result.runIds.length,10);assert.equal(new Set(result.runIds).size,10);assert.equal(checkpoints.length,10);assert.equal(checkpoints[0].boards,100);assert.equal(checkpoints[9].boards,1000);assert.equal(max,1);
  assert.equal(calls[0].sourceLimit,5);assert.ok(calls.slice(1).every(c=>c.sourceLimit===0));assert.deepEqual(calls.map(c=>c.budgetMs),Array.from({length:10},(_,i)=>1200000-i*100000));
});

test('shared time budget, pause, drained queue and unknown writes stop catch-up without retries',async()=>{
  let clock=0,calls=0;const timed=await runPipelineBatches({batchCount:10,now:()=>clock,run:async()=>{calls++;clock+=650000;return batch();}});assert.equal(calls,2);assert.equal(timed.timeBudgetReached,true);
  for(const answer of [batch(0),batch(0,{paused:true,runId:null}),batch(100,{failures:1,failuresByCode:{database_outcome_unknown:1}})]){
    let called=0;const reports=[];const r=await runPipelineBatches({batchCount:10,run:async()=>{called++;return answer;},checkpoint:async r=>reports.push(r)});
    assert.equal(called,1);assert.equal(reports.length,1);assert.equal(r.boards,answer.boards);
    if(answer.paused)assert.equal(r.stoppedForPause,true);else if(answer.failures)assert.equal(r.stoppedForAttention,true);else assert.equal(r.queueDrained,true);
  }
  const checkpoints=[];let rounds=0;await assert.rejects(runPipelineBatches({batchCount:3,checkpoint:async r=>checkpoints.push(r),run:async()=>{if(++rounds===2)throw Error('synthetic fatal');return batch();}}));assert.equal(rounds,2);assert.equal(checkpoints[0].boards,100,'completed batch remains checkpointed after later failure');
});

test('CLI rejects unsafe catch-up limits before creating a backend client',async()=>{
  for(const args of [['run','--write','--batch-count','11'],['run','--write','--budget-minutes','21'],['run','--batch-count','10'],['status','--batch-count','2'],['run','--write','--board-limit','101']])
    assert.equal(await main({args,createClient:()=>assert.fail('Invalid command accessed backend'),log:noop,logError:noop}),1);
});

test('real PostgreSQL reproduces both count guards, preserves 2,000+ rows/RLS/Stripe/students, and continues healthy work',async t=>{
  const{db,call,publicRows}=await batchDatabase();t.after(()=>db.close());
  const policy={status:'approved',scope:'all_records',discover:true,apiAccess:true,store:true,publish:true,evidence:'SYNTHETIC TEST PERMISSION ONLY',reviewedBy:'Synthetic test',expiresAt:'2099-01-01T00:00:00Z'};
  const source={id:'incident_fixture',kind:'json_feed',url:'https://feeds.example.com/fixture.json',enabled:true,autoOnboard:true,intervalHours:24,boardIntervalHours:24,policy};
  await call({},'set_control',{importsPaused:false,publishingPaused:false,confirm:'enable-automatic-publishing',reason:'Isolated synthetic test only'});
  const seedRun=randomUUID();await call({},'start',{runId:seedRun});await call({},'configure',{config:{version:1,sources:[source],boards:[]}});await call({},'claim_sources',{runId:seedRun,limit:1});
  const fixtures=[{company:'Synthetic Inversion Count Scenario',provider:'greenhouse',boardId:'fixture_count_84',total:84,count:7,nextTotal:52,nextCount:7},
    {company:'Synthetic Co-op Count Scenario',provider:'greenhouse',boardId:'fixture_count_7',total:7,count:7,nextTotal:4,nextCount:4},
    {company:'Synthetic Healthy Employer',provider:'ashby',boardId:'fixture_healthy',total:10,count:1,nextTotal:10,nextCount:1}];
  await call({},'ingest',{runId:seedRun,sourceId:source.id,complete:true,candidates:fixtures.map(f=>({...f,careerUrl:`https://example.com/${f.boardId}`,region:'global'}))});
  const boards=await call({},'claim_boards',{runId:seedRun,limit:3});assert.equal(boards.length,3);
  const snapshot=(f,current=false)=>({complete:true,total:current?f.nextTotal:f.total,rows:Array.from({length:current?f.nextCount:f.count},(_,i)=>normalized({externalId:`${f.boardId}_${i}`,title:'Synthetic Engineering Intern',sourceUrl:`https://example.com/${f.boardId}/${i}`,applicationUrl:`https://example.com/apply/${f.boardId}/${i}`}))});
  let tick=0;for(const board of boards){const f=fixtures.find(f=>f.boardId===board.boardId);await call({},'refresh',{runId:seedRun,boardId:board.id,startedAt:new Date(Date.now()+(++tick)).toISOString(),snapshot:snapshot(f)});}
  await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,opportunity_type,description,source_url,application_url,last_verified_at,is_approved)
    select 'lever','other_fixture','other_fixture_'||n,'Synthetic scale fixture','Intern','internship','','https://example.com/job/'||n,'https://example.com/apply/'||n,now(),true from generate_series(1,2000) n;
    update public.employer_boards set next_check_at=now(),lease=null,lease_until=null;`);
  const fingerprint=async()=>({
    students:(await db.query('select * from auth.users order by id')).rows,profiles:(await db.query('select * from public.profiles order by user_id')).rows,
    bookmarks:(await db.query('select * from public.saved_internships order by internship_id')).rows,
    protectedRows:(await db.query("select * from public.internships where board_id<>'fixture_healthy' order by id")).rows,
    policies:(await db.query('select * from pg_policies order by schemaname,tablename,policyname')).rows,
    observations:(await db.query('select * from public.internship_missing_observations order by internship_id')).rows,
  });const before=await fingerprint();const rowCount=(await db.query('select count(*)::int n from public.internships')).rows[0].n;assert.ok(rowCount>=2000);
  const client={async rpc(_name,{p_action,p_payload}){try{return{data:await call({},p_action,p_payload),error:null};}catch(e){return{data:null,error:{code:e.code,message:e.message}};}}};const logs=[];
  const result=await runPipeline({client,sourceLimit:0,boardLimit:3,log:l=>logs.push(JSON.parse(l)),collectBoard:async b=>snapshot(fixtures.find(f=>f.boardId===b.boardId),true)});
  assert.equal(result.failuresByCode.source_count_collapsed,2);assert.equal(result.failuresByCode.database_outcome_unknown,undefined);assert.equal(result.refreshed,1);assert.equal(result.closed,0);assert.equal(needsAttention(result),false);
  assert.deepEqual(await fingerprint(),before);assert.equal((await db.query('select count(*)::int n from public.internships')).rows[0].n,rowCount);
  assert.equal((await db.query("select count(*)::int n from public.internships where board_id='stripe' and is_active and is_approved")).rows[0].n,21);
  const held=(await db.query("select board_id,last_error,source_listing_count from public.employer_boards b join public.internship_import_boards i using(provider,board_id) where b.last_error is not null order by board_id")).rows;
  assert.deepEqual(held.map(r=>r.last_error),['validation_failed','validation_failed']);assert.deepEqual(held.map(r=>r.source_listing_count),[7,84]);
  assert.equal(logs.filter(l=>l.kind==='board_source_collapsed'&&l.databaseCode==='P0001').length,2);
  const publicCount=(await publicRows('anon')).length;assert.equal(publicCount,rowCount);assert.equal((await publicRows('authenticated')).length,publicCount);
});
