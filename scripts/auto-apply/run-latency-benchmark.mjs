// One explicitly approved cloud create, or a FREE fully mocked transport dry run.
// Never use this as a real-employer runner. Reports contain no tokens or control URLs.
import http from 'node:http';
import { once } from 'node:events';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright-core';
import { browserDriver } from './browser.mjs';
import { describeQuestions } from './questions.mjs';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as student } from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { sha,consumeApproval,pixels,point,bits,stats } from './latency-tools.mjs';
import { calibrate,observeViewer,remoteSnapshot,isProviderHost,safeHost } from './latency-calibration.mjs';
import { mockViewer,MOCK_SCENARIOS } from './latency-mock-viewer.mjs';

const dry=process.argv.includes('--dry-run'),approvalPath=process.argv.find(a=>a.startsWith('--approval='))?.slice(11);
if(!dry&&!approvalPath)throw Error('An explicit single-use approval receipt is required.');
const arg=name=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3);
// FREE dry-run only: which mocked viewer behaviour to rehearse, the mocked remote viewport, and an optional
// smaller sample count for quick rehearsals. A paid run refuses all three and requires a full 'canvas' rehearsal.
if(!dry&&(arg('mock-scenario')||arg('mock-remote-viewport')||arg('mock-remote-dpr')||arg('samples')))throw Error('Mock options are only valid with --dry-run.');
// Defaults reproduce what the provider actually served in the second paid attempt: an <img> stream of a
// 1280×588 viewport at device scale 2 (a 1280×800 screen minus 212 px of browser window UI).
const mockScenario=dry?arg('mock-scenario')??'img':null;
if(dry&&!MOCK_SCENARIOS.includes(mockScenario))throw Error('Unknown --mock-scenario.');
// Default deliberately NOT 1280×800: the first paid attempt's calibration silently assumed that size.
const [mockW,mockH]=(arg('mock-remote-viewport')??'1280x588').split('x').map(Number),mockDpr=Number(arg('mock-remote-dpr')??2);
if(dry&&!(mockW>=100&&mockH>=100&&mockW<=6144&&mockH<=3456&&[1,2,3].includes(mockDpr)))throw Error('Invalid --mock-remote-viewport or --mock-remote-dpr.');
const TEST='fuhcepacsnnqfovlhkof',MAIN='hkwrkcaktrfwistwdclo',owner='d0000000-0000-4000-8000-00000000000d';
const id='77777777-7777-4777-8777-777777777777',base='http://localhost:3112',api='http://localhost:8788';
const origin='https://latency.applyra-test.invalid',path='/synthetic-form',root=resolve('out');
const html=await readFile('scripts/auto-apply/tests/cloud-latency-probe.html','utf8');
const plan=JSON.parse(await readFile('config/live-browser-latency-pilot.json','utf8'));
const sampleCount=dry&&arg('samples')?Number(arg('samples')):plan.sampleCountPerActionPerArm;
if(!(Number.isInteger(sampleCount)&&sampleCount>=1&&sampleCount<=plan.sampleCountPerActionPerArm))throw Error('Invalid --samples.');
const started=performance.now(),report={mode:dry?'FREE mocked stream (not cloud measurements)':'PAID controlled synthetic cloud stream',startedAt:new Date().toISOString(),sampleCount,
 ...(dry?{mockScenario,mockRemoteViewport:{width:mockW,height:mockH},mockRemoteDevicePixelRatio:mockDpr}:{}),
 clientIsolation:'DNS allowlist (localhost, browser-use.com) + HTTP routing; viewer WebSockets observed passively, never relayed',
 arms:[],checks:[],cloudCreateAttempts:0,mainRequests:0,unexpectedDestinations:[],blockedRequests:[],consentSource:'Owner explicitly authorized diagnostic inputs; no real student takeover receipt fabricated',subjectiveObservations:'No human subjective latency rating collected'};
