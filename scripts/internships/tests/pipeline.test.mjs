import assert from 'node:assert/strict';
import test from 'node:test';
import { collect, main, needsAttention, rpc, runPipeline, statusReport } from '../pipeline.mjs';
import { normalized } from '../common.mjs';

const row=normalized({externalId:'synthetic',title:'Engineering Intern',sourceUrl:'https://example.com/job',applicationUrl:'https://example.com/apply'});
const board={id:'00000000-0000-4000-8000-000000000001',provider:'ashby',boardId:'synthetic',company:'Test',enabled:true,accessReviewed:true};
const noop=()=>{};
/** Answers for the 0006 operations a healthy, unpaused database returns. */
const ready=action=>action==='version'?{version:6}:action==='control_status'?{importsPaused:false,publishingPaused:false}:undefined;

test('unconfirmed database operations are not retried and diagnostics are suppressed',async()=>{
  let calls=0;
  await assert.rejects(rpc({rpc:async()=>{calls++;return {error:{message:'PRIVATE SECRET'}};}},'refresh'),error=>!error.message.includes('PRIVATE SECRET'));
  assert.equal(calls,1);
});

test('pipeline collector retains existing empty and incomplete source safeguards',async()=>{
  for(const snapshot of [{complete:true,total:0,rows:[]},{complete:false,total:1,rows:[row]}]) await assert.rejects(collect(board,{adapters:{ashby:async()=>snapshot}}));
});

test('worker isolates partial outages, reports safe counts, and never asks for raw SQL or deletion',async()=>{
  const actions=[];const logs=[];let claims=0;
  const result=await runPipeline({client:{},sourceLimit:1,boardLimit:2,log:line=>logs.push(line),
    discoverSource:async()=>{throw new Error('PRIVATE SECRET');},
    collectBoard:async b=>{if(b.id==='bad') throw new Error('PRIVATE SECRET');return {complete:true,total:1,rows:[row]};},
    call:async(_client,action,payload)=>{
      actions.push(action);
      if(ready(action))return ready(action);
      if(action==='claim_sources')return [{id:'source'}];
      if(action==='claim_boards')return [{...board,id:++claims===1?'bad':'good'}];
      if(action==='refresh'){assert.equal(payload.snapshot.complete,true);assert.equal(payload.snapshot.rows.length,1);return {refreshed:1,published:1,withheld:0,closed:0};}
      return {};
    }});
  assert.equal(result.failures,2);assert.equal(result.boards,1);assert.equal(result.published,1);
  assert.ok(actions.includes('fail_source'));assert.ok(actions.includes('fail_board'));assert.equal(actions.at(-1),'finish');
  assert.ok(!logs.join('').includes('PRIVATE SECRET'));
  assert.ok(!actions.some(a=>/delete|approve|migrate/.test(a)));
});

test('preview/config validation never create a backend client; writes need an explicit flag',async()=>{
  for(const args of [['validate-config'],['preview']]) assert.equal(await main({args,loadConfig:async()=>({version:1,sources:[],boards:[]}),createClient:()=>assert.fail('Credentialed client created'),log:noop,logError:noop}),0);
  for(const args of [['run'],['configure'],['run','--write','--board-limit','101']]) assert.equal(await main({args,createClient:()=>assert.fail('Bad arguments must be rejected first'),log:noop,logError:noop}),1);
});

test('status/report logs discard unexpected database fields rather than exposing diagnostics',async()=>{
  const logs=[];
  const code=await main({args:['status'],createClient:async()=>({rpc:async()=>({data:{companies:2,boards:3,password:'PRIVATE SECRET',latestRun:{startedAt:'2026-01-01T00:00:00Z',finishedAt:null,summary:{published:4,password:'PRIVATE SECRET'}}},error:null})}),log:value=>logs.push(value),logError:value=>logs.push(value)});
  assert.equal(code,0);assert.ok(!logs.join('').includes('PRIVATE SECRET'));assert.ok(logs[0].includes('"published":4'));
});

