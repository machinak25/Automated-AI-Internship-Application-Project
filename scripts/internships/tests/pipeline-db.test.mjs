// Real PostgreSQL/PLpgSQL in memory. NO Supabase connection or environment files.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { normalized } from '../common.mjs';

test('database pipeline: authorization, automatic publication, RLS, audit and safe closure',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to anon,authenticated,service_role;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;`);
  const sql=async name=>db.exec(await readFile(new URL('../../../supabase/'+name,import.meta.url),'utf8'));
  await sql('migrations/0003_internship_discovery.sql');
  await sql('migrations/0004_importer_safety.sql');
  // Exercise the preexisting real 0004 regression script locally, including its rollback.
  await sql('tests/importer_safety.sql');
  await db.exec(`insert into public.internships(provider,board_id,external_id,company,title,category,opportunity_type,description,source_url,application_url,last_verified_at,is_approved)
    values('greenhouse','legacy_fixture','legacy_fixture','Legacy Fixture','Intern','engineering','internship','Legacy','https://example.com/job','https://example.com/apply',now(),true);`);
  const legacyId=(await db.query('select id from public.internships')).rows[0].id;
  await sql('migrations/0005_automated_internship_pipeline.sql');
  await sql('migrations/0005_automated_internship_pipeline.sql'); // Repeatable like existing migrations.
  const call=async(action,payload={})=>(await db.query('select public.internship_pipeline($1,$2::jsonb) result',[action,JSON.stringify(payload)])).rows[0].result;
  const scalar=async query=>Number((await db.query(query)).rows[0].n);
  const policy={status:'approved',scope:'all_records',discover:true,apiAccess:true,store:true,publish:true,evidence:'SYNTHETIC CONTRACT: all records, full storage and republication',reviewedBy:'Synthetic operator',expiresAt:'2099-01-01T00:00:00Z'};
  const source={id:'synthetic_feed',kind:'json_feed',url:'https://feeds.example.com/employers.json',enabled:true,autoOnboard:true,intervalHours:24,boardIntervalHours:24,policy};
  const config={version:1,sources:[source],boards:[]};
  const runId=randomUUID();await call('start',{runId});
  let board;
  const snapshot=n=>({complete:true,total:n,rows:Array.from({length:n},(_,i)=>normalized({externalId:`fixture_${i}`,title:'Engineering Intern',description:'Synthetic description',sourceUrl:`https://example.com/job/${i}`,applicationUrl:`https://example.com/apply/${i}`}))});
  let tick=0;
  async function lease() {
    await db.query('update public.employer_boards set next_check_at=now(),lease=null,lease_until=null where id=$1',[board.id]);
    const claimed=await call('claim_boards',{runId,limit:1});assert.equal(claimed[0]?.id,board.id);
  }
  const refresh=async snap=>call('refresh',{runId,boardId:board.id,startedAt:new Date(Date.now()+(++tick)).toISOString(),snapshot:snap});
  const publicCount=async role=>{
    await db.exec(`set role ${role}`);
    try {return await scalar('select count(*) n from public.internships');} finally {await db.exec('reset role');}
  };
  await t.test('migration preserves legacy IDs and approval flags; 0004 safeguards still pass',async()=>{
    const legacy=(await db.query('select * from public.internships where id=$1',[legacyId])).rows[0];
    assert.equal(legacy.is_approved,true);assert.equal(legacy.managed_by_pipeline,false);assert.equal(await publicCount('anon'),1);
  });
  await t.test('authorized recurring discovery deduplicates companies and boards',async()=>{
    await call('configure',{config});
    await call('claim_sources',{runId,limit:1});
    const c={company:'Synthetic Employer',careerUrl:'https://jobs.ashbyhq.com/provided_fixture',provider:'ashby',boardId:'provided_fixture',region:'global',country:'GB'};
    const result=await call('ingest',{runId,sourceId:source.id,complete:true,candidates:[c,c]});
    assert.equal(result.discovered,1);assert.equal(await scalar('select count(*) n from public.employer_companies'),1);
    [board]=await call('claim_boards',{runId,limit:1});assert.equal(board.boardId,c.boardId);
    assert.equal(await scalar('select count(*) n from public.employer_board_provenance'),1);
  });
  await t.test('first verified snapshot automatically publishes; identical reimports do not duplicate',async()=>{
    const first=await refresh(snapshot(4));assert.equal(first.published,4);assert.equal(first.closed,0);
    assert.equal(await publicCount('anon'),5);
    await lease();await refresh(snapshot(4));
    assert.equal(await scalar('select count(*) n from public.internships'),5);
    assert.equal(await scalar('select count(*) n from public.internship_publication_audit'),4);
    assert.equal(await scalar('select count(*) n from public.employer_policy_audit'),1);
  });
  await t.test('empty/incomplete/count-cliff responses roll back all listing and missing-state changes',async()=>{
    for(const bad of [{complete:true,total:0,rows:[]},{...snapshot(4),complete:false},snapshot(1)]) {
      await lease();await assert.rejects(refresh(bad));
      assert.equal(await scalar('select count(*) n from public.internships where is_active'),5);
      assert.equal(await scalar('select count(*) n from public.internship_missing_observations'),0);
    }
  });
  await t.test('removed jobs require three successful checks across 48h and keep bookmarks',async()=>{
    const user=randomUUID();await db.query('insert into auth.users values($1)',[user]);
    const id=(await db.query("select id from public.internships where external_id='fixture_3'")).rows[0].id;
    await db.query('insert into public.saved_internships(user_id,internship_id) values($1,$2)',[user,id]);
    await lease();assert.equal((await refresh(snapshot(3))).closed,0);
    await db.exec("update public.internship_missing_observations set first_missing_at=now()-interval '49 hours',last_missing_at=now()-interval '21 hours'");
    await lease();assert.equal((await refresh(snapshot(3))).closed,0);
    await db.exec("update public.internship_missing_observations set last_missing_at=now()-interval '21 hours'");
    await lease();assert.equal((await refresh(snapshot(3))).closed,1);
    assert.equal(await scalar('select count(*) n from public.saved_internships'),1);
    assert.equal(await publicCount('anon'),4);
    assert.equal(await scalar("select count(*) n from public.internship_publication_audit where reason='absent_three_complete_checks_over_48h'"),1);
  });
  await t.test('expiry/revocation hides only managed listings and does not alter legacy approvals',async()=>{
    await db.query("update public.employer_discovery_sources set config=jsonb_set(config,'{policy,expiresAt}','\"2000-01-01T00:00:00Z\"') where id=$1",[source.id]);
    assert.equal(await publicCount('anon'),1);assert.equal(await publicCount('authenticated'),1);
    assert.equal(await scalar('select count(*) n from public.internships where is_approved'),5);
    await call('configure',{config});assert.equal(await publicCount('anon'),4);
  });
  await t.test('publication permission is separate from fetch/store permission, with a recorded reason',async()=>{
    await call('configure',{config:{...config,sources:[{...source,policy:{...policy,publish:false}}]}});
    await lease();const result=await refresh(snapshot(3));assert.equal(result.published,0);assert.equal(result.withheld,3);
    assert.equal(await publicCount('anon'),1);
    assert.equal(await scalar("select count(*) n from public.internship_publication_audit where reason='publication_not_authorized'"),3);
    await call('configure',{config});await lease();await refresh(snapshot(3));
  });
  await t.test('unknown sources queue for review and cannot self-approve through feed fields',async()=>{
    const discoveryOnly={...source,id:'discovery_only',policy:{...policy,scope:'discovery_only'}};
    await call('configure',{config:{...config,sources:[discoveryOnly]}});
    await call('claim_sources',{runId,limit:1});
    await call('ingest',{runId,sourceId:discoveryOnly.id,complete:true,candidates:[{company:'Unreviewed Fixture',careerUrl:'https://jobs.lever.co/unreviewed_fixture',provider:'lever',boardId:'unreviewed_fixture',region:'global',policy,enabled:true}]});
    assert.equal(await scalar("select count(*) n from public.employer_boards where board_id='unreviewed_fixture' and not enabled"),1);
    assert.equal((await call('claim_boards',{runId,limit:1})).length,0);
    assert.equal((await call('status')).reviewQueue,1);
  });
  await t.test('students cannot execute pipeline writes or inspect private registry/audit tables',async()=>{
    for(const role of ['anon','authenticated']) {
      await db.exec(`set role ${role}`);
      try {
        await assert.rejects(call('status'));
        for(const table of ['employer_boards','employer_companies','employer_discovery_sources','internship_publication_audit','employer_policy_audit']) await assert.rejects(db.query(`select * from public.${table}`));
      } finally {await db.exec('reset role');}
    }
  });
  await t.test('bookmarks remain isolated between users after pipeline processing',async()=>{
    const user=(await db.query('select user_id from public.saved_internships')).rows[0].user_id;
    await db.query("select set_config('test.user_id',$1,false)",[randomUUID()]);
    await db.exec('set role authenticated');
    assert.equal(await scalar('select count(*) n from public.saved_internships'),0);await db.exec('reset role');
    await db.query("select set_config('test.user_id',$1,false)",[user]);
    await db.exec('set role authenticated');
    assert.equal(await scalar('select count(*) n from public.saved_internships'),1);await db.exec('reset role');
  });
  await t.test('one source authorization enables previously discovered boards without individual approvals',async()=>{
    const approved={...source,id:'discovery_only'};
    await call('configure',{config:{version:1,sources:[approved],boards:[]}});
    const claimed=await call('claim_boards',{runId,limit:1});assert.equal(claimed[0].boardId,'unreviewed_fixture');
    await call('fail_board',{runId,boardId:claimed[0].id,errorCode:'source_rate_limited'});
    assert.equal((await db.query('select last_error from public.employer_boards where id=$1',[claimed[0].id])).rows[0].last_error,'source_rate_limited');
    await db.query("update public.employer_discovery_sources set next_check_at=now() where id='discovery_only'");
    await call('claim_sources',{runId,limit:1});
    await call('fail_source',{runId,sourceId:'discovery_only',errorCode:'incomplete_snapshot'});
    assert.equal((await db.query("select error_code from public.employer_discovery_sources where id='discovery_only'")).rows[0].error_code,'incomplete_snapshot');
  });
  await t.test('1000 synthetic employers ingest once, deduplicate and remain unpublished without grants',async()=>{
    const feed={...source,id:'bulk_fixture',policy:{...policy,scope:'discovery_only'}};
    await call('configure',{config:{version:1,sources:[feed],boards:[]}});
    await call('claim_sources',{runId,limit:1});
    const candidates=Array.from({length:1000},(_,i)=>({company:`Synthetic Bulk Employer ${i}`,careerUrl:`https://jobs.ashbyhq.com/fixture_only_${i}`,provider:'ashby',boardId:`fixture_only_${i}`,region:'global'}));
    assert.equal((await call('ingest',{runId,sourceId:feed.id,complete:true,candidates})).discovered,1000);
    await db.query('update public.employer_discovery_sources set next_check_at=now() where id=$1',[feed.id]);
    await call('claim_sources',{runId,limit:1});
    assert.equal((await call('ingest',{runId,sourceId:feed.id,complete:true,candidates})).discovered,0);
    assert.equal(await scalar("select count(*) n from public.employer_boards where board_id like 'fixture_only_%' and not enabled"),1000);
  });
  await t.test('bootstrapping legacy employers creates only disabled registry entries, never reapproves data',async()=>{
    const before=await scalar('select count(*) n from public.internships');
    const result=await call('bootstrap');assert.equal(result.registered,1);
    assert.equal((await call('bootstrap')).registered,0);
    assert.equal(await scalar('select count(*) n from public.internships'),before);
    assert.equal(await scalar("select count(*) n from public.employer_boards where board_id='legacy_fixture' and not enabled"),1);
    assert.equal((await db.query('select managed_by_pipeline from public.internships where id=$1',[legacyId])).rows[0].managed_by_pipeline,false);
  });
  await t.test('content updates automatically reapprove while employer-supplied elapsed deadlines close listings',async()=>{
    const changed=snapshot(3);changed.rows[0].title='Updated Engineering Internship';
    changed.rows[1].application_deadline='2000-01-01T00:00:00Z';
    await lease();const result=await refresh(changed);assert.equal(result.published,2);
    const rows=(await db.query("select external_id,is_active,is_approved from public.internships where board_id='provided_fixture' and external_id in ('fixture_0','fixture_1') order by external_id")).rows;
    assert.equal(rows[0].is_approved,true);assert.equal(rows[1].is_active,false);
    assert.equal(await scalar("select count(*) n from public.internship_publication_audit where reason='employer_deadline_elapsed'"),1);
  });
  await t.test('a later authorized feed can cover an existing discovery-only board without duplicate employers',async()=>{
    await db.query('update public.employer_discovery_sources set next_check_at=now() where id=$1',[source.id]);
    await call('claim_sources',{runId,limit:1});
    const c={company:'Synthetic Bulk Employer 0',careerUrl:'https://jobs.ashbyhq.com/fixture_only_0',provider:'ashby',boardId:'fixture_only_0',region:'global'};
    assert.equal((await call('ingest',{runId,sourceId:source.id,complete:true,candidates:[c]})).discovered,0);
    assert.equal(await scalar("select count(*) n from public.employer_boards where board_id='fixture_only_0' and enabled and source_id='synthetic_feed'"),1);
  });
});
