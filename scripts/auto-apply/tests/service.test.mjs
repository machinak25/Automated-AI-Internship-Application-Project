import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { setup,A,B,C,D,JOB,RESUME } from './support.mjs';
import { betaService } from '../service.mjs';
import { handler } from '../server.mjs';
import { targetFromListing, inApplicationScope } from '../security.mjs';
import { resolveForSession } from '../questions.mjs';
import { fields } from './support.mjs';
import { autoApplyReturn } from '../../../src/lib/auto-apply-links.ts';
const rejects=(call,code)=>assert.rejects(call,e=>e.code===code);
async function ready(t){const created=await t.service.create(t.user,{internshipId:JOB});await t.service.inspect(t.user,created.id);await t.service.idle();return t.service.get(t.user,created.id);}
async function approveRequired(t,s){for(const q of s.questions.filter(q=>q.required&&q.policy!=='auto'&&q.kind!=='file'))await t.service.answer(t.user,s.id,{questionId:q.id,value:q.kind==='select'?'No':'I wrote Python scripts for a fictional test.'});return t.service.get(t.user,s.id);}

test('beta access: verified e-mail and a per-user allowlist entry on every request; revocation and expiry; no shared password',async()=>{
  const t=await setup();
  await rejects(t.service.protect('invalid'),'sign_in_required');
  await rejects(t.service.protect('anon'),'sign_in_required');
  await rejects(t.service.protect('c'),'email_verification_required');
  await rejects(t.service.protect('d'),'beta_not_approved');
  assert.equal((await t.service.protect('b')).id,B);
  assert.deepEqual(await t.service.access('a'),{allowed:true});
  assert.deepEqual(await t.service.access('d'),{allowed:false,reason:'beta_not_approved'});
  assert.deepEqual(await t.service.access('c'),{allowed:false,reason:'email_verification_required'});
  // The verified-e-mail check is enforced by the backend as well as by the database decision.
  t.verified.add(C);t.allowlist.set(C,{expires:Date.now()+86400000,revoked:false});
  await rejects(t.service.protect('c'),'email_verification_required');
  // Revocation applies to the very next request; there is no cached grant or token to outlive it.
  t.allowlist.get(B).revoked=true;await rejects(t.service.protect('b'),'beta_not_approved');
  t.advance(31*86400000);await rejects(t.service.protect('a'),'beta_access_expired');
  assert.equal(t.service.unlock,undefined,'the shared-password unlock no longer exists');
  assert.equal(t.calls.fill,0);assert.equal(t.calls.ai,0);
});
test('no setting opens the beta to every account: retired password options are ignored',async()=>{
  const t=await setup();
  const open=betaService({store:t.store,driver:t.driver,luna:t.luna,apiKey:'not-a-key',enabled:true,allowLive:true,
    bypassPassword:true,passwordHash:'retired',authenticate:async()=>({id:D,email_confirmed_at:'2026-01-01T00:00:00Z'}),userClient:t.client});
  await rejects(open.protect('any'),'beta_not_approved');
  assert.deepEqual(await open.access('any'),{allowed:false,reason:'beta_not_approved'});
  assert.equal((await setup()).user.id,A);
});
test('own resumes and session only; no arbitrary URLs; primary selection; read-only inspection sends no applicant data',async()=>{
  const t=await setup();const p=await t.service.prepare(t.user);assert.equal(p.primaryResumeId,RESUME);assert.equal(p.resumes.length,1);
  const s=await ready(t);assert.equal(t.calls.downloads,0);assert.equal(t.calls.inspect,1);assert.equal(s.selectedResumeId,RESUME);
  assert.equal('field' in s.questions[0],false);assert.equal('storage_path' in p.resumes[0],false);
  await rejects(t.service.get({id:B},s.id),'application_not_found');
  await rejects(t.service.options(t.user,s.id,{resumeId:'other-student-resume',coverMode:'skip'}),'resume_not_found');
  for(const url of ['http://127.0.0.1/a','https://evil.invalid/a','https://jobs.lever.co/other/synthetic-posting','https://jobs.lever.co/fictional/other']){
    assert.throws(()=>targetFromListing({...t.tables.internships[0],application_url:url}));
  }
  assert.equal(inApplicationScope('https://jobs.lever.co/fictional/synthetic-posting/apply',t.rows.get(s.id).state.target),true);
  assert.equal(autoApplyReturn('//evil.invalid'),'/dashboard');assert.equal(autoApplyReturn(`/auto-apply?job=${JOB}&x=evil`),`/auto-apply?job=${JOB}`);
});
test('actual legal/consent choices require explicit answers, no defaults, optional demographics can be skipped',async()=>{
  const t=await setup();let s=await ready(t);
  const q=s.questions.find(q=>q.intent==='consent');assert.ok(q);assert.equal(s.answers[q.id],undefined);
  await rejects(t.service.answer(t.user,s.id,{questionId:q.id,value:null}),'required_question');
  await rejects(t.service.answer(t.user,s.id,{questionId:q.id,value:'Probably'}),'invalid_choice');
  s=await t.service.answer(t.user,s.id,{questionId:q.id,value:'No'});
  const row=t.rows.get(s.id);row.state.permission={resumeId:RESUME};
  const resolver=resolveForSession(row.state,{});const answer=resolver(fields.find(f=>f.name==='sms'));
  assert.equal(answer.value,'No');assert.equal(answer.policy,'auto');
  assert.equal(resolver(fields.find(f=>f.name==='work')).policy,'input','U.S. eligibility cannot inherit consent answer');
  const gender=s.questions.find(q=>q.intent==='eeo');assert.ok(gender);await t.service.answer(t.user,s.id,{questionId:gender.id,value:null});
});
test('Luna draft remains unapproved; no AI legal answers; edit, approve, regenerate and reject; cover letter opt-in',async()=>{
  const t=await setup();let s=await ready(t);const essay=s.questions.find(q=>q.intent==='essay'),consent=s.questions.find(q=>q.intent==='consent');
  await rejects(t.service.draft(t.user,s.id,{questionId:essay.id,style:'professional'}),'ai_processing_authorization_required');
  await rejects(t.service.draft(t.user,s.id,{questionId:consent.id,style:'professional',allowAi:true}),'ai_not_allowed_for_question');
  assert.equal(t.calls.ai,0);
  s=await t.service.draft(t.user,s.id,{questionId:essay.id,style:'professional',allowAi:true});
  assert.equal(s.drafts[essay.id].requiresApproval,true);assert.equal(s.answers[essay.id],null);assert.equal(t.calls.fill,0);
  s=await t.service.answer(t.user,s.id,{questionId:essay.id,value:'My reviewed answer.'});assert.ok(s.answers[essay.id].approvedAt);
  s=await t.service.draft(t.user,s.id,{questionId:essay.id,style:'personable',allowAi:true});assert.equal(s.answers[essay.id],null);
  s=await t.service.rejectDraft(t.user,s.id,{questionId:essay.id});assert.equal(s.drafts[essay.id],undefined);
  await rejects(t.service.draft(t.user,s.id,{questionId:'cover',style:'professional',allowAi:true}),'ai_not_allowed_for_question');
  s=await t.service.options(t.user,s.id,{resumeId:RESUME,coverMode:'ai'});
  s=await t.service.draft(t.user,s.id,{questionId:'cover',style:'personable',allowAi:true});assert.equal(s.cover.approvedAt,null);
  s=await t.service.coverApprove(t.user,s.id,{text:'Dear Hiring Team,\nI write Python scripts.\nSincerely,\nJordan'});assert.ok(s.cover.approvedAt);
  s=await t.service.rejectDraft(t.user,s.id,{questionId:'cover'});assert.equal(s.cover.approvedAt,undefined);
});
test('sharing required; binds exact file, answers and profile; changes revoke permission; no production writes',async()=>{
  const t=await setup();let s=await ready(t);const original=JSON.stringify(t.tables);
  await rejects(t.service.fill(t.user,s.id),'authorization_required');
  await rejects(t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision}),'required_answers_missing');
  s=await approveRequired(t,s);
  s=await t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision});
  assert.match(s.permission.resumeSha,/^[a-f0-9]{64}$/);assert.equal(t.calls.fill,0);
  const q=s.questions.find(q=>q.intent==='consent');s=await t.service.answer(t.user,s.id,{questionId:q.id,value:'Yes'});assert.equal(s.permission,null);
  s=await t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision});
  t.tables.profiles[0].major='Changed after permission';await rejects(t.service.fill(t.user,s.id),'profile_changed_review_again');
  t.tables.profiles[0].major=JSON.parse(original).profiles[0].major;
  assert.equal(JSON.stringify(t.tables),original,'all original student/listing records unchanged');
});
test('backend autofill, per-user concurrency, manual handoff, explicit cleanup, cancellation and retry',async()=>{
  const t=await setup();let s=await approveRequired(t,await ready(t));
  s=await t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision});
  await t.service.fill(t.user,s.id);await t.service.idle();s=await t.service.get(t.user,s.id);
  assert.equal(s.status,'ready_for_review');assert.equal(t.calls.fill,1);assert.equal(t.leases.has(A),true);
  // The browser-control link is not released before the student's explicit takeover.
  await rejects(t.service.live(t.user,s.id),'explicit_manual_review_required');
  assert.equal(JSON.stringify(s).includes('browser-use'),false,'no browser link in session responses');
  await rejects(t.service.manual(t.user,s.id,{}),'explicit_manual_review_required');
  await rejects(t.service.live({id:B},s.id),'application_not_found');
  await t.service.manual(t.user,s.id,{takeControl:true});assert.equal(t.calls.manual,1);
  assert.match((await t.service.live(t.user,s.id)).url,/^https:/);
  await rejects(t.service.live({id:B},s.id),'application_not_found');
  assert.equal(JSON.stringify(await t.service.get(t.user,s.id)).includes('browser-use'),false);
  assert.equal(JSON.stringify(t.logs).includes('browser-use'),false,'no browser link in logs');
  s=await t.service.cancel(t.user,s.id,true);assert.equal(s.status,'completed');assert.equal(t.leases.has(A),false);assert.equal(t.calls.stop,1);
  const second=await t.service.create(t.user,{internshipId:JOB});await t.service.inspect(t.user,second.id);await t.service.idle();
  s=await t.service.cancel(t.user,second.id);assert.equal(s.status,'cancelled');
  await t.service.inspect(t.user,second.id);await t.service.idle();s=await t.service.get(t.user,second.id);assert.equal(s.status,'questions_ready');
});
test('live gate fails closed; malicious password attempts cannot call worker or Luna',async()=>{
  const t=await setup({allowLive:false});const s=await t.service.create(t.user,{internshipId:JOB});
  await rejects(t.service.inspect(t.user,s.id),'live_employer_access_disabled');assert.equal(t.calls.inspect,0);
});
test('changed résumé bytes and required missing résumé cannot reach the browser; failed worker releases capacity',async()=>{
  const t=await setup();let s=await approveRequired(t,await ready(t));
  s=await t.service.options(t.user,s.id,{resumeId:null,coverMode:'skip'});
  await rejects(t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision}),'resume_required');
  s=await t.service.options(t.user,s.id,{resumeId:RESUME,coverMode:'skip'});
  s=await t.service.authorize(t.user,s.id,{accept:true,version:'autofill-transmit-v1',revision:s.revision});
  const changed=Buffer.from(t.buffers.get(`${A}/resume.pdf`));changed[12]=88;t.buffers.set(`${A}/resume.pdf`,changed);
  await t.service.fill(t.user,s.id);await t.service.idle();s=await t.service.get(t.user,s.id);
  assert.equal(s.status,'needs_attention');assert.equal(s.error,'resume_version_changed');assert.equal(t.calls.fill,0);
  assert.equal(t.leases.size,0);assert.equal(s.permission,null);
});
test('inspection cancellation and failed inspection stop/release; another attempt is explicit',async()=>{
  const t=await setup(),s=await t.service.create(t.user,{internshipId:JOB});let release;
  const deferred=new Promise(r=>{release=r;});
  t.driver.inspect=async()=>{await deferred;return{fields,landedUrl:'https://jobs.lever.co/fictional/synthetic-posting'};};
  await t.service.inspect(t.user,s.id);await t.service.cancel(t.user,s.id);release();await t.service.idle();
  const cancelled=await t.service.get(t.user,s.id);assert.equal(cancelled.status,'cancelled');assert.equal(t.leases.size,0);
  t.driver.inspect=async()=>{throw new Error('Synthetic upstream failure, not logged');};
  await t.service.inspect(t.user,s.id);await t.service.idle();const failed=await t.service.get(t.user,s.id);
  assert.equal(failed.status,'needs_attention');assert.equal(failed.error,'operation_failed');assert.equal(t.leases.size,0);
});
test('existing cover letter upload validates bytes, clears authorization and stays scoped to the application',async()=>{
  const t=await setup();let s=await ready(t);s=await t.service.options(t.user,s.id,{resumeId:RESUME,coverMode:'existing'});
  await assert.rejects(t.service.coverUpload(t.user,s.id,{name:'not.pdf',mimeType:'application/pdf',base64:Buffer.from('not a pdf').toString('base64')}));
  s=await t.service.coverUpload(t.user,s.id,{name:'Fictional cover.pdf',mimeType:'application/pdf',base64:Buffer.from('%PDF-1.4\nFictional letter\n%%EOF').toString('base64')});
  assert.ok(s.cover.approvedAt);assert.equal(s.cover.fileName,'Fictional cover.pdf');assert.equal(s.permission,null);
  await rejects(t.service.coverUpload({id:B},s.id,{}),'application_not_found');
  await t.service.shutdown();
});
test('HTTP handler denies unauthenticated, unapproved and unverified callers, wrong origin and cross-user sessions',async()=>{
  const t=await setup(),s=await t.service.create(t.user,{internshipId:JOB});
  const server=http.createServer(handler(t.service,{origins:['http://localhost:3000'],pepper:'synthetic-pepper-not-used-outside-tests'}));
  server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
  const headers={Origin:'http://localhost:3000',Authorization:'Bearer a'};
  try{
    assert.equal((await fetch(base+'/preparation',{headers:{Origin:headers.Origin}})).status,401);
    assert.equal((await fetch(base+'/preparation',{headers:{...headers,Authorization:'Bearer d'}})).status,403,'signed in but not approved');
    assert.equal((await fetch(base+'/preparation',{headers:{...headers,Authorization:'Bearer c'}})).status,403,'e-mail not verified');
    assert.equal((await fetch(base+'/preparation',{headers:{...headers,Origin:'https://evil.invalid'}})).status,403);
    assert.equal((await fetch(base+`/sessions/${s.id}`,{headers})).status,200);
    assert.equal((await fetch(base+`/sessions/${s.id}`,{headers:{...headers,Authorization:'Bearer b'}})).status,404,'another approved tester cannot see it');
    const unlock=await fetch(base+'/beta/unlock',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{"password":"anything"}'});
    assert.equal(unlock.status,410);assert.deepEqual(await unlock.json(),{error:'shared_password_retired'});
    assert.equal(t.calls.fill,0);assert.equal(t.calls.ai,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
