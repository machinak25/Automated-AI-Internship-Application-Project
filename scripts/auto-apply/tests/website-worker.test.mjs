// HTTP -> beta service -> existing matcher -> REAL local Playwright -> verified
// attachment -> review -> API STOP. Identity/store/Luna/cloud APIs are test doubles.
// Every application request is fulfilled locally; no employer or paid API traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { setup,JOB,RESUME } from './support.mjs';
import { handler } from '../server.mjs';
import { browserDriver } from '../browser.mjs';
const CHROME=process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
test('website API contract end to end: gate, inspection, real questions, draft/approval, authorization, Playwright fill, original résumé, review and cleanup',
  {skip:!existsSync(CHROME),timeout:60000},async()=>{
    const t=await setup(),browsers=new Map(),cloudState=new Map();let count=0,currentPage,employerTransmissions=0;
    const target=t.tables.internships[0].application_url;
    const html=`<!doctype html><title>Fictional application</title><form action="/submit" method="post">
      <label for="email">Email</label><input id="email" name="email" required>
      <label for="resume">Resume/CV</label><input type="file" id="resume" name="resume" accept=".pdf,.docx" required>
      <label for="consent">Consent to receive SMS messages</label><select id="consent" name="consent" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
      <label for="work">Are you legally authorized to work in the United States?</label><select id="work" name="work" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
      <label for="essay">Tell us about a project</label><textarea id="essay" name="essay" required></textarea>
      <label for="gender">Gender</label><select id="gender" name="gender"><option value="">Choose</option><option>Decline</option></select>
      <button type="submit">Submit application</button></form>`;
    const cloud={async start(){const id=String(++count);cloudState.set(id,true);return{id,cdpUrl:id,liveUrl:'https://live.browser-use.com/fictional'};},
      async api(method,path){assert.equal(method,'PATCH');cloudState.set(path.split('/').at(-1),false);},
      async finalCost(s){return{status:cloudState.get(s.id)?'active':'stopped',total:0,browserCost:0,proxyCost:0};}};
    const driver=await browserDriver({cloud,connect:async id=>{
      const browser=await chromium.launch({executablePath:CHROME,headless:true});browsers.set(id,browser);
      const create=browser.newContext.bind(browser);browser.newContext=async opts=>{const c=await create(opts);c.on('page',p=>{currentPage=p;});return c;};return browser;
    },fixture:{origin:new URL(target).origin,async fetch(path,req){if(req.method()!=='GET')employerTransmissions++;return{status:200,contentType:'text/html',body:html};}}});
    Object.assign(t.driver,driver);
    const server=http.createServer(handler(t.service,{origins:['http://localhost:3000'],pepper:'fictional-test-pepper'}));
    server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
    async function api(path,body){
      const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Origin:'http://localhost:3000',Authorization:'Bearer a',
        'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
      const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value;
    }
    try{
      assert.deepEqual(await api('/beta/access'),{allowed:true});
      assert.equal((await api('/preparation')).primaryResumeId,RESUME);
      let s=await api('/sessions',{internshipId:JOB});const path=`/sessions/${s.id}`;
      await api(path+'/inspect',{});await t.service.idle();s=await api(path);
      assert.equal(s.status,'questions_ready');assert.equal(t.calls.downloads,0,'inspection sent no student file');
      for(const q of s.questions.filter(q=>q.required&&q.policy!=='auto'&&q.kind!=='file')){
        if(q.policy==='ai_draft'){
          s=await api(path+'/draft',{questionId:q.id,style:'professional',allowAi:true,useResume:false});
          assert.equal(s.answers[q.id],null,'draft is not approved by generation');
          s=await api(path+'/answer',{questionId:q.id,value:s.drafts[q.id].text});
        }else s=await api(path+'/answer',{questionId:q.id,value:q.intent==='consent'?'No':'Yes'});
      }
      s=await api(path+'/authorize',{accept:true,version:'autofill-transmit-v1',revision:s.revision});
      await api(path+'/fill',{});await t.service.idle();s=await api(path);
      assert.equal(s.status,'ready_for_review');assert.equal(s.rows.filter(r=>r.requiredUnanswered).length,0);
      assert.equal(s.rows.find(r=>r.intent==='resume').upload.status,'attached_pending_submit');
      assert.equal(await currentPage.locator('#consent').inputValue(),'No');assert.equal(await currentPage.locator('#gender').inputValue(),'');
      assert.equal(employerTransmissions,0);assert.equal(count,2,'one inspection + one fill browser');
      // Durable consent trail: AI processing (before the draft), then the sharing authorization.
      assert.deepEqual(t.records.map(r=>r.event),['ai_processing','sharing_authorization']);
      assert.ok(s.questions.filter(q=>q.policy==='auto'&&q.kind!=='file').every(q=>typeof q.autoAnswer==='string'&&q.autoAnswer),'saved answers shown before authorizing');
      const denied=await fetch(base+path+'/live',{method:'POST',headers:{Origin:'http://localhost:3000',Authorization:'Bearer a','Content-Type':'application/json'},body:'{}'});
      assert.equal(denied.status,409,'no browser link before explicit takeover');
      s=await api(path+'/complete',{});assert.equal(s.status,'completed');assert.ok([...cloudState.values()].every(v=>v===false),'all browsers stopped through API');
    }finally{
      await t.service.shutdown();for(const b of browsers.values())await b.close().catch(()=>{});
      server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    }
  });
