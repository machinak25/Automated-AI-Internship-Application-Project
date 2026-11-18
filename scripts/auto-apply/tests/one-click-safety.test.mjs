import test from 'node:test';
import assert from 'node:assert/strict';
import { pilotUsers } from '../../../supabase/functions/apply/access.ts';
import { supabaseDb } from '../../../supabase/functions/apply/db.ts';
import { browserUseCloud } from '../../../supabase/functions/apply/cloud.ts';
import { closeCloud } from '../../../supabase/functions/apply/worker.ts';
import { declarationKind } from '../../../supabase/functions/apply/policy.ts';

test('one-click membership is explicit and empty scope denies existing beta members',async()=>{
 let calls=0;const admin={async rpc(){calls++;return{data:'allowed',error:null};}};
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 assert.throws(()=>pilotUsers('not-a-uuid'));
 const closed=supabaseDb(admin,{url:'https://fixture.invalid',env:'test'},pilotUsers(''));
 assert.equal(await closed.access(a),'not_approved');assert.equal(calls,0);
 const scoped=supabaseDb(admin,{url:'https://fixture.invalid',env:'test'},pilotUsers(a));
 assert.equal(await scoped.access(b),'not_approved');assert.equal(await scoped.access(a),'allowed');assert.equal(calls,1);
});
test('failed provider reads never count as confirmed STOP; worker ID and budget stay reserved',async()=>{
 const cloud=browserUseCloud('synthetic',async()=>new Response('',{status:503}));
 await assert.rejects(cloud.stop('synthetic-browser'),/browser_cleanup_pending/);
 let writes=0,refunds=0;
 await assert.rejects(closeCloud({cloud,db:{async setWorker(){writes++;},async refundBudget(){refunds++;}},config:{browserMinutes:4}},
  {id:'run',user_id:'synthetic'}, {cloud_id:'synthetic-browser',cloud_expires_at:new Date(Date.now()+60000).toISOString()}),/browser_cleanup_pending/);
 assert.equal(writes,0);assert.equal(refunds,0);
});
test('ambiguous browser creation reserves its pending slot until the original provider timeout',async()=>{
 let cleared=0;
 await assert.rejects(closeCloud({db:{async setWorker(){cleared++;}},config:{browserMinutes:4}}, {id:'run'},
  {cloud_id:'pending',cloud_expires_at:new Date(Date.now()+60000).toISOString()}),/browser_cleanup_pending/);
 assert.equal(cleared,0);
});
test('standing privacy/accuracy permission never accepts added arbitration, waivers or screening terms',()=>{
 for(const text of ['I certify my answers are accurate and agree to binding arbitration','I acknowledge the privacy policy and terms of service',
  'I certify the information is correct and waive my rights','I consent to processing personal data and a background check'])
  assert.equal(declarationKind(text),'other');
 assert.equal(declarationKind('I certify that the information is true and accurate'),'accuracy');
 assert.equal(declarationKind('I acknowledge the applicant privacy notice'),'privacy');
});

test('concurrent cleanup refunds a confirmed browser reservation only once',async()=>{
 let id='one-browser',refunds=0,costWrites=0;
 const deps={cloud:{async stop(){return .001;}},config:{browserMinutes:4},db:{
  async clearBrowser(_run,expected){if(id!==expected)return false;id=null;return true;},
  async refundBudget(){refunds++;},async updateRun(){costWrites++;}
 }};
 const run={id:'run',user_id:'synthetic',browser_cost_usd:0},worker={cloud_id:id,cloud_expires_at:new Date(Date.now()+180000).toISOString()};
 await Promise.all([closeCloud(deps,run,worker),closeCloud(deps,run,worker)]);
 assert.equal(refunds,1);assert.equal(costWrites,1);assert.equal(id,null);
});