test('local discovery-feed handoff validates candidates without database access or authorization inference',async()=>{
  const logs=[];const feed={version:1,next:null,companies:[{company:'SYNTHETIC',careerUrl:'https://jobs.ashbyhq.com/fixture',provider:'ashby',boardId:'fixture',policy:{publish:true}}]};
  assert.equal(await main({args:['preview','--feed','fixture.json'],loadConfig:async()=>feed,createClient:()=>assert.fail('Local preview must not connect'),log:v=>logs.push(v),logError:noop}),0);
  assert.equal(JSON.parse(logs[0]).candidates,1);assert.equal(JSON.parse(logs[0]).permissionsGranted,false);
  assert.equal(await main({args:['run','--write','--feed','fixture.json'],createClient:()=>assert.fail('Feed must not bypass approval'),log:noop,logError:noop}),1);
});

test('metadata-only discovery never claims boards or imports job listings',async()=>{
  const actions=[];
  const result=await runPipeline({sourceLimit:1,boardLimit:0,log:()=>{},client:{},
    discoverSource:async()=>({complete:true,candidates:[{company:'SYNTHETIC'}],unresolved:0}),
    collectBoard:()=>assert.fail('Metadata-only mode must not import jobs'),
    call:async(_client,action)=>{
      actions.push(action);
      if(ready(action))return ready(action);
      if(action==='claim_boards'||action==='refresh')assert.fail('Metadata-only mode reached job operations');
      if(action==='claim_sources')return [{id:'synthetic'}];
      if(action==='ingest')return {discovered:1,conflicts:0,unresolved:0};
      return {};
    }});
  assert.equal(result.discovered,1);assert.equal(result.boards,0);assert.ok(actions.includes('ingest'));
});

test('a paused, unknown or pre-0006 database gets no work at all', async () => {
  for (const answer of [{ importsPaused: true }, {}, null]) {
    const actions = [];
    const result = await runPipeline({ client: {}, log: noop, collectBoard: () => assert.fail('Paused pipeline fetched a board'),
      call: async (_client, action) => { actions.push(action); return action === 'version' ? { version: 6 } : answer; } });
    assert.equal(result.paused, true); assert.deepEqual(actions, ['version', 'control_status']);
  }
  await assert.rejects(runPipeline({ client: {}, log: noop, call: async () => { throw new Error('PGRST202'); } }), /0006/);
});

test('a live board with no student roles is verified, not failed, and never refreshed', async () => {
  const zero = await collect(board, { adapters: { ashby: async () => ({ complete: true, total: 12, rows: [] }) } });
  assert.deepEqual(zero, { complete: true, total: 12, rows: [] });
  const actions = [];
  const result = await runPipeline({ client: {}, boardLimit: 1, sourceLimit: 1, log: noop, collectBoard: async () => zero,
    call: async (_client, action, payload) => {
      actions.push(action);
      if (ready(action)) return ready(action);
      if (action === 'claim_boards') return [board];
      if (action === 'claim_sources') return [];
      if (action === 'refresh') assert.fail('Zero-match snapshot reached the listing refresh');
      if (action === 'record_no_matches') { assert.equal(payload.snapshot.total, 12); return { verifiedNoMatches: 1, sourceTotal: 12, activeListingsHeld: 2 }; }
      return {};
    } });
  assert.equal(result.failures, 0); assert.equal(result.verifiedNoMatches, 1); assert.equal(result.listingsHeld, 2);
  assert.ok(actions.includes('record_no_matches'));
});

test('only systemic problems fail a scheduled run; single-board outages are recorded, not alarmed', () => {
  assert.equal(needsAttention({ sources: 0, boards: 9, failures: 1, failuresByCode: { source_unavailable: 1 } }), false);
  assert.equal(needsAttention({ sources: 0, boards: 9, failures: 1, failuresByCode: { database_outcome_unknown: 1 } }), true);
  assert.equal(needsAttention({ sources: 0, boards: 4, failures: 6, failuresByCode: { source_unavailable: 6 } }), true);
  assert.equal(needsAttention({ configured: 1 }), false);
});

