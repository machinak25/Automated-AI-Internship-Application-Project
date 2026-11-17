// Reproduces Lever's nested résumé label without any employer, account or cloud requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {browserDriver} from '../browser.mjs';
import {describeQuestions} from '../questions.mjs';
import {inventoryInPage} from '../../browser-use-test/real-forms/engine.mjs';
import {questionIdentity,sha256} from '../security.mjs';
import {SYNTHETIC_APPLYRA_STUDENT as student} from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';

const CHROME=process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin='https://lever-label.applyra-test.invalid';
const target={provider:'lever',company:'Fictional Employer',title:'Synthetic Intern',url:origin+'/apply'};
const html=`<!doctype html><meta charset="utf-8"><title>Isolated Lever label regression</title><form>
<div class="application-question"><label><div class="application-label">Resume/CV ✱</div>
<a><span class="filename"></span><span>ATTACH RESUME/CV</span><input type="file" name="resume" accept=".pdf" required></a>
<span class="status">Ready</span></label></div>
<div class="application-question"><div class="application-label">Email</div><input name="email" type="email" required></div>
<div class="application-question"><div class="application-label">May we send SMS messages?</div><select name="sms"><option value="">Choose</option><option>Yes</option><option>No</option></select></div>
</form><script>document.querySelector('input[type=file]').addEventListener('change',e=>{document.querySelector('.filename').textContent=e.target.files[0]?.name||'';document.querySelector('.status').textContent='Attached; not submitted';});</script>`;

test('selecting a résumé changes display metadata, not question identity; actual wording and option changes still invalidate it',
 {skip:!existsSync(CHROME),timeout:45000},async()=>{
 let browser,page,creates=0,stopped=false;
 const cloud={start:async()=>{creates++;return{id:'fictional-browser',cdpUrl:'local-only',liveUrl:'https://live.browser-use.com/session/fictional'};},
  api:async()=>{stopped=true;},finalCost:async()=>({status:stopped?'stopped':'active',browserCost:0,proxyCost:0,total:0})};
 const driver=await browserDriver({cloud,fixture:{origin,fetch:async()=>({status:200,contentType:'text/html',body:html})},connect:async()=>{
  browser=await chromium.launch({executablePath:CHROME,headless:true});const create=browser.newContext.bind(browser);
  browser.newContext=async options=>{const context=await create(options);context.on('page',p=>{page=p;});return context;};return browser;
 }});
 try{
  const inspected=await driver.inspect(target,{keepOpen:true,sessionId:'label-test',onCloud:async()=>{}});
  const original=inspected.fields,questions=describeQuestions(original,student,target);
  assert.equal(original[0].group,'Resume/CV ✱');
  const buffer=Buffer.from('%PDF-1.4\nEntirely fictional résumé\n%%EOF');
  const state={target,questions,answers:{},cover:{mode:'skip'},permission:{at:new Date().toISOString(),expiresAt:Date.now()+60000,resumeId:'fictional-resume'}};
  const result=await driver.fill(state,{sessionId:'label-test',data:student,resume:{buffer,name:'Fictional-Resume.pdf',mimeType:'application/pdf',resumeId:'fictional-resume',sha256:sha256(buffer)},onCloud:async()=>{},onStage:async()=>{},isCancelled:async()=>false});
  assert.equal(result.rows.find(r=>r.intent==='resume').status,'filled');
  assert.equal(result.rows.find(r=>r.intent==='email').status,'filled','question guard allows the next factual field after upload');
  assert.equal(await page.locator('input[name=email]').inputValue(),student.profile.contact_email);
  assert.equal(await page.locator('select[name=sms]').inputValue(),'','consent is never inferred');
  assert.equal(await page.locator('.filename').textContent(),'Fictional-Resume.pdf');
  const after=await page.evaluate(inventoryInPage);
  assert.deepEqual(after.map(questionIdentity),original.map(questionIdentity),'exact question signatures remain required');
  assert.equal(creates,1,'same browser used for inspection and filling');
  await page.locator('.application-label').first().evaluate(el=>{el.textContent='Government identification ✱';});
  assert.notEqual(questionIdentity((await page.evaluate(inventoryInPage))[0]),questionIdentity(original[0]),'substantive wording still invalidates prior authorization');
  await page.locator('select[name=sms] option').last().evaluate(el=>{el.textContent='I agree';});
  assert.notEqual(questionIdentity((await page.evaluate(inventoryInPage))[2]),questionIdentity(original[2]),'changed consent options still invalidate prior authorization');
 }finally{await driver.shutdown();await browser?.close().catch(()=>{});}
});
