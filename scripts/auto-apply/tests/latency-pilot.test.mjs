import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { browserDriver } from '../browser.mjs';
import { describeQuestions } from '../questions.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';

const origin='https://latency.applyra-test.invalid', path='/synthetic-form';
const target={provider:'pilot_fixture',company:'Fictional company',title:'Synthetic latency test',url:origin+path};
const html=await readFile(new URL('./cloud-latency-probe.html',import.meta.url),'utf8');
const pilot={origin,path,html,marker:'APPLYRA-LATENCY-SYNTHETIC-V1',uploadPath:'/no-upload',maxUploadBytes:0,maxCreates:1,
 createRequest:{timeout:8,proxyCountryCode:null,profileId:null,enableRecording:false,solveCaptchas:false,extensionIds:[],browserScreenWidth:1280,browserScreenHeight:800,allowResizing:false}};

test('FREE real local browser: pilot reuses one browser, emits passive sequence timing, blocks all submission/network after takeover, confirms STOP', {timeout:60000},async()=>{
 let browser,page,create=0,stops=0,active=false,expire;
 const cloud={async start(options){create++;assert.deepEqual(options,pilot.createRequest);active=true;return{id:'local-only',cdpUrl:'mock',liveUrl:'https://live.browser-use.com/synthetic-local-only'};},
  async api(method,url,body){assert.equal(method,'PATCH');assert.equal(url,'/browsers/local-only');assert.deepEqual(body,{action:'stop'});stops++;active=false;},
  async finalCost(){return{status:active?'active':'stopped',browserCost:0,proxyCost:0,total:'0'};}};
 const driver=await browserDriver({cloud,pilot,setTimer:fn=>{expire=fn;return 0;},clearTimer:()=>{},connect:async()=>{
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking']});
  const context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1,serviceWorkers:'block'});page=await context.newPage();return browser;
 }});
 try{
  await assert.rejects(driver.inspect({...target,url:'https://example.com/apply'},{sessionId:'bad',onCloud:async()=>{}}),e=>e.code==='pilot_fixture_only');assert.equal(create,0);
  const inspected=await driver.inspect(target,{sessionId:'pilot',onCloud:async()=>{}});assert.equal(inspected.kept,true);
  await driver.fill({target,questions:describeQuestions(inspected.fields,student,target),answers:{},cover:{mode:'skip'},permission:{at:new Date().toISOString(),expiresAt:Date.now()+60000,resumeId:null}},
   {sessionId:'pilot',data:student,resume:null,onCloud:async()=>{},onStage:async()=>{},isCancelled:async()=>false});
  assert.equal(create,1,'inspect/fill uses same browser');
  await assert.rejects(driver.reviewUrl('pilot'),e=>e.code==='explicit_manual_review_required');
  await driver.manualReview('pilot');assert.equal(await driver.reviewUrl('pilot'),'https://live.browser-use.com/synthetic-local-only');
  await page.locator('#click').click();await page.locator('#typing').fill('SYNTHETIC');await page.locator('#scroll').hover();await page.mouse.wheel(0,120);
  await page.waitForFunction(()=>window.__samples.some(s=>s.kind==='scroll'&&Number.isFinite(s.paintOpportunity)));
  const samples=await page.evaluate(()=>window.__samples);
  for(const kind of ['click','typing','scroll'])assert.ok(samples.some(s=>s.kind===kind&&s.trusted&&s.received>=s.eventTimestamp&&s.seq>0));
  assert.deepEqual(Object.keys(samples[0]).sort(),['eventQueueMs','eventTimestamp','kind','paintOpportunity','received','seq','timeOrigin','trusted'].sort(),'no entered values in timing data');
  assert.equal(await page.locator('#sequence i').count(),12);
  const before=page.url();await page.evaluate(()=>document.querySelector('form').requestSubmit());assert.equal(page.url(),before);
  for(const url of [origin+'/submit','https://example.com/employer','https://hkwrkcaktrfwistwdclo.supabase.co/rest/v1/profiles'])
   assert.equal(await page.evaluate(url=>fetch(url,{method:'POST',body:'synthetic'}).then(()=>false,()=>true),url),true,'CSP rejects all network requests');
  await assert.rejects(driver.inspect(target,{sessionId:'pilot',onCloud:async()=>{}}),e=>e.code==='student_controls_browser');
  await assert.rejects(driver.inspect(target,{sessionId:'second',onCloud:async()=>{}}),e=>e.code==='pilot_browser_limit_reached');assert.equal(create,1);
  await expire(); // Simulate lease expiration; do not wait for a paid timeout.
  for(let i=0;i<50&&driver.activeCount();i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(driver.activeCount(),0);assert.equal(active,false);assert.ok(stops>=1);
  await assert.rejects(driver.reviewUrl('pilot'),e=>e.code==='browser_review_expired');
 }finally{await driver.shutdown();await browser?.close();}
});

test('ambiguous cloud create failure consumes the sole attempt; never retries or invents stopped state',async()=>{
 let creates=0;
 const driver=await browserDriver({pilot,cloud:{async start(){creates++;throw Error('ambiguous network failure');}}});
 await assert.rejects(driver.inspect(target,{sessionId:'one',onCloud:async()=>{}}),e=>e.code==='browser_operation_failed');
 await assert.rejects(driver.inspect(target,{sessionId:'two',onCloud:async()=>{}}),e=>e.code==='pilot_browser_limit_reached');
 assert.equal(creates,1);assert.equal(driver.activeCount(),0);
});

test('unconfirmed cleanup is reported as failure; retained cloud ID can be stopped independently without another create',async()=>{
 let patches=0,confirmed=false,knownId=null;
 const cloud={async start(){return{id:'local-orphan',cdpUrl:'mock'};},async api(method,path,body){
  assert.equal(method,'PATCH');assert.equal(path,'/browsers/local-orphan');assert.equal(body.action,'stop');patches++;
 },async finalCost(){return{status:confirmed?'stopped':'active'};}};
 const driver=await browserDriver({pilot,cloud,setTimer:()=>0,clearTimer:()=>{},connect:async()=>{throw Error('CDP unavailable');}});
 await assert.rejects(driver.inspect(target,{sessionId:'broken',onCloud:async id=>{knownId=id;}}),e=>e.code==='browser_operation_failed');
 assert.equal(knownId,'local-orphan');assert.equal(patches,3,'STOP retried even though CDP failed');
 await assert.rejects(driver.stopOrphan(knownId),e=>e.code==='browser_cleanup_pending');
 confirmed=true;await driver.stopOrphan(knownId);assert.equal(patches,5);assert.equal(driver.createRequests(),1);
});
