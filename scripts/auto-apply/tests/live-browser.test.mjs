// Free local tests: synthetic identities, local HTTP, mock cloud/AI. No env files are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { setup, A, B, JOB } from './support.mjs';
import { handler } from '../server.mjs';
import { controlStore } from '../store.mjs';
import { safeViewerUrl, browserRemainingSeconds, canViewBrowser, returnToApplication, liveBrowserHref, sameViewerMetadata } from '../../../src/lib/live-browser.ts';
import { autoApplyReturn } from '../../../src/lib/auto-apply-links.ts';

test('viewer URLs and navigation reject alternate origins, credentials and unsafe redirects',()=>{
  assert.equal(safeViewerUrl('https://live.browser-use.com/view/synthetic?token=fictional'),'https://live.browser-use.com/view/synthetic?token=fictional');
  assert.equal(safeViewerUrl('https://live.browser-use.com/?sessionId=synthetic'),'https://live.browser-use.com/?sessionId=synthetic');
  for(const value of [null,'javascript:alert(1)','https://live.browser-use.com.evil.invalid/view','https://user:password@live.browser-use.com/view',
    'https://live.browser-use.com:8080/view','http://live.browser-use.com/view','https://browser-use.com/view','https://live.browser-use.com/'])assert.equal(safeViewerUrl(value),null);
  assert.equal(autoApplyReturn('/live-browser?session='+JOB+'&url=secret'),'/live-browser?session='+JOB);
  assert.equal(autoApplyReturn('/live-browser'),'/live-browser');
  assert.equal(autoApplyReturn('https://evil.invalid/live-browser?session='+JOB),'/dashboard');
  assert.equal(autoApplyReturn('/live-browser?session=invalid'),'/dashboard');
  assert.equal(liveBrowserHref(JOB),'/live-browser?session='+JOB);
  assert.equal(liveBrowserHref('invalid'),'/live-browser');
});

test('countdown uses the actual browser deadline, fails closed, and never uses the longer application lifetime',()=>{
  const now=Date.now(),s={id:A,status:'manual_review',target:{internshipId:JOB},liveAvailable:true,browser:{id:'browser',connected:true,expiresAt:new Date(now+45000).toISOString()},expiresAt:new Date(now+86400000).toISOString()};
  assert.equal(browserRemainingSeconds(s,now),45);assert.equal(canViewBrowser(s,now),true);
  assert.equal(canViewBrowser(s,now+45000),false);
  assert.equal(returnToApplication(s),`/auto-apply?job=${JOB}&session=${A}`);
  for(const status of ['cancelled','completed','expired','needs_attention'])assert.equal(canViewBrowser({...s,status},now),false);
  for(const change of [{browser:null},{browser:{...s.browser,connected:false}},{status:'ready_for_review'},{liveAvailable:false}])assert.equal(canViewBrowser({...s,...change},now),false);
  assert.equal(browserRemainingSeconds({...s,browser:{...s.browser,expiresAt:'invalid'}},now),0);
  assert.equal(browserRemainingSeconds({...s,expiresAt:new Date(now+1000).toISOString()},now),1);
});

test('active-session lookup filters the lease by the authenticated user',async()=>{
  const calls=[],q={select:v=>{calls.push(['select',v]);return q;},eq:(k,v)=>{calls.push(['eq',k,v]);return q;},maybeSingle:async()=>({data:{session_id:JOB},error:null})};
  const store=controlStore({from:table=>{calls.push(['from',table]);return q;}});
  assert.equal(await store.activeSession(A),JOB);
  assert.deepEqual(calls,[['from','auto_apply_beta_leases'],['select','session_id'],['eq','user_id',A]]);
});

