// Actual TSX components with synthetic hook state and mocked API transport.
// No Supabase credentials, real students, cloud browsers or model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { nodes,text } from '../../tests/resume-ui-harness.mjs';
const require=createRequire(import.meta.url);
const moduleSource=readFileSync(new URL('../../../src/components/auto-apply/workspace.tsx',import.meta.url),'utf8');
function harness(component='AutoApplyWorkspace'){
  let cursor=0;const hooks=[],deps=[],effects=[];
  const app={id:'synthetic-session',revision:2,status:'questions_ready',error:null,target:{company:'Fictional Company',title:'Student Intern',url:'https://jobs.lever.co/fictional/id',boardId:'fictional'},
    selectedResumeId:'primary',questions:[],answers:{},drafts:{},cover:{mode:'skip'},permission:null,rows:[],usage:{calls:0,estimatedUsd:0}};
  const own={profile:{fullName:'Fictional Student',school:'Example University',major:'CS',graduationYear:2028},resumes:[
    {id:'primary',fileName:'Fictional.pdf',size:100,mimeType:'application/pdf',isDefault:true},
    {id:'alternate',fileName:'Fictional.docx',size:200,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',isDefault:false}],primaryResumeId:'primary'};
  const calls=[],mod={exports:{}},h={app,own,calls,approved:false,reason:'beta_not_approved'};
  class ApiError extends Error{constructor(code){super(code);this.code=code;}}
  const request=async(path,token,body)=>{calls.push({path,token,body});if(path==='/beta/access')return h.approved?{allowed:true}:{allowed:false,reason:h.reason};
    if(path==='/preparation')return own;if(path.endsWith('/options')){app.selectedResumeId=body.resumeId;app.cover={mode:body.coverMode};}return structuredClone(app);};
  const react={...require('react'),useState(initial){const i=cursor++;if(!(i in hooks))hooks[i]=initial;return[hooks[i],v=>{hooks[i]=typeof v==='function'?v(hooks[i]):v;}];},
    useEffect(fn,next){const i=cursor++;if(JSON.stringify(deps[i])!==JSON.stringify(next)){deps[i]=next;effects.push(fn);}}};
  function dependency(name){
    if(name==='react')return react;if(name==='react/jsx-runtime')return require(name);
    if(name==='next/navigation')return{useSearchParams:()=>new URLSearchParams('job=synthetic-job')};
    if(name==='lucide-react')return new Proxy({},{get:(_,key)=>String(key)});
    if(name.endsWith('/session-provider'))return{useSession:()=>({userId:'fictional-student'})};
    if(name==='@/lib/auto-apply')return{betaEndpoint:()=> 'https://backend.applyra-test.invalid',betaRequest:request,BetaApiError:ApiError,
      BETA_BUSY:['inspecting','generating','opening','filling','verifying'],BETA_STATUS:{questions_ready:'Waiting for your review'}};
    if(name==='@/lib/application-options')return{AUTOFILL_PERMISSION_TEXT:'Information and selected files may be sent before final submission.'};
    if(name==='@/lib/live-browser')return{liveBrowserHref:id=>`/live-browser?session=${id}`};
    if(name==='@/lib/resumes')return{formatBytes:n=>`${n} B`};
    // Listing lookup + employer fallback (synthetic): the job id here is not a real listing, so the lookup is skipped.
    if(name==='@/lib/supabase')return{supabase:{from:()=>{throw new Error('the workspace must not query listings for a non-UUID job id');}}};
    if(name==='@/lib/auto-apply-links')return{autofillSupported:u=>/^https:\/\/(job-boards\.greenhouse\.io|boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com)\//.test(u)};
    if(name==='@/lib/internship-view')return{INTERNSHIP_ID:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i};
    if(name==='./employer-fallback')return{EmployerFallback:'EmployerFallback',FALLBACK_CODES:new Set(['live_employer_access_disabled','unsupported_application'])};
    if(name.startsWith('@/components/'))return new Proxy({},{get:(_,key)=>key==='inputStyles'?()=> 'test-control':({Button:'button',ButtonLink:'a',Field:'input',Notice:'aside'})[key]??String(key)});
    throw new Error(`Unexpected dependency ${name}`);
  }
  const code=ts.transpileModule(moduleSource+'\nexport {QuestionEditor,CoverLetterEditor};',{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  runInNewContext(code,{module:mod,exports:mod.exports,require:dependency,URL,URLSearchParams,AbortSignal,File,Uint8Array,
    window:{location:{href:'https://applyra-test.invalid/auto-apply?job=synthetic-job'},history:{replaceState(){}}},setInterval:()=>0,clearInterval(){}});
  h.render=props=>{cursor=0;return mod.exports[component](props??{});};
  h.effects=async()=>{while(effects.length){effects.shift()();await new Promise(setImmediate);}};
  // Access is decided by the backend: the page only asks, then loads the workspace if approved.
  h.settle=async()=>{h.render();await h.effects();h.render();await h.effects();return h.render();};
  h.approve=async()=>{h.approved=true;return h.settle();};
  return h;
}
test('website beta gate: unapproved or unverified accounts never initialize an application; no password field, token or secret in frontend source',async()=>{
  for(const reason of ['beta_not_approved','email_verification_required','beta_access_expired']){
    const h=harness();h.reason=reason;const tree=await h.settle();
    assert.equal(nodes(tree,n=>n.type==='input'&&n.props.type==='password').length,0,'no shared password prompt');
    assert.deepEqual(h.calls.map(c=>c.path),['/beta/access'],'nothing else is requested');
    assert.match(text(tree),new RegExp(reason));
  }
  const approved=harness();await approved.approve();
  assert.deepEqual(approved.calls.map(c=>c.path).slice(0,3),['/beta/access','/preparation','/sessions']);
  assert.ok(!moduleSource.includes('scrypt:'));assert.ok(!/beta-password|\/beta\/unlock|X-Applyra-Beta/.test(moduleSource));
});
test('saved automatic answers are listed before authorizing; no browser link is offered before the student takes control',async()=>{
  const h=harness();h.app.questions=[{id:'q-email',wording:'Email',kind:'text',required:true,options:[],policy:'auto',intent:'email',autoAnswer:'jordan.rivera@example.edu'},
    {id:'q-pay',wording:'Expected stipend',kind:'text',required:false,options:[],policy:'auto',intent:'compensation',autoAnswer:'USD 25 per hour (negotiable)'},
    {id:'q-file',wording:'Resume',kind:'file',required:true,options:[],policy:'auto',intent:'resume',autoAnswer:null}];
  let tree=await h.approve();
  const list=nodes(tree,n=>n.props?.['data-auto-answers'])[0];assert.ok(list,'saved answers are shown in the authorization step');
  assert.match(text(list),/Email.*jordan\.rivera@example\.edu/);assert.match(text(list),/Expected stipend.*USD 25 per hour \(negotiable\)/);
  const review=harness();review.app.status='ready_for_review';review.app.rows=[{question:'Email',required:true,status:'filled',requiredUnanswered:false}];tree=await review.approve();
  const buttons=nodes(tree,n=>n.type==='button').map(text);
  assert.equal(buttons.includes('Take control to review and submit myself'),false,'takeover happens only on the dedicated page');
  const liveNav=nodes(tree,n=>n.type==='a'&&text(n)==='Open Live Browser')[0];
  assert.equal(liveNav.props.href,'/live-browser?session=synthetic-session');
  assert.equal(liveNav.props.target,undefined,'navigation stays inside Applyra');
  assert.equal(review.calls.some(c=>/\/(live|manual-review)$/.test(c.path)),false,'preparation never releases viewer credentials');
  assert.equal(buttons.some(b=>/live-view link|private browser link/i.test(b)),false,'no link button before takeover');
  assert.equal(nodes(tree,n=>n.type==='a'&&/private browser/i.test(text(n))).length,0);
});
test('résumé selector defaults to primary; alternate/no résumé and optional cover mode only save options, never start autofill',async()=>{
  const h=harness();let tree=await h.approve();let selector=nodes(tree,n=>n.type==='select'&&n.props.id==='beta-resume')[0];
  assert.equal(selector.props.value,'primary');assert.match(text(selector),/Fictional.pdf.*Primary/);assert.match(text(selector),/Fictional.docx/);
  await selector.props.onChange({target:{value:'alternate'}});tree=h.render();selector=nodes(tree,n=>n.type==='select'&&n.props.id==='beta-resume')[0];assert.equal(selector.props.value,'alternate');
  await selector.props.onChange({target:{value:''}});tree=h.render();assert.equal(h.app.selectedResumeId,null);
  const cover=nodes(tree,n=>n.type==='select'&&n.props['aria-label']==='Cover letter choice')[0];assert.equal(cover.props.value,'skip');
  await cover.props.onChange({target:{value:'ai'}});assert.equal(h.app.cover.mode,'ai');assert.equal(h.calls.some(c=>/\/(fill|draft)$/.test(c.path)),false);
  const auth=nodes(h.render(),n=>n.type==='input'&&n.props.type==='checkbox').at(-1);assert.equal(auth.props.checked,false);
});
test('actual consent choices start unanswered, No stays No, optional skip is explicit',async()=>{
  let approved;const h=harness('QuestionEditor');const props={question:{id:'consent',wording:'May we send you text messages?',kind:'select',required:true,options:['Choose','Yes','No'],policy:'decision'},
    onSave:v=>{approved=v;},disabled:false,allowAi:false};
  let tree=h.render(props);const select=nodes(tree,n=>n.type==='select')[0];assert.equal(select.props.value,'');assert.match(text(tree),/May we send you text messages/);
  select.props.onChange({target:{value:'No'}});tree=h.render(props);nodes(tree,n=>n.type==='button'&&text(n)==='Approve this answer')[0].props.onClick();assert.equal(approved,'No');
  assert.equal(nodes(tree,n=>n.type==='button'&&text(n)==='Skip this question').length,0);
});
test('cover letter preview sends only the exact edited and explicitly approved text',()=>{
  const h=harness('CoverLetterEditor');let approved;
  const props={initialText:'Unapproved synthetic letter',disabled:false,onApprove:t=>{approved=t;},onReject:()=>{}};
  let tree=h.render(props);assert.equal(approved,undefined);nodes(tree,n=>n.type==='textarea')[0].props.onChange({target:{value:'My reviewed synthetic letter'}});
  tree=h.render(props);nodes(tree,n=>n.type==='button'&&text(n)==='Approve this letter')[0].props.onClick();assert.equal(approved,'My reviewed synthetic letter');
});
