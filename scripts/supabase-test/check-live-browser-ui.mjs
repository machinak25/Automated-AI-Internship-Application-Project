// Real TEST login + local website; browser lifecycle/viewer responses below are SIMULATED.
// No paid APIs, employer requests, production connections, or application database writes.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readEnvFile, refOf, TEST_REF, PRODUCTION_REF } from './test-db.mjs';

const base='http://localhost:3100',api='http://localhost:8788';
const sessionId='11111111-1111-4111-8111-111111111111',jobId='33333333-3333-4333-8333-333333333333';
const viewerUrl='https://live.browser-use.com/view/applyra-synthetic-viewer';
const reportPath='/private/tmp/applyra-live-browser-ui-verification.json';
const checks=[],calls=[],network={testRequests:0,blockedRequests:0,realCloudRequests:0,productionRequests:0};
const check=(ok,label)=>{checks.push({ok:Boolean(ok),label});console.log(`${ok?'PASS':'FAIL'} ${label}`);};
const mainHash=()=>readFile('.env.local').then(b=>createHash('sha256').update(b).digest('hex'));
const before=await mainHash(),env=await readEnvFile('.env.frontend-test.local'),synthetic=await readEnvFile('.env.supabase-test-synthetic.local');
if(refOf(env?.NEXT_PUBLIC_SUPABASE_URL)!==TEST_REF||env.NEXT_PUBLIC_AUTO_APPLY_API_URL!==api||env.NEXT_PUBLIC_AUTO_APPLY_ENABLED!=='true')throw Error('TEST configuration required');
if(!synthetic?.TEST_SYNTHETIC_STUDENT_EMAIL||!synthetic.TEST_SYNTHETIC_STUDENT_PASSWORD)throw Error('Configured synthetic TEST account required');
let browser,page,mode='real',status='ready_for_review',denied=false,connected=true,deadline=Date.now()+120000,stage='startup';
const errors=[];
function application(){return{id:sessionId,revision:1,status,error:null,target:{company:'Fictional Test Company',title:'Controlled Student Internship',location:'Synthetic location',url:'https://controlled-form.invalid/apply',boardId:'synthetic',internshipId:jobId},questions:[],answers:{},drafts:{},cover:{mode:'skip'},permission:null,rows:[],usage:{calls:0,inputTokens:0,outputTokens:0,estimatedUsd:0},selectedResumeId:null,liveAvailable:!['cancelled','expired'].includes(status),browser:status==='cancelled'?null:{id:'synthetic-browser-already-exists',expiresAt:new Date(deadline).toISOString(),connected},expiresAt:new Date(Date.now()+86400000).toISOString()};}
try{
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking','--disable-component-update','--no-default-browser-check']});
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.href===viewerUrl){
      return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html lang="en"><title>Simulated private viewer</title><style>body{font:14px system-ui;padding:32px;color:#173a30;background:#f5f8f6}input{display:block;padding:12px;margin-top:12px;width:75%;border:1px solid #cbd5ce;border-radius:8px}p{color:#68766e}</style><h1>Controlled synthetic browser</h1><p>This local simulation makes no application or cloud requests.</p><label for="synthetic-note">Manual review note</label><input id="synthetic-note" autocomplete="off"></html>'});
    }
    if(url.origin===api){
      const path=url.pathname;
      calls.push({path,method:request.method(),mode});
      // Lifecycle responses are local mocks, never sent to Supabase or Browser Use.
      if(mode!=='real' && path.startsWith('/sessions/')){
        const respond=(code,body)=>route.fulfill({status:code,contentType:'application/json',headers:{'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'},body:JSON.stringify(body)});
        if(request.method()==='OPTIONS')return respond(204,null);
        if(denied)return respond(403,{error:'beta_not_approved'});
        if(path===`/sessions/${sessionId}`&&request.method()==='GET')return respond(200,application());
        if(path===`/sessions/${sessionId}/manual-review`&&request.method()==='POST'){
          if(request.postDataJSON()?.takeControl!==true)return respond(400,{error:'explicit_manual_review_required'});
          status='manual_review';return respond(200,application());
        }
        if(path===`/sessions/${sessionId}/live`&&request.method()==='POST')return status==='manual_review'&&deadline>Date.now()?respond(200,{url:viewerUrl}):respond(409,{error:'explicit_manual_review_required'});
        if(path===`/sessions/${sessionId}/cancel`&&request.method()==='POST'){status='cancelled';return respond(200,application());}
        return respond(404,{error:'application_not_found'});
      }
      if(request.method()==='POST')throw Error('Unexpected real TEST API write refused');
      return route.continue();
    }
    if(url.origin===base)return route.continue();
    if(url.hostname===`${TEST_REF}.supabase.co`&&/^\/(auth|rest|storage)\/v1\//.test(url.pathname)){network.testRequests++;return route.continue();}
    if(url.hostname.includes(PRODUCTION_REF))network.productionRequests++;
    if(/browser-use|openai/.test(url.hostname))network.realCloudRequests++;
    network.blockedRequests++;return route.abort();
  });
  await context.routeWebSocket(/.*/,ws=>{const u=new URL(ws.url());if(u.hostname==='localhost'&&u.port==='3100')ws.connectToServer();else ws.close();});
  page=await context.newPage();page.setDefaultTimeout(30000);page.setDefaultNavigationTimeout(60000);page.on('pageerror',e=>errors.push(e.name));
  stage='real synthetic TEST login';
  await page.goto(base+'/live-browser',{waitUntil:'domcontentloaded'});
  await page.waitForURL(u=>u.pathname==='/login');
  check(new URL(page.url()).searchParams.get('next')==='/live-browser','signed-out Live Browser preserves a safe internal login return');
  await page.getByLabel('Email',{exact:true}).fill(synthetic.TEST_SYNTHETIC_STUDENT_EMAIL);
  await page.getByLabel('Password',{exact:true}).fill(synthetic.TEST_SYNTHETIC_STUDENT_PASSWORD);
  await page.locator('form').getByRole('button',{name:'Log in',exact:true}).click();
  await page.waitForURL(u=>u.pathname==='/live-browser');
  await page.getByRole('heading',{name:'No active browser yet',exact:true}).waitFor();
  const signed=await page.evaluate(key=>{const s=JSON.parse(localStorage.getItem(key)??'null');return s?.user?.id;},`sb-${TEST_REF}-auth-token`);
  check(signed==='d0000000-0000-4000-8000-00000000000d','existing synthetic student signs into TEST through the website');
  check(calls.some(c=>c.mode==='real'&&c.path==='/sessions/active'),'real TEST backend active-session endpoint returns the empty state');
  check(await page.locator('iframe').count()===0,'no active session does not start or embed a browser');
  check(await page.getByRole('link',{name:'Live Browser',exact:true}).isVisible(),'Live Browser is in the authenticated Applyra sidebar');

  stage='simulated explicit takeover';mode='simulated';
  await page.goto(`${base}/live-browser?session=${sessionId}`);
  await page.getByRole('heading',{name:'Ready when you are',exact:true}).waitFor();
  const take=page.getByRole('button',{name:'Take control of browser',exact:true});
  check(await take.isDisabled()&&!(await page.getByRole('checkbox').isChecked()),'student takeover starts unchecked and locked');
  check(!calls.some(c=>c.path.endsWith('/live'))&&await page.locator('iframe').count()===0,'private viewer is never requested before takeover');
  await page.getByRole('checkbox').check();await take.click();
  const frame=page.frameLocator('iframe[title="Your interactive application browser"]');
  await frame.getByRole('heading',{name:'Controlled synthetic browser',exact:true}).waitFor();
  await frame.getByLabel('Manual review note').fill('Entirely synthetic manual input');
  check(await frame.getByLabel('Manual review note').inputValue()==='Entirely synthetic manual input','embedded simulated viewer supports student interaction inside Applyra');
  const simulated=calls.filter(c=>c.mode==='simulated'&&c.method==='POST');
  check(simulated[0]?.path===`/sessions/${sessionId}/manual-review`&&simulated[1]?.path===`/sessions/${sessionId}/live`,'explicit takeover precedes release of the viewer credential');
  check(await page.getByRole('link',{name:'Live Browser',exact:true}).isVisible(),'Applyra navigation remains visible beside the embedded viewer');
  check(await page.getByRole('link',{name:'Return to application',exact:true}).getAttribute('href')===`/auto-apply?job=${jobId}&session=${sessionId}`,'return control reuses the existing application');
  check(await page.locator('iframe').getAttribute('sandbox')==='allow-scripts allow-same-origin allow-forms','iframe disallows popups and top-level navigation');
  check(await page.locator('iframe').getAttribute('referrerpolicy')==='no-referrer','private viewer receives no Applyra referrer');
  check(await page.getByLabel('Browser time remaining').isVisible(),'actual browser deadline is displayed independently of the 24-hour application lifetime');
  check(await page.evaluate(()=>![...Object.values(localStorage),...Object.values(sessionStorage),location.href].some(v=>v.includes('applyra-synthetic-viewer'))),'viewer credential is absent from browser storage and the page URL');
  await page.screenshot({path:'/private/tmp/applyra-live-browser-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  // Repaint the resized cross-origin frame before capturing: headless Chrome can otherwise
  // retain tiles from its earlier full-page capture. Also exercises a direct mobile refresh.
  await page.reload();await frame.getByLabel('Manual review note').waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Live Browser fits the mobile viewport');
  check(await page.getByRole('heading',{name:'Live Browser',exact:true}).count()===1,'mobile page renders one workspace inside the Applyra shell');
  await page.screenshot({path:'/private/tmp/applyra-live-browser-mobile.png',fullPage:false,animations:'disabled'});
  await page.setViewportSize({width:1440,height:1000});
  const consentCount=calls.filter(c=>c.path.endsWith('/manual-review')).length;
  await page.reload();await frame.getByLabel('Manual review note').waitFor();
  check(calls.filter(c=>c.path.endsWith('/manual-review')).length===consentCount,'refresh restores an already-authorized existing session without fabricating new consent');

  stage='simulated access revocation';denied=true;
  await page.locator('iframe').waitFor({state:'detached',timeout:10000});
  check(true,'polling removes the viewer when backend authorization is revoked');
  await page.getByRole('heading',{name:'Your private viewer is disconnected',exact:true}).waitFor();
  check(true,'revoked access shows a locked, credential-free state');

  stage='simulated disconnected browser';denied=false;connected=false;
  await page.reload();await page.getByRole('heading',{name:'Browser disconnected',exact:true}).waitFor();
  check(await page.locator('iframe').count()===0,'disconnected CDP browser cannot expose its viewer even with prior takeover consent');

  stage='simulated expiry';connected=true;deadline=Date.now()+5000;
  await page.reload();await frame.getByLabel('Manual review note').waitFor();
  await page.locator('iframe').waitFor({state:'detached',timeout:9000});
  check(true,'the browser countdown removes the viewer at expiry without waiting for the 24-hour application record');

  stage='simulated cancellation';deadline=Date.now()+60000;
  await page.reload();await frame.getByLabel('Manual review note').waitFor();
  await page.getByRole('button',{name:'Close browser',exact:true}).click();
  await page.locator('iframe').waitFor({state:'detached'});
  await page.getByRole('heading',{name:'Application preparation cancelled',exact:true}).waitFor();
  check(true,'cancelling hides the viewer and closes only the existing synthetic session');
  await page.reload();
  await page.getByRole('heading',{name:'Application preparation cancelled',exact:true}).waitFor();
  check(await page.locator('iframe').count()===0,'cancelled sessions stay closed after a direct page refresh');
  stage='invalid application link';
  const count=calls.length;await page.goto(base+'/live-browser?session=invalid');
  await page.getByText('This application link is invalid. Open Live Browser from your own application.',{exact:true}).waitFor();
  check(calls.length===count&&await page.locator('iframe').count()===0,'invalid session links never request or mount a viewer');
  check(!calls.some(c=>c.method==='POST'&&(c.path==='/sessions'||/\/(inspect|fill|draft|authorize|complete)$/.test(c.path))),'Live Browser never creates, inspects, fills or submits an application');
  check(errors.length===0,'no uncaught browser JavaScript exceptions');
}catch(e){check(false,`verification stopped at ${stage} (${e.name})`);if(page)await page.screenshot({path:'/private/tmp/applyra-live-browser-ui-failure.png',fullPage:true}).catch(()=>{});}
finally{
  await browser?.close().catch(()=>{});
  check(before===await mainHash(),'production .env.local is byte-for-byte unchanged');
  check(network.productionRequests===0&&network.realCloudRequests===0&&network.blockedRequests===0,'zero production, employer, OpenAI or real Browser Use requests');
  const result={finishedAt:new Date().toISOString(),frontend:base,backend:api,realEvidence:'Existing synthetic TEST account authentication and read-only active-session lookup',simulatedEvidence:'Viewer, takeover, cancellation, revocation and expiry use local mocked responses; no cloud session was started',passed:checks.filter(c=>c.ok).length,failed:checks.filter(c=>!c.ok).length,checks,network,paidCalls:0};
  await writeFile(reportPath,JSON.stringify(result,null,2),{mode:0o600});
  console.log(JSON.stringify({passed:result.passed,failed:result.failed,report:reportPath}));process.exitCode=result.failed?1:0;
}