const check=(ok,label)=>{report.checks.push({label,passed:!!ok});if(!ok)throw Error(label);};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const now=()=>performance.now(),epoch=()=>performance.timeOrigin+performance.now();
let client,server,driver,remotePage,workerBrowser,cloud,knownId,liveUrl,deadline=Infinity,localTimer,aborted=false,stopped=false;
let auth,viewerSize={width:1056,height:748},mockActive=false,providerStarted,mock=null,dryRemoteBrowser;
const fileHashes={};
async function walk(dir){for(const e of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const p=resolve(dir,e.name);if(e.isDirectory())await walk(p);else fileHashes[p.slice(process.cwd().length+1)]=sha(await readFile(p));}}
await walk(root);
for(const file of ['scripts/auto-apply/run-latency-benchmark.mjs','scripts/auto-apply/latency-tools.mjs','scripts/auto-apply/latency-calibration.mjs','scripts/auto-apply/latency-mock-viewer.mjs','scripts/auto-apply/browser.mjs','scripts/auto-apply/tests/cloud-latency-probe.html','config/live-browser-latency-pilot.json'])fileHashes[file]=sha(await readFile(file));
const manifest=sha(JSON.stringify(fileHashes));report.manifest=manifest;
const productionHash=sha(await readFile('.env.local')); // Hash only, never parse/use production configuration.
async function env(file){const text=await readFile(file,'utf8');return Object.fromEntries(text.split(/\r?\n/).flatMap(l=>{const m=/^\s*(?:export\s+)?([A-Z_0-9]+)\s*=\s*(.*?)\s*$/.exec(l);return m?[[m[1],m[2].replace(/^(['"])(.*)\1$/,'$2')]]:[];}));}
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.woff2':'font/woff2','.txt':'text/plain','.json':'application/json'};
async function account(){return cloud.balance();}
async function stopCloud(){
 if(!knownId||stopped)return;
 // Keep the ID independently: the worker may discard a handle after an unconfirmed STOP.
 for(let i=0;i<3;i++){
  try{await cloud.api('PATCH',`/browsers/${knownId}`,{action:'stop'});}catch{/* still verify independently */}
  try{const s=await cloud.api('GET',`/browsers/${knownId}`);if(s.status==='stopped'){
   stopped=true;report.providerStopped=true;
   report.billing={browserUsd:s.browserCost,trafficUsd:s.proxyCost,trafficMb:s.proxyUsedMb,
    actualTotalUsd:s.browserCost!=null&&s.proxyCost!=null&&Number.isFinite(Number(s.browserCost))&&Number.isFinite(Number(s.proxyCost))?Number(s.browserCost)+Number(s.proxyCost):null};break;
  }}catch{/* bounded retry; never recreate */}
  await sleep(500);
 }
}
async function clock(source){
 const samples=[];
 for(let i=0;i<5;i++){const a=epoch(),remote=await source.evaluate(()=>performance.timeOrigin+performance.now()),b=epoch();samples.push({rttMs:b-a,offsetMs:remote-(a+b)/2});}
 samples.sort((a,b)=>a.rttMs-b.rttMs);return{...samples[0],uncertaintyMs:samples[0].rttMs/2};
}
async function capture(page,clip){const start=now(),png=await page.screenshot({clip,timeout:4000,animations:'allow'}),end=now();return{start,end,raw:await pixels(png)};}
function mappedCenters(map,rects,clip){return rects.map(r=>{const p=point(map,{x:r.x+r.width/2,y:r.y+r.height/2});return{x:p.x-clip.x,y:p.y-clip.y};});}
async function appContext(){
 const context=await client.newContext({viewport:{width:1440,height:1100},deviceScaleFactor:1,serviceWorkers:'block'});
 await context.addInitScript(({session,key})=>{if(location.origin==='http://localhost:3112')localStorage.setItem(key,JSON.stringify(session));},{session:auth,key:`sb-${TEST}-auth-token`});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.hostname.includes(MAIN)){report.mainRequests++;return route.abort();}
  if(u.origin===base)return route.continue();
  if(dry&&u.origin===origin&&u.pathname===path)return route.fulfill({status:200,contentType:'text/html',body:html});
  if(u.origin===api){
   const headers={'Access-Control-Allow-Origin':base,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
   const send=(status,data)=>route.fulfill({status,headers,contentType:'application/json',...(status===204?{}:{body:JSON.stringify(data)})});
   if(req.method()==='OPTIONS')return send(204);
   if(req.headers().authorization!==`Bearer ${auth.access_token}`)return send(401,{error:'authentication_required'});
   const browser=driver.sessionInfo(id),session={id,revision:1,status:'manual_review',error:null,target:{company:'Fictional company',title:'Controlled synthetic latency form',location:'Test only',url:origin+path,boardId:'synthetic',internshipId:id},questions:[],answers:{},drafts:{},cover:{mode:'skip'},rows:[],permission:null,usage:{calls:0,estimatedUsd:0},selectedResumeId:null,liveAvailable:!!browser,browser,expiresAt:new Date(Date.now()+deadline-now()).toISOString()};
   if(u.pathname===`/sessions/${id}`&&req.method()==='GET')return send(200,session);
   if(u.pathname===`/sessions/${id}/live`&&req.method()==='POST')return send(200,{url:await driver.reviewUrl(id)});
   return send(403,{error:'diagnostic_route_not_authorized'});
  }
  if(u.hostname===`${TEST}.supabase.co`){
   if(u.pathname==='/auth/v1/user'&&req.method()==='GET')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(auth.user)});
   if(u.pathname.startsWith('/rest/v1/')&&req.method()==='GET'){
    const table=u.pathname.split('/').at(-1),data=table==='profiles'?[{...student.profile,user_id:owner,onboarding_completed_at:'2026-01-01T00:00:00Z',onboarding_step:10}]:table==='questionnaire_responses'?[{...student.questionnaire,user_id:owner}]:[];
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(req.headers().accept?.includes('vnd.pgrst.object')?data[0]??null:data)});
   }
   return route.abort(); // No Auth refresh or database write from this short-lived client.
  }
  if(isProviderHost(u.hostname)){if(dry)return mock.fulfill(route);return route.continue();}
  if(!report.unexpectedDestinations.includes(u.hostname))report.unexpectedDestinations.push(u.hostname);
  // Host, resource type and first path segment only (never queries), to tell e.g. a viewer favicon from a stream need.
  const detail={host:u.hostname,type:req.resourceType(),pathPrefix:'/'+(u.pathname.split('/')[1]??'').slice(0,40)};
  if(report.blockedRequests.length<20&&!report.blockedRequests.some(b=>b.host===detail.host&&b.type===detail.type&&b.pathPrefix===detail.pathPrefix))report.blockedRequests.push(detail);
  return route.abort();
 });
 // The first paid attempt routed EVERY client WebSocket through Playwright (routeWebSocket + connectToServer),
 // which base64-relays each viewer message through this Node process: about 10 ms extra per message in a
 // free local measurement. The real viewer's sockets are therefore no longer routed. They are observed
 // passively, and the client browser can only resolve localhost and browser-use.com (launch arguments).
 context.on('page',p=>p.on('websocket',ws=>{let host='';try{host=new URL(ws.url()).hostname;}catch{/* invalid */}
  if(!isProviderHost(host)&&!report.unexpectedDestinations.includes('websocket:'+safeHost(host)))report.unexpectedDestinations.push('websocket:'+safeHost(host));}));
 // FREE dry run only: the mocked provider stream (no network at all).
 if(dry)await context.routeWebSocket(/.*/,ws=>{let host='';try{host=new URL(ws.url()).hostname;}catch{/* invalid */}if(isProviderHost(host))return mock.socket(ws);ws.close();});
 return context;
}
async function arm(context,label,embedded,{reconnect=false}={}){
 if(now()>deadline-35000||aborted)throw Error('bounded_time_limit');
 // The arm record is kept from the start, so its milestones survive every failure path.
 const a={label,embedded,reconnect,stage:'opening',inputTransport:'Client CDP Input to official viewer frame; not remote browser input',
  captureDurationsMs:[],livenessChangeGapsMs:[],observedStalls:[],samples:[]};
 report.arms.push(a);
 const page=await context.newPage();
 const observer=observeViewer(page,{external:mock?mock.stats:null});
 await page.bringToFront();
 let clip,viewer,viewerFrame,input,opened=now();
 try{
  if(embedded){
   await page.goto(`${base}/live-browser?session=${id}`,{waitUntil:'domcontentloaded',timeout:12000});
   viewer=page.locator('iframe');await viewer.waitFor({timeout:12000});await viewer.scrollIntoViewIfNeeded();a.applicationToViewerAttachedMs=now()-opened;
   viewerFrame=await (await viewer.elementHandle()).contentFrame();
   await viewerFrame.waitForLoadState('domcontentloaded',{timeout:12000}).then(()=>observer.markLoaded(),()=>{a.viewerLoadError='document_not_ready';});
   clip=await viewer.boundingBox();clip={x:Math.ceil(clip.x),y:Math.ceil(clip.y),width:Math.floor(clip.width),height:Math.floor(clip.height)};
  }else{
   await page.setViewportSize(viewerSize);a.applicationToViewerAttachedMs=0;
   await page.goto(liveUrl,{waitUntil:'domcontentloaded',timeout:15000}).then(()=>observer.markLoaded(),()=>{a.viewerLoadError='navigation_failed';});
   clip={x:0,y:0,...viewerSize};viewerFrame=page.mainFrame();
  }
  a.clientViewport=page.viewportSize();a.viewerBounds={width:clip.width,height:clip.height};
  // Fresh read-only snapshot of the controlled page for THIS viewer (viewport, visibility, marker geometry).
  a.stage='calibrating';
  const remote=await remoteSnapshot(remotePage);
  const clockBefore=await clock(remotePage);a.clockBefore=clockBefore;
  const cal=await calibrate({page,clip,remotePage,remote,offsetMs:clockBefore.offsetMs,observer,timeoutMs:20000,deadline:deadline-35000,aborted:()=>aborted});
  const {diagnostics,...outcome}=cal;
  a.calibration={...outcome,map:undefined,diagnostics};
  a.documentReadyMs=diagnostics.viewer?.domContentLoadedMs??null;a.firstSocketMessageMs=diagnostics.viewer?.firstSocketMessageMs??null;
  a.firstVisualChangeMs=diagnostics.visual.firstVisualChangeMs;a.calibratedMs=cal.verified?now()-opened:null;
  if(!cal.verified){report.diagnosis={arm:label,stage:'calibration',classification:cal.classification};throw Error(cal.classification);}
  // Calibrated map is in page coordinates; viewer-frame input coordinates are relative to the viewer frame.
  const globalMap=cal.map,map={...globalMap,x:globalMap.x-clip.x,y:globalMap.y-clip.y},geometry=remote.geometry;
  a.streamScale={x:map.sx,y:map.sy};a.remoteViewport=remote.viewport;
  input=await context.newCDPSession(viewerFrame);
  const move=(x,y)=>input.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  const click=async(x,y)=>{await move(x,y);await input.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});await input.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});};
  const source=remotePage; // Read-only remote ground truth, in the dry run and the paid run alike.
  const startSeq=await source.evaluate(()=>window.__sequence);
  a.stage=reconnect?'done':'measuring';
  if(reconnect)return;
  // Synthetic-only crop from sequence strip through liveness strip, never URLs or browser toolbar.
  // Union of every sequence and ticker cell (both now share the fixed top strip), padded by 3 px.
  const cells=[...geometry.sequence,...geometry.ticker];
  const top=point(globalMap,{x:Math.min(...cells.map(r=>r.x))-3,y:Math.min(...cells.map(r=>r.y))-3}),bottom=point(globalMap,{x:Math.max(...cells.map(r=>r.x+r.width))+3,y:Math.max(...cells.map(r=>r.y+r.height))+3});
  const probeClip={x:Math.floor(top.x),y:Math.floor(top.y),width:Math.ceil(bottom.x-top.x),height:Math.ceil(bottom.y-top.y)};
  const seqCenters=mappedCenters(globalMap,geometry.sequence,probeClip),tickCenters=mappedCenters(globalMap,geometry.ticker,probeClip);
  let lastTick=null,lastChange=null,lastCapture=null,currentSeq=startSeq;
  async function read(){
   const f=await capture(page,probeClip);a.captureDurationsMs.push(f.end-f.start);
   const sequence=bits(f.raw,seqCenters),tick=bits(f.raw,tickCenters);
   if(tick!==null&&tick!==lastTick){if(lastChange!==null){const gap=f.end-lastChange;a.livenessChangeGapsMs.push(gap);if(gap>500&&lastCapture&&f.start-lastCapture<250)a.observedStalls.push({gapMs:gap,captureUncertaintyMs:f.end-lastCapture});}lastChange=f.end;lastTick=tick;}
   lastCapture=f.end;return{...f,sequence};
  }
  for(const kind of ['click','scroll','typing']){
   const pos=point(map,geometry[kind]);
   if(kind==='typing'){await click(pos.x,pos.y);await sleep(150);}
   if(kind==='scroll')await move(pos.x,pos.y);
   for(let i=0;i<sampleCount;i++){
    if(now()>deadline-35000||aborted)throw Error('bounded_time_limit');
    const baseline=await read();if(baseline.sequence!==null)currentSeq=baseline.sequence;
    const inputAt=now(),inputEpoch=epoch();
    if(kind==='click')await click(pos.x,pos.y);
    else if(kind==='scroll')await input.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:pos.x,y:pos.y,deltaX:0,deltaY:80});
    else{await input.send('Input.dispatchKeyEvent',{type:'keyDown',key:'x',code:'KeyX',text:'x',unmodifiedText:'x',windowsVirtualKeyCode:88});await input.send('Input.dispatchKeyEvent',{type:'keyUp',key:'x',code:'KeyX',windowsVirtualKeyCode:88});}
    const dispatchMs=now()-inputAt;
    let observed=null,lastNonmatch=inputAt;
    while(now()-inputAt<2000&&now()<deadline-30000&&!aborted){
     const f=await read();if(f.sequence!==null&&f.sequence!==currentSeq){observed=f;break;}lastNonmatch=f.start;await sleep(15);
    }
    a.samples.push({kind,inputEpoch,dispatchMs,sequence:observed?.sequence??null,
     visibleLowerMs:observed?Math.max(0,lastNonmatch-inputAt):null,visibleUpperMs:observed?observed.end-inputAt:null,censored:!observed});
    if(observed)currentSeq=observed.sequence;
    // Keep sampling through the inter-action pause; an unobserved pause is not a stream stall.
    while(now()-inputAt<500&&!aborted){await read();await sleep(15);}
   }
  }
  const remoteSamples=await source.evaluate(s=>window.__samples.filter(v=>v.seq>s),startSeq),clockAfter=await clock(source);a.clockAfter=clockAfter;
  const uncertainty=Math.max(clockBefore.uncertaintyMs,clockAfter.uncertaintyMs)+Math.abs(clockAfter.offsetMs-clockBefore.offsetMs);
  for(const sample of a.samples){
   const event=remoteSamples.find(e=>e.seq===sample.sequence&&e.kind===sample.kind);
   if(!event){sample.remoteMatch=false;continue;}
   sample.remoteMatch=true;sample.clockUncertaintyMs=uncertainty;
   const handled=event.timeOrigin+event.received-clockBefore.offsetMs;
   sample.inputToRemoteMs=handled-sample.inputEpoch;sample.remoteEventQueueMs=event.eventQueueMs;
   sample.remoteToVisibleLowerMs=Math.max(0,sample.inputEpoch+sample.visibleLowerMs-handled);
   sample.remoteToVisibleUpperMs=sample.inputEpoch+sample.visibleUpperMs-handled;
  }
  for(const kind of ['click','scroll','typing']){
   const all=a.samples.filter(s=>s.kind===kind),valid=all.filter(s=>!s.censored&&s.remoteMatch);
   (a.summary??={})[kind]={attempted:all.length,matched:valid.length,censoredOrUnmatched:all.length-valid.length,
    visibleLower:stats(valid.map(s=>s.visibleLowerMs)),visibleUpper:stats(valid.map(s=>s.visibleUpperMs)),samplingUncertainty:stats(valid.map(s=>s.visibleUpperMs-s.visibleLowerMs)),
    inputToRemote:stats(valid.map(s=>s.inputToRemoteMs)),remoteToVisibleUpper:stats(valid.map(s=>s.remoteToVisibleUpperMs)),clockUncertaintyMs:uncertainty};
  }
  // Tell a broken measurement apart from slow streaming: did the remote page receive the input at all?
  for(const [kind,summary] of Object.entries(a.summary)){
   const received=remoteSamples.filter(e=>e.kind===kind).length,censored=a.samples.filter(x=>x.kind===kind&&x.censored).length;
   summary.remoteEventsReceived=received;
   summary.outcome=summary.matched===summary.attempted?'measured':received<summary.attempted/2?'measurement_failed_input_not_received'
    :censored>summary.attempted/2?'stream_response_not_seen_within_2s':'partially_measured';
  }
  a.stage='done';
  a.captureTiming=stats(a.captureDurationsMs);a.observedLivenessGapTiming=stats(a.livenessChangeGapsMs);
  console.log(JSON.stringify({stage:'arm_finished',label,matched:Object.values(a.summary).reduce((n,s)=>n+s.matched,0),stalls:a.observedStalls.length}));
 }finally{await input?.detach().catch(()=>{});await page.close().catch(()=>{});}
}

