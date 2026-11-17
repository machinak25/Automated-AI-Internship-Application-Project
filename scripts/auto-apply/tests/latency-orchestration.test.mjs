import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { consumeApproval,sha,stats,anchors,bits } from '../latency-tools.mjs';

test('single-use approval guard refuses wrong scope, manifest, expiry and replay, including concurrent consumers',async()=>{
 const dir=await mkdtemp('/private/tmp/applyra-latency-guard-'),file=dir+'/approval.json',manifest=sha('synthetic-code');
 const approval={approved:true,scope:'one-synthetic-latency-session',manifest,expiresAt:new Date(Date.now()+60000).toISOString()};
 try{
  await writeFile(file,JSON.stringify({...approval,scope:'other'}));await assert.rejects(consumeApproval(file,manifest),/approval_invalid/);
  await writeFile(file,JSON.stringify({...approval,expiresAt:'2000-01-01'}));await assert.rejects(consumeApproval(file,manifest),/approval_invalid/);
  await writeFile(file,JSON.stringify({...approval,expiresAt:'invalid'}));await assert.rejects(consumeApproval(file,manifest),/approval_invalid/);
  await writeFile(file,JSON.stringify(approval));await assert.rejects(consumeApproval(file,'wrong'),/approval_invalid/);
  const results=await Promise.allSettled([consumeApproval(file,manifest),consumeApproval(file,manifest)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
  await assert.rejects(consumeApproval(file,manifest),e=>e.code==='EEXIST');
  const receipt=JSON.parse(await readFile(file+'.consumed','utf8'));assert.equal(receipt.manifest,manifest);
  await writeFile('/private/tmp/applyra-latency-guard-tests.json',JSON.stringify({passed:true,toolsHash:sha(await readFile(new URL('../latency-tools.mjs',import.meta.url))),checkedAt:new Date().toISOString()}),{mode:0o600});
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('visual decoder fails closed for missing anchors and ambiguous bits; statistics preserve missing values',()=>{
 const info={width:10,height:10,channels:3},data=Buffer.alloc(300,136);
 assert.equal(anchors({data,info}),null);assert.equal(bits({data,info},[{x:5,y:5}]),null);
 assert.deepEqual(stats([]),{n:0,medianMs:null,p95Ms:null});assert.equal(stats([null,NaN,20,30,40]).n,3);
});