test('heartbeat deduplication never hides ownership, expiry, cancellation or browser changes',()=>{
  const s={id:A,status:'manual_review',error:null,liveAvailable:true,expiresAt:'2027-01-01T00:00:00Z',target:{title:'Intern',company:'Fictional',internshipId:JOB},browser:{id:'opaque',connected:true,expiresAt:'2026-12-01T00:00:00Z'}};
  assert.equal(sameViewerMetadata(s,{...s,revision:99,answers:{synthetic:'changed'}}),true);
  for(const change of [{id:B},{status:'cancelled'},{liveAvailable:false},{error:'expired'},{expiresAt:'2026-11-01T00:00:00Z'},
    {target:{...s.target,internshipId:B}},{browser:{...s.browser,id:'new-browser'}},{browser:{...s.browser,connected:false}},{browser:{...s.browser,expiresAt:'2026-11-01T00:00:00Z'}}])assert.equal(sameViewerMetadata(s,{...s,...change}),false);
  assert.equal(sameViewerMetadata(s,null),false);
});

test('live-browser API: authentication, ownership, durable takeover, existing browser reuse and no credentials in metadata',async()=>{
  const t=await setup(),app=await t.service.create(t.user,{internshipId:JOB});
  const browser={id:'synthetic-existing-browser',expiresAt:new Date(Date.now()+60000).toISOString(),connected:true};
  const metadataCalls=[];t.driver.sessionInfo=id=>{metadataCalls.push(id);return {...browser};};
  t.leases.set(A,{id:app.id,worker:'synthetic'});
  const row=t.rows.get(app.id);row.state.status='ready_for_review';row.state.liveAvailable=true;
  const server=http.createServer(handler(t.service,{origins:['http://localhost:3100'],pepper:'synthetic-test-pepper-01234567890123456789'}));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`;
  async function request(path,jwt='a',body){const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Origin:'http://localhost:3100',Authorization:`Bearer ${jwt}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return{status:response.status,body:await response.json()};}
  try{
    assert.equal((await request('/sessions/active','invalid')).status,401);
    assert.equal((await request('/sessions/active','d')).status,403);
    assert.deepEqual((await request('/sessions/active','b')).body,{session:null});
    const before=metadataCalls.length;
    assert.equal((await request(`/sessions/${app.id}`,'b')).status,404);
    assert.equal(metadataCalls.length,before,'never look up another owner’s browser');
    const active=(await request('/sessions/active')).body.session;
    assert.equal(active.id,app.id);assert.deepEqual(active.browser,browser);
    assert.ok(!JSON.stringify(active).includes('live.browser-use.com'));
    assert.ok(!JSON.stringify(active).includes('cdp'));
    assert.equal((await request(`/sessions/${app.id}/live`,'a',{})).status,409);
    t.store.failRecords=true;
    assert.equal((await request(`/sessions/${app.id}/manual-review`,'a',{takeControl:true})).status,500);
    assert.equal(t.calls.manual,0,'consent write failure never releases controls');
    t.store.failRecords=false;
    assert.equal((await request(`/sessions/${app.id}/manual-review`,'a',{takeControl:false})).status,400);
    assert.equal((await request(`/sessions/${app.id}/manual-review`,'a',{takeControl:true})).status,200);
    assert.equal(t.calls.manual,1);
    const receipt=t.records.find(r=>r.event==='browser_control');assert.equal(receipt.user_id,A);assert.equal(receipt.scope.studentSubmitsPersonally,true);
    assert.equal((await request(`/sessions/${app.id}/live`,'a',{})).body.url,'https://live.browser-use.com/synthetic');
    assert.equal(t.calls.inspect,0);assert.equal(t.calls.fill,0,'viewing never launches a new browser');
    assert.equal((await request(`/sessions/${app.id}/live`,'b',{})).status,404);
    t.allowlist.get(A).revoked=true;
    assert.equal((await request(`/sessions/${app.id}`)).status,403);
    assert.equal((await request(`/sessions/${app.id}/live`,'a',{})).status,403);
    t.allowlist.get(A).revoked=false;
    assert.equal((await request(`/sessions/${app.id}/cancel`,'a',{})).body.status,'cancelled');
    assert.equal((await request(`/sessions/${app.id}/live`,'a',{})).status,409);
    assert.equal(t.calls.stop,1);assert.equal(t.calls.ai,0);
    assert.notEqual(A,B);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