test('pause/resume/close-held require --write, a reason, and explicit targets', async () => {
  const bad = [['pause'], ['pause', '--write'], ['resume', '--write', '--reason', 'x'], ['close-held', '--write', '--reason', 'x'],
    ['close-held', '--write', '--reason', 'x', '--board', 'greenhouse:fixture', '--expected', '0'], ['status', '--write']];
  for (const args of bad) assert.equal(await main({ args, createClient: () => assert.fail('Rejected before connecting'), log: noop, logError: noop }), 1);
  const calls = [];
  const client = { rpc: async (_name, { p_action, p_payload }) => { calls.push([p_action, p_payload]); return { data: p_action === 'version' ? { version: 6 } : { importsPaused: true, publishingPaused: true }, error: null }; } };
  assert.equal(await main({ args: ['pause', '--write', '--reason', 'Owner review'], env: {}, createClient: async () => client, log: noop, logError: noop }), 0);
  assert.deepEqual(calls.at(-1), ['set_control', { reason: 'Owner review', updatedBy: 'local operator', importsPaused: true, publishingPaused: true }]);
  assert.equal(await main({ args: ['resume', '--imports', '--write', '--reason', 'Approved'], env: { GITHUB_ACTOR: 'owner' }, createClient: async () => client, log: noop, logError: noop }), 0);
  assert.deepEqual(calls.at(-1), ['set_control', { reason: 'Approved', updatedBy: 'github:owner', importsPaused: false }]);
  // Resuming imports never enables publishing; resuming publishing sends the explicit confirmation.
  assert.equal(await main({ args: ['resume', '--publishing', '--write', '--reason', 'Owner approved'], env: {}, createClient: async () => client, log: noop, logError: noop }), 0);
  assert.deepEqual(calls.at(-1), ['set_control', { reason: 'Owner approved', updatedBy: 'local operator', publishingPaused: false, confirm: 'enable-automatic-publishing' }]);
});

test('status falls back to the 0005 report when 0006 is not installed, and whitelists every field', async () => {
  const logs = [];
  const client = { rpc: async name => name === 'internship_pipeline_v2' ? { data: null, error: { code: 'PGRST202' } }
    : { data: { companies: 0, boards: 0, sources: 0, latestRun: null, secret: 'PRIVATE SECRET' }, error: null } };
  assert.equal(await main({ args: ['status'], createClient: async () => client, log: v => logs.push(v), logError: v => logs.push(v) }), 0);
  const report = JSON.parse(logs[0]);
  assert.equal(report.migration0006, false); assert.ok(!logs.join('').includes('PRIVATE SECRET'));
  const full = statusReport({ authorizedBoards: 2, importsPaused: true, lastSuccessfulRunAt: '2026-11-12T00:00:00Z',
    failuresByReason: { source_unavailable: 3, 'DROP TABLE': 1 }, latestRun: null });
  assert.deepEqual(full.failuresByReason, { source_unavailable: 3 });
  assert.equal(full.importsPaused, true); assert.equal(full.authorizedBoards, 2);
});

test('a pause that lands mid-run releases the lease without a failure and stops the run', async () => {
  const actions = []; let paused = false;
  const result = await runPipeline({ client: {}, boardLimit: 5, sourceLimit: 1, log: noop,
    collectBoard: async () => ({ complete: true, total: 3, rows: [row] }),
    call: async (_client, action) => {
      actions.push(action);
      if (action === 'version') return { version: 6 };
      if (action === 'control_status') return { importsPaused: paused };
      if (action === 'claim_sources') return [];
      if (action === 'claim_boards') return [board];
      if (action === 'refresh') { paused = true; throw new Error('Pipeline imports are paused'); }
      return { released: 1 };
    } });
  assert.equal(result.stoppedForPause, true); assert.equal(result.failures, 0);
  assert.ok(actions.includes('release_board')); assert.ok(!actions.includes('fail_board'));
  assert.equal(actions.filter(a => a === 'claim_boards').length, 1, 'no further boards claimed');
  assert.equal(actions.at(-1), 'finish');
});

test('a collapsed zero-match feed is counted as a failure, never as a verification', async () => {
  const result = await runPipeline({ client: {}, boardLimit: 1, sourceLimit: 1, log: noop,
    collectBoard: async () => ({ complete: true, total: 3, rows: [] }),
    call: async (_client, action) => {
      if (ready(action)) return ready(action);
      if (action === 'claim_sources') return [];
      if (action === 'claim_boards') return [board];
      if (action === 'fail_board') assert.fail('the database already recorded the collapse');
      if (action === 'record_no_matches') return { verifiedNoMatches: 0, sourceCountCollapsed: true, sourceTotal: 3, activeListingsHeld: 4, closureEvidenceChecks: 0 };
      return {};
    } });
  assert.equal(result.verifiedNoMatches, 0); assert.equal(result.failures, 1);
  assert.deepEqual(result.failuresByCode, { source_count_collapsed: 1 });
});
