import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { browserDriver,allowedPageRequest } from '../browser.mjs';
import { describeQuestions } from '../questions.mjs';
import { sha256 } from '../security.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';
const CHROME=process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin='https://private-beta.applyra-test.invalid';
const target={provider:'lever',company:'Fictional Company',title:'Summer 2027 Intern',location:'Boston, MA',url:origin+'/apply'};
const html=`<!doctype html><title>Isolated application</title><form action="/submit" method="post">
<label for="name">Full name</label><input id="name" name="name" required>
<label for="email">Email</label><input id="email" name="email" type="email" required>
<label for="resume">Resume/CV</label><input id="resume" name="resume" type="file" required accept=".pdf,.docx">
<label for="sms">Consent to receive SMS messages</label><select id="sms" name="sms" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
<label for="work">Are you legally authorized to work in the United States?</label><select id="work" name="work" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
<label for="essay">Tell us about a project</label><textarea id="essay" name="essay" required></textarea>
<label for="cover">Cover letter</label><input id="cover" name="cover" type="file" accept=".pdf">
<label for="gender">Gender</label><select id="gender" name="gender"><option value="">Choose</option><option>Decline</option></select>
<button type="submit">Submit application</button></form>`;

test('real Playwright beta worker on isolated synthetic form: inspection, approved fill, byte integrity, no submission, manual handoff, API cleanup',
  {skip:!existsSync(CHROME),timeout:60000},async()=>{
    const sessions=new Map(),calls={start:0,stop:0},transmissions=[];let currentBrowser,seen,expire;
    const cloud={async start(options){calls.start++;assert.equal(options.enableRecording,false);assert.equal(options.profileId,null);
      assert.equal(options.browserScreenWidth,1280);assert.equal(options.browserScreenHeight,800);assert.equal(options.allowResizing,false);
      const id=String(calls.start);sessions.set(id,true);return{id,cdpUrl:'synthetic',liveUrl:'https://live.browser-use.com/fictional'};},
      async api(method,path,body){assert.equal(method,'PATCH');assert.equal(body.action,'stop');calls.stop++;sessions.set(path.split('/').at(-1),false);},
      async finalCost(s){return{status:sessions.get(s.id)?'active':'stopped',browserCost:0,proxyCost:0,total:'0'};}};
    const driver=await browserDriver({cloud,setTimer:fn=>{expire=fn;return 0;},clearTimer:()=>{},connect:async()=>{
      currentBrowser=await chromium.launch({executablePath:CHROME,headless:true});
      const original=currentBrowser.newContext.bind(currentBrowser);currentBrowser.newContext=async options=>{
        assert.deepEqual(options.viewport,{width:1280,height:800});assert.equal(options.deviceScaleFactor,1);
        const context=await original(options);context.on('page',p=>{seen=p;});return context;};return currentBrowser;
    },fixture:{origin,async fetch(path,req){if(req.method()!=='GET')transmissions.push(path);return{status:200,contentType:'text/html',body:html};}}});
    try{
      const inspected=await driver.inspect(target,{sessionId:'inspection',onCloud:async()=>{}});
      assert.equal(calls.stop,1,'inspection browser explicitly stopped');
      const questions=describeQuestions(inspected.fields,student,target),answers={};
      for(const q of questions.filter(q=>q.policy!=='auto'&&q.kind!=='file')){
        if(q.intent==='consent')answers[q.id]={value:'No',approvedAt:'synthetic-explicit-test-approval'};
        if(q.intent==='workAuthorization')answers[q.id]={value:'Yes',approvedAt:'synthetic-explicit-test-approval'};
        if(q.intent==='essay')answers[q.id]={value:'I wrote Python scripts for a fictional project.',approvedAt:'synthetic-explicit-test-approval'};
      }
      const buffer=Buffer.from('%PDF-1.4\nFictional synthetic resume\n%%EOF'),resume={buffer,name:'Synthetic.pdf',mimeType:'application/pdf',sha256:sha256(buffer),resumeId:'synthetic'};
      const state={target,questions,answers,cover:{mode:'ai',text:'Dear Hiring Team,\nI write Python scripts.\nSincerely,\nJordan',approvedAt:'synthetic-explicit-test-approval'},
        permission:{at:new Date().toISOString(),expiresAt:Date.now()+60000,resumeId:'synthetic'}};
      const r=await driver.fill(state,{sessionId:'fill',data:student,resume,onCloud:async()=>{},onStage:async()=>{},isCancelled:async()=>false});
      assert.equal(await seen.locator('#sms').inputValue(),'No');assert.equal(await seen.locator('#work').inputValue(),'Yes');
      assert.equal(await seen.locator('#gender').inputValue(),'','demographics not inferred');
      assert.equal(await seen.locator('#essay').inputValue(),'I wrote Python scripts for a fictional project.');
      const resumeRow=r.rows.find(r=>r.intent==='resume');assert.equal(resumeRow.upload.status,'attached_pending_submit');
      const cover=r.rows.find(r=>r.intent==='coverLetter');assert.equal(cover.upload.status,'attached_pending_submit','cover uses verified upload helper');
      assert.equal(r.rows.filter(r=>r.requiredUnanswered).length,0);
      assert.equal(buffer.every(b=>b===0),true,'downloaded résumé buffer zeroed after use');
      assert.equal(transmissions.length,0,'nothing submitted or transmitted');assert.equal(driver.activeCount(),1);
      const info=driver.sessionInfo('fill');
      assert.deepEqual(Object.keys(info).sort(),['connected','expiresAt','id']);
      assert.equal(info.connected,true);assert.equal(info.id,sha256('live-browser:fill:2').slice(0,24));
      assert.notEqual(info.id,'2','metadata never exposes a raw cloud identifier before takeover');
      assert.equal(Date.parse(info.expiresAt),r.expiresAt,'viewer countdown uses this existing browser’s deadline');
      assert.ok(r.expiresAt>Date.now()&&r.expiresAt<=Date.now()+480000);
      await assert.rejects(driver.reviewUrl('fill'),e=>e.code==='explicit_manual_review_required');
      await driver.manualReview('fill');assert.equal(await seen.evaluate(()=>window.__applyraManualReview),true);
      let afterTakeoverEvaluations=0;
      const evaluate=seen.evaluate.bind(seen);
      seen.evaluate=async(...args)=>{afterTakeoverEvaluations++;return evaluate(...args);};
      await driver.manualReview('fill');
      await assert.rejects(driver.inspect(target,{sessionId:'fill',onCloud:async()=>{}}),e=>e.code==='student_controls_browser');
      await assert.rejects(driver.fill(state,{sessionId:'fill',data:student,onCloud:async()=>{},onStage:async()=>{},isCancelled:async()=>false}),e=>e.code==='student_controls_browser');
      driver.sessionInfo('fill');
      assert.equal(afterTakeoverEvaluations,0,'takeover has no repeated Playwright evaluation, inspection or autofill');
      assert.equal(await driver.reviewUrl('fill'),'https://live.browser-use.com/fictional');
      assert.equal(calls.start,2,'metadata and takeover reuse the filled browser, with no extra create request');
      await expire();assert.equal(calls.stop,2,'timeout explicitly stops the API browser');assert.equal(driver.activeCount(),0);
      assert.equal(driver.sessionInfo('fill'),null,'expired browser exposes no live metadata');
    }finally{await driver.shutdown();await currentBrowser?.close().catch(()=>{});}
});
test('worker network restrictions reject private hosts and cross-employer navigations',()=>{
  const t={provider:'lever',boardId:'fictional',externalId:'id',url:'https://jobs.lever.co/fictional/id'};
  const request=url=>({url:()=>url,method:()=> 'GET',isNavigationRequest:()=>false});
  assert.equal(allowedPageRequest(request('http://127.0.0.1/private'),t),false);
  assert.equal(allowedPageRequest(request('https://metadata.google.internal/'),t),false);
  assert.equal(allowedPageRequest(request('https://jobs.lever.co.evil.invalid/'),t),false);
  assert.equal(allowedPageRequest(request('https://jobs.lever.co/assets/main.js'),t),true);
  assert.equal(allowedPageRequest(request('https://jobs.ashbyhq.com/other'),t),false);
  const handle={url:()=> 'https://jobs.ashbyhq.com/api/non-user-graphql',method:()=> 'POST',isNavigationRequest:()=>false,
    postData:()=>JSON.stringify({query:'mutation ApiCreateFileUploadHandle { x }',operationName:'ApiCreateFileUploadHandle'})};
  assert.equal(allowedPageRequest(handle,{provider:'ashby'},false),false,'read-only scan cannot create upload handles');
  assert.equal(allowedPageRequest(handle,{provider:'ashby'},true),true,'authorized file may create its upload handle');
});
test('browser creation/connect failure still stops the known session via API',async()=>{
  let stops=0;
  const driver=await browserDriver({cloud:{async start(){return{id:'known',cdpUrl:'synthetic'};},async api(){stops++;},async finalCost(){return{status:'stopped',total:0};}},connect:async()=>{throw new Error('synthetic failure');}});
  await assert.rejects(driver.inspect(target,{sessionId:'failed',onCloud:async()=>{}}),e=>e.code==='browser_operation_failed');
  assert.equal(stops,1);assert.equal(driver.activeCount(),0);
});
