// FREE wrapper benchmark and lifecycle checks. Uses the actual static Applyra UI,
// entirely mocked auth/API/viewer transports and a local DOM probe. No env files,
// real accounts, Supabase connections, cloud sessions, employers or paid calls.
import http from 'node:http';
import {once} from 'node:events';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium} from 'playwright-core';
import {SYNTHETIC_APPLYRA_STUDENT as student} from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
const label=process.argv.find(a=>a.startsWith('--label='))?.slice(8)??'current';
if(!/^[a-z0-9-]+$/.test(label))throw Error('invalid report label');
const root=resolve('out'),base='http://localhost:3111',api='http://localhost:8788',testRef='fuhcepacsnnqfovlhkof',mainRef='hkwrkcaktrfwistwdclo';
const id='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222';
const checks=[],events={embeddedDocuments:0,nativeDocuments:0,metadata:0,liveUrls:0,blockedExternal:0,mainAttempts:0,unexpectedApi:0};
const check=(ok,name)=>{checks.push({ok:Boolean(ok),name});if(!ok)throw Error(name);};
let browser,server,page,deadline=Date.now()+8*60000,status='manual_review',deny=false,holdLive=false,pendingLive=null;
const probe=await readFile(new URL('./tests/viewer-probe.html',import.meta.url),'utf8');
const fakeUser={id:owner,aud:'authenticated',role:'authenticated',email:'jordan.rivera@example.edu',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'email'},user_metadata:{}};
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600,iss:`https://${testRef}.supabase.co/auth/v1`})+'.synthetic-not-a-real-signature';
const session={access_token:token,refresh_token:'synthetic-not-a-real-refresh-token',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:fakeUser};
const appExpiresAt=new Date(Date.now()+3600000).toISOString();
const app=()=>({id,revision:1,status,error:null,target:{company:'Fictional company',title:'Synthetic internship',location:'Test only',boardId:'synthetic',url:'https://fixture.invalid/apply',internshipId:id},questions:[],answers:{},drafts:{},cover:{mode:'skip'},permission:null,rows:[],usage:{calls:0,estimatedUsd:0},selectedResumeId:null,liveAvailable:true,browser:{id:'opaque-synthetic-browser',connected:true,expiresAt:new Date(deadline).toISOString()},expiresAt:appExpiresAt});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.txt':'text/plain','.ico':'image/x-icon'};
const report={label,scope:'Local mock viewer DOM and real Applyra wrapper only; NOT cloud input/stream latency',paidCalls:0,realAccounts:0,checks,events};
const stats=arr=>{const a=[...arr].sort((a,b)=>a-b);return{n:a.length,p50Ms:+a[Math.floor((a.length-1)*.5)].toFixed(2),p95Ms:+a[Math.ceil((a.length-1)*.95)].toFixed(2)};};
async function samples(frame){
 const first=await frame.evaluate(()=>window.__samples.length);
 for(let i=0;i<8;i++)await frame.locator('#click').click();
 await frame.locator('#typing').click();for(let i=0;i<8;i++)await frame.locator('#typing').press('x');
 await frame.locator('#scroll').hover();
 for(let i=0;i<8;i++){const n=await frame.evaluate(()=>window.__samples.filter(s=>s.kind==='scroll').length);await frame.page().mouse.wheel(0,80);await frame.waitForFunction(n=>window.__samples.filter(s=>s.kind==='scroll').length>n,n);}
 await frame.waitForFunction(n=>window.__samples.length>=n+24,first);
 const result=await frame.evaluate(n=>window.__samples.slice(n),first);
 return Object.fromEntries(['click','typing','scroll'].map(kind=>[kind,{eventToPaintOpportunity:stats(result.filter(s=>s.kind===kind).map(s=>s.eventToPaintOpportunityMs)),eventQueue:stats(result.filter(s=>s.kind===kind).map(s=>s.eventQueueMs)),allTrusted:result.filter(s=>s.kind===kind).every(s=>s.trusted)}]));
}
try{
 server=http.createServer(async(req,res)=>{try{const path=decodeURIComponent(new URL(req.url,base).pathname),file=resolve(root,'.'+(path==='/'?'/index.html':path)),candidate=extname(file)?file:file+'.html';if(!file.startsWith(root+sep))throw Error('path refused');res.writeHead(200,{'Content-Type':mime[extname(candidate)]??'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(candidate));}catch{res.writeHead(404);res.end();}});
 server.listen(3111,'127.0.0.1');await once(server,'listening');
 browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
 await context.addInitScript(({session,key})=>{localStorage.setItem(key,JSON.stringify(session));},{session,key:`sb-${testRef}-auth-token`});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin===base)return route.continue();
  if(u.hostname==='live.browser-use.com'&&u.pathname==='/view/local-synthetic-probe'){
   if(req.frame().parentFrame())events.embeddedDocuments++;else events.nativeDocuments++;
   return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:probe});
  }
  if(u.origin===api){
   const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
   const send=(code,body)=>route.fulfill({status:code,headers,contentType:'application/json',...(code===204?{}:{body:JSON.stringify(body)})});
   if(req.method()==='OPTIONS')return send(204);
   if(deny)return send(403,{error:'beta_not_approved'});
   if(u.pathname===`/sessions/${id}`){events.metadata++;return send(200,app());}
   if(u.pathname===`/sessions/${id}/live`){events.liveUrls++;if(holdLive)return new Promise(resolve=>{pendingLive=async()=>{try{await send(200,{url:'https://live.browser-use.com/view/local-synthetic-probe'});}catch{}resolve();};});return send(200,{url:'https://live.browser-use.com/view/local-synthetic-probe'});}
   if(u.pathname===`/sessions/${id}/cancel`){status='cancelled';return send(200,app());}
   events.unexpectedApi++;return send(404,{error:'application_not_found'});
  }
  if(u.hostname===`${testRef}.supabase.co`){
   if(u.pathname==='/auth/v1/user')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fakeUser)});
   if(u.pathname.startsWith('/rest/v1/')){
    const table=u.pathname.split('/').at(-1);
    const data=table==='profiles'?[{...student.profile,user_id:owner,onboarding_completed_at:'2026-01-01T00:00:00Z',onboarding_step:10}]:table==='questionnaire_responses'?[{...student.questionnaire,user_id:owner}]:[];
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(req.headers().accept?.includes('vnd.pgrst.object')?data[0]??null:data)});
   }
  }
  if(u.hostname.includes(mainRef))events.mainAttempts++;
  events.blockedExternal++;return route.abort();
 });
 await context.routeWebSocket(/.*/,ws=>ws.close());
 page=await context.newPage();page.setDefaultTimeout(20000);
 const start=performance.now();await page.goto(`${base}/live-browser?session=${id}`);
 const frameLocator=page.frameLocator('iframe');await frameLocator.locator('#click').waitFor();
 report.navigationToMockReadyMs=+(performance.now()-start).toFixed(2);
 const iframe=page.locator('iframe'),element=await iframe.elementHandle(),embedded=await element.contentFrame();
 report.embeddedLocalProbe=await samples(embedded);
 const initial=events.embeddedDocuments;
 await page.waitForTimeout(5500);
 report.steadyStateDocumentReloads=events.embeddedDocuments-initial;
 check(report.steadyStateDocumentReloads===0,'heartbeat and countdown do not navigate the iframe');
 await page.evaluate(()=>{window.__testVisibility='visible';Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__testVisibility});Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__testVisibility==='hidden'});});
 const cycles=[];
 for(let i=0;i<3;i++){
  const before=events.embeddedDocuments,t=performance.now();
  await page.evaluate(()=>{window.__testVisibility='hidden';document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForTimeout(80);
  const mountedWhileHidden=await iframe.count();
  await page.evaluate(()=>{window.__testVisibility='visible';document.dispatchEvent(new Event('visibilitychange'));});
  await frameLocator.locator('#click').waitFor();
  // Give any async authorization refresh a chance to complete before sampling.
  await page.waitForTimeout(150);
  cycles.push({documentReloads:events.embeddedDocuments-before,mountedWhileHidden,resumeToMockReadyMs:+(performance.now()-t-80).toFixed(2)});
 }
 report.simulatedVisibilityCycles=cycles;
 report.inputSurvivedVisibility=await frameLocator.locator('#typing').inputValue()==='xxxxxxxx';
 const checkButton=page.getByRole('button',{name:/Check connection|Reconnect existing session/});
 const beforeCheck=events.embeddedDocuments;await checkButton.click();await frameLocator.locator('#click').waitFor();await page.waitForTimeout(200);
 report.manualConnectionCheckReloads=events.embeddedDocuments-beforeCheck;
 const reloadButton=page.getByRole('button',{name:'Reload viewer',exact:true});
 if(await reloadButton.count()){
  const before=events.embeddedDocuments;await reloadButton.click();
  await page.waitForFunction(()=>Boolean(document.querySelector('iframe')));
  await frameLocator.locator('#click').waitFor();await page.waitForTimeout(200);
  report.explicitViewerReloads=events.embeddedDocuments-before;
  check(report.explicitViewerReloads===1,'explicit viewer reload recreates only its document once');
 }
 const bounds=await iframe.boundingBox();
 // Sequential native comparison; the inactive embedded page may pause but no paid session exists.
 const native=await context.newPage();await native.setViewportSize({width:Math.floor(bounds.width),height:Math.floor(bounds.height)});
 const nativeStart=performance.now();await native.goto('https://live.browser-use.com/view/local-synthetic-probe');await native.locator('#click').waitFor();
 report.nativeMockDocumentReadyMs=+(performance.now()-nativeStart).toFixed(2);report.nativeLocalProbe=await samples(native.mainFrame());await native.close();await page.bringToFront();
 if(await reloadButton.count()){
  holdLive=true;await reloadButton.click();
  const limit=Date.now()+3000;while(!pendingLive&&Date.now()<limit)await new Promise(r=>setTimeout(r,20));
  check(Boolean(pendingLive),'delayed viewer-link request reached the synthetic backend');
  deny=true;await page.evaluate(()=>{window.__testVisibility='hidden';document.dispatchEvent(new Event('visibilitychange'));window.__testVisibility='visible';document.dispatchEvent(new Event('visibilitychange'));});
  await page.locator('iframe').waitFor({state:'detached',timeout:10000});
  holdLive=false;if(pendingLive)await pendingLive();await page.waitForTimeout(200);
  check(await page.locator('iframe').count()===0,'late viewer credential cannot restore a revoked session');
 }else{deny=true;await page.locator('iframe').waitFor({state:'detached',timeout:10000});}
 check(true,'revoked authorization removes the viewer');
 deny=false;await checkButton.click();await frameLocator.locator('#click').waitFor();
 deadline=Date.now()+1800;await checkButton.click();await page.locator('iframe').waitFor({state:'detached',timeout:6000});check(true,'actual deadline removes the viewer');
 await page.getByRole('button',{name:'Close browser',exact:true}).click();
 await page.getByRole('heading',{name:'Application preparation cancelled',exact:true}).waitFor();
 check(await page.locator('iframe').count()===0,'cancellation keeps the viewer removed');
 await page.evaluate(()=>{window.__testVisibility='hidden';document.dispatchEvent(new Event('visibilitychange'));window.__testVisibility='visible';document.dispatchEvent(new Event('visibilitychange'));});
 check(await checkButton.isEnabled(),'visibility after cancellation does not leave connection controls locked');
 check(events.mainAttempts===0&&events.blockedExternal===0&&events.unexpectedApi===0,'no MAIN, database, employer or actual provider requests');
 if(process.argv.includes('--assert-improved')){
  check(cycles.every(c=>c.documentReloads===0&&c.mountedWhileHidden===1),'visibility changes preserve the same iframe');
  check(report.inputSurvivedVisibility,'viewer input survives visibility changes');
  check(report.manualConnectionCheckReloads===0,'checking authorization preserves the current stream');
 }
}catch(e){report.failure=String(e.message).split('\n')[0].slice(0,180);checks.push({ok:false,name:'benchmark did not complete'});}
finally{
 await browser?.close().catch(()=>{});if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
 report.finishedAt=new Date().toISOString();report.passed=checks.filter(c=>c.ok).length;report.failed=checks.filter(c=>!c.ok).length;
 const path=`/private/tmp/applyra-viewer-performance-${label}.json`;await writeFile(path,JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify(report));console.log('Report: '+path);process.exitCode=report.failed?1:0;
}