process.on('SIGINT',()=>{aborted=true;void stopCloud();});
process.on('SIGTERM',()=>{aborted=true;void stopCloud();});
try{
 check(plan.maxBrowserCreateAttempts===1&&plan.maxMinutes===8&&plan.proposedBudgetUsd===.05&&plan.sampleCountPerActionPerArm===20,'fixed approved limits');
 check(plan.viewerOrder.join(',')==='native,embedded,native'&&!plan.aiCalls&&!plan.submit&&!plan.employerAccess&&!plan.mainSupabaseAccess,'synthetic-only A-B-A plan');
 if(!dry){
  const preflight=JSON.parse(await readFile('/private/tmp/applyra-latency-preflight.json','utf8'));
  check(preflight.result.startsWith('PASS')&&Date.now()-Date.parse(preflight.checkedAt)<15*60000,'fresh free isolation preflight passed');
  const dryReport=JSON.parse(await readFile('/private/tmp/applyra-latency-free-result.json','utf8'));
  check(dryReport.result==='PASS'&&dryReport.manifest===manifest&&dryReport.guardTestsPassed===true&&dryReport.mockScenario==='img'
   &&dryReport.sampleCount===sampleCount&&dryReport.mockRemoteViewport?.width===1280&&dryReport.mockRemoteViewport?.height===588&&dryReport.mockRemoteDevicePixelRatio===2,
   'same-code full orchestration dry run (observed provider configuration: img stream, 1280×588 at scale 2) and approval guard passed');
  const frontend=await env('.env.frontend-test.local'),login=await env('.env.supabase-test-synthetic.local');
  check(frontend.NEXT_PUBLIC_SUPABASE_URL===`https://${TEST}.supabase.co`,'login pinned to TEST');
  const response=await fetch(`${frontend.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',redirect:'error',headers:{apikey:frontend.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:login.TEST_SYNTHETIC_STUDENT_EMAIL,password:login.TEST_SYNTHETIC_STUDENT_PASSWORD}),signal:AbortSignal.timeout(15000)});
  check(response.ok,'synthetic TEST login successful');auth=await response.json();check(auth.user.id===owner&&!!auth.user.email_confirmed_at,'verified synthetic TEST identity');
  const key=(await env('.env.browser.local')).BROWSER_USE_API_KEY;cloud=await browserUse({apiKey:key,quiet:true});
  const a=await account();check(a.activeSessionCount===0&&a.totalCreditsBalanceUsd>=.05,'fresh provider balance and zero active sessions');
 }else{
  const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600,iss:`https://${TEST}.supabase.co/auth/v1`})+'.synthetic-not-signed';auth={access_token:token,refresh_token:'synthetic-unused',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:owner,email:'synthetic@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{}}};
  cloud={async start(){mockActive=true;return{id:'free-mock-browser',cdpUrl:'mock',liveUrl:'https://live.browser-use.com/synthetic-free'};},async api(method){if(method==='PATCH')mockActive=false;return{status:mockActive?'active':'stopped',browserCost:0,proxyCost:0,proxyUsedMb:0};},async finalCost(){return{status:mockActive?'active':'stopped',browserCost:0,proxyCost:0,total:'0'};},async balance(){return{activeSessionCount:mockActive?1:0,totalCreditsBalanceUsd:1};}};
 }
 const originalStart=cloud.start;cloud.start=async options=>{
  check(report.cloudCreateAttempts===0,'sole create attempt remains unused');
  if(!dry)await consumeApproval(approvalPath,manifest);
  report.cloudCreateAttempts++;providerStarted=now();deadline=providerStarted+440000;
  const result=await originalStart(options);knownId=result.id; // retain even if subsequent validation/CDP fails
  localTimer=setTimeout(()=>{aborted=true;void stopCloud();},470000);return result;
 };
 server=http.createServer(async(req,res)=>{try{const p=decodeURIComponent(new URL(req.url,base).pathname),file=resolve(root,'.'+(p==='/'?'/index.html':p)),candidate=extname(file)?file:file+'.html';if(!file.startsWith(root+sep))throw Error('path');res.writeHead(200,{'Content-Type':mime[extname(candidate)]??'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(candidate));}catch{res.writeHead(404);res.end();}});
 server.listen(3112,'127.0.0.1');await once(server,'listening');
 // Client isolation at the resolver: this browser can reach only localhost and browser-use.com, for HTTP,
 // WebSockets and anything else, without relaying the viewer's stream through Playwright.
 client=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:dry,
  args:['--disable-background-networking','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE browser-use.com, EXCLUDE *.browser-use.com']});
 driver=await browserDriver({cloud,pilot:{origin,path,html,marker:plan.probeMarker,uploadPath:'/no-upload',maxUploadBytes:0,maxCreates:1,createRequest:{timeout:8,proxyCountryCode:null,profileId:null,enableRecording:false,solveCaptchas:false,extensionIds:[],browserScreenWidth:1280,browserScreenHeight:800,allowResizing:false}},
  connect:async url=>{if(!dry){const b=await chromium.connectOverCDP(url,{timeout:20000});workerBrowser=b;return b;}
   const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking']});dryRemoteBrowser=b;
   const c=await b.newContext({viewport:{width:mockW,height:mockH},deviceScaleFactor:mockDpr,serviceWorkers:'block'});remotePage=await c.newPage();return b;
  }});
 const target={provider:'pilot_fixture',company:'Fictional company',title:'Controlled synthetic latency form',url:origin+path};
 const inspection=await driver.inspect(target,{sessionId:id,onCloud:async cloudId=>{knownId=cloudId;}});
 if(!dry)remotePage=workerBrowser.contexts().flatMap(c=>c.pages()).find(p=>p.url()===origin+path);
 check(!!remotePage,'controlled worker page identified');
 await driver.fill({target,questions:describeQuestions(inspection.fields,student,target),answers:{},cover:{mode:'skip'},permission:{at:new Date().toISOString(),expiresAt:Date.now()+8*60000,resumeId:null}},
  {sessionId:id,data:student,resume:null,onCloud:async cloudId=>{knownId=cloudId;},onStage:async()=>{},isCancelled:async()=>aborted});
 // Make the controlled page the remote browser's active tab, then record what it really is (read-only).
 await remotePage.bringToFront();
 const remote=await remoteSnapshot(remotePage);
 report.remote={viewport:remote.viewport,devicePixelRatio:remote.devicePixelRatio,screen:remote.screen,visibilityState:remote.visibilityState,hasFocus:remote.hasFocus,markerVisibility:remote.markerVisibility,
  pagesInBrowser:dry?null:workerBrowser.contexts().reduce((n,c)=>n+c.pages().length,0),requestedScreen:{width:1280,height:800}};
 check(remote.markerPresent&&remote.tickerHistory&&remote.geometry.ticker.length===8&&remote.geometry.sequence.length===12,'controlled probe markers and ground-truth history present');
 // Before any viewer opens: every marker the measurement depends on must be visible on the remote page.
 // Otherwise stop now (shortest possible paid time) with an exact, non-ambiguous diagnosis.
 if(!remote.markerVisibility.ok){report.diagnosis={stage:'remote_precheck',classification:'probe_markers_outside_remote_viewport',failedMarkers:remote.markerVisibility.failed};throw Error('probe_markers_outside_remote_viewport');}
 if(dry){const decoy=mockScenario==='wrong_tab'?await (await dryRemoteBrowser.newContext({viewport:{width:mockW,height:mockH}})).newPage():null;
  if(decoy)await decoy.setContent('<body style="margin:0;background:#777"></body>');mock=mockViewer({remotePage,decoyPage:decoy,scenario:mockScenario});}
 // This is owner-authorized diagnostic control of a fictional form, not a real student's consent record.
 await driver.manualReview(id);liveUrl=await driver.reviewUrl(id);
 const context=await appContext();
 // Obtain actual Applyra iframe dimensions using an empty in-memory route before the paid viewer.
 const sizing=await context.newPage();await sizing.route('https://live.browser-use.com/**',r=>r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Unconnected sizing fixture</title>'}));
 await sizing.goto(`${base}/live-browser?session=${id}`,{waitUntil:'domcontentloaded',timeout:12000});await sizing.locator('iframe').waitFor({timeout:12000});const bounds=await sizing.locator('iframe').boundingBox();viewerSize={width:Math.floor(bounds.width),height:Math.floor(bounds.height)};await sizing.close();
 await arm(context,'A1 native',false);
 if(!dry){const s=await cloud.api('GET',`/browsers/${knownId}`);check(Number(s.browserCost??0)+Number(s.proxyCost??0)<.045,'reported spend below early-stop threshold');}
 await arm(context,'B Applyra embedded',true);
 await arm(context,'A2 native',false);
 await arm(context,'single deliberate reconnect',false,{reconnect:true});
 await context.close();
 check(report.cloudCreateAttempts===1,'exactly one browser create attempt');check(report.mainRequests===0,'zero MAIN requests');check(report.unexpectedDestinations.length===0,'no unexpected client destinations');
 check(report.arms.length===4&&report.arms.slice(0,3).every(a=>Object.keys(a.summary??{}).length===3&&Object.values(a.summary).every(s=>s.matched===sampleCount)),'all planned actions matched to visible and remote events');
 report.result='PASS';
}catch(error){report.result='FAIL';report.failure=report.checks.at(-1)?.passed===false?report.checks.at(-1).label:/^[a-z_]+$/.test(error.message)?error.message:'benchmark_operation_failed_no_private_details_logged';if(dry)report.freeOnlyDiagnostic=error.message.replace(/https?:\/\/[^\s)]+/g,'[mock-url]').slice(0,1000);process.exitCode=1;}
finally{
 clearTimeout(localTimer);
 await client?.close().catch(()=>{});
 await driver?.shutdown().catch(()=>{});
 await stopCloud();
 if(cloud){for(let i=0;i<8;i++){try{const a=await account();report.finalActiveSessionCount=a.activeSessionCount;if(a.activeSessionCount===0)break;}catch{report.finalActiveSessionCount=null;}await sleep(500);}}
 if(server)await new Promise(r=>server.close(r));
 report.runtimeSeconds=(now()-started)/1000;report.cloudElapsedSeconds=providerStarted?(now()-providerStarted)/1000:0;
 report.productionEnvUnchanged=sha(await readFile('.env.local'))===productionHash;
 if(report.cloudCreateAttempts&&(!stopped||report.finalActiveSessionCount!==0)){report.result='FAIL';report.cleanupWarning='Provider stop or zero-active check unconfirmed';process.exitCode=1;}
 if(dry){try{const t=JSON.parse(await readFile('/private/tmp/applyra-latency-guard-tests.json','utf8'));report.guardTestsPassed=t.passed===true&&t.toolsHash===fileHashes['scripts/auto-apply/latency-tools.mjs'];}catch{report.guardTestsPassed=false;}}
 const output=dry?'/private/tmp/applyra-latency-free-result.json':`/private/tmp/applyra-latency-paid-result-${report.startedAt.replace(/[:.]/g,'-')}.json`;
 await writeFile(output,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:dry?'w':'wx'}); // paid evidence is never overwritten
 console.log(JSON.stringify({result:report.result,failure:report.failure,output,runtimeSeconds:report.runtimeSeconds,cloudCreateAttempts:report.cloudCreateAttempts,providerStopped:report.providerStopped,activeSessions:report.finalActiveSessionCount,billing:report.billing,manifest}));
}
