import assert from 'node:assert/strict';
import test from 'node:test';
import { createResumeHandler } from '../../supabase/functions/resume-prefill/handler.ts';
import { CONSENT_VERSION } from '../../supabase/functions/_shared/resume-contract.ts';
import { pdf, draft } from './resume-fixtures.mjs';
const U='11111111-1111-4111-8111-111111111111', R='33333333-3333-4333-8333-333333333333', J='44444444-4444-4444-8444-444444444444';
const config={url:'https://synthetic.example.org',anonKey:'fixture-public-key',serviceKey:'fixture-backend-key',aiKey:'fixture-ai-key',origins:['https://applyra.example.org'],enabled:true};
function fixture(options={}) {
  const file=pdf();
  const counts={download:0,parse:0,claim:0,extract:0,updates:[]};
  const resume={id:R,user_id:U,storage_path:`${U}/resume.pdf`,mime_type:'application/pdf',file_size:file.length};
  function query(table, backend=false) {
    let update;
    const filters={};
    const q={ select(){return q;},eq(k,v){filters[k]=v;return q;}, update(value){update=value;counts.updates.push(value);return q;},
      maybeSingle:async()=>{
        if (table==='resumes') return {data:options.otherOwner ? null : resume,error:null};
        if (table==='resume_parse_jobs') return {data:backend&&update ? {id:J} : {id:J,user_id:U,resume_id:R,storage_path:resume.storage_path,status:'ready',draft:draft(),expires_at:'2099-01-01'},error:null};
        return {data:null,error:null};
      }, then(resolve,reject){return q.maybeSingle().then(resolve,reject);} };
    return q;
  }
  const client=(_url,key)=>({auth:{getUser:async()=>({data:{user:options.invalidToken ? null : {id:U}},error:null})},
    from:table=>query(table,key===config.serviceKey),
    storage:{from:()=>({download:async()=>{counts.download++;return{data:new Blob([file]),error:null};}})},
    rpc:async(name,args)=>{counts.claim++;assert.equal(name,'claim_resume_parse');assert.equal(args.p_user,U);assert.equal(args.p_path,resume.storage_path);
      return options.limit ? {data:null,error:{message:'parse_limit'}} : {data:{claimed:!options.cached,job:{id:J,status:'ready',draft:draft()}},error:null};}
  });
  const handler=createResumeHandler({...config,...options.config},{client,
    extract:async()=>{counts.extract++;return 'Synthetic readable resume. No real student information.';},
    parse:async()=>{counts.parse++;if(options.parseFailure) throw new Error('must not expose this provider payload');return draft();}});
  const request=(patch={},headers={})=>new Request('https://synthetic.example.org/functions/v1/resume-prefill',{
    method:'POST',headers:{Authorization:'Bearer synthetic-session',Origin:'https://applyra.example.org','Content-Type':'application/json',...headers},
    body:JSON.stringify({action:'parse',requestId:J,resumeId:R,consent:CONSENT_VERSION,...patch})});
  return {handler,request,counts};
}
test('external processing requires enabled backend, authenticated student, allowed origin and explicit consent',async()=>{
  for(const options of [{config:{enabled:false}},{invalidToken:true}]){
    const h=fixture(options);assert.notEqual((await h.handler(h.request())).status,200);assert.equal(h.counts.parse,0);assert.equal(h.counts.download,0);
  }
  const h=fixture();
  assert.equal((await h.handler(h.request({consent:null}))).status,400);
  assert.equal((await h.handler(h.request({}, {Origin:'https://untrusted.example.org'}))).status,403);
  assert.equal((await h.handler(h.request({}, {Authorization:''}))).status,401);
  assert.equal(h.counts.parse,0);assert.equal(h.counts.download,0);
});
test('cross-user resume IDs fail before private download, extraction or paid calls',async()=>{
  const h=fixture({otherOwner:true});assert.equal((await h.handler(h.request())).status,404);
  assert.equal(h.counts.download,0);assert.equal(h.counts.extract,0);assert.equal(h.counts.parse,0);
});
test('authenticated parse claims cost budget and stores validated private suggestions only',async()=>{
  const h=fixture();const response=await h.handler(h.request());const result=await response.json();
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(result.status,'ready');assert.equal(h.counts.claim,1);assert.equal(h.counts.parse,1);
  assert.deepEqual(h.counts.updates,[{status:'ready',draft:draft()}]);
  assert.equal(result.user_id,undefined);assert.equal(result.storage_path,undefined);
});
test('repeat/cached calls and exhausted quotas do not invoke AI again',async()=>{
  const cached=fixture({cached:true});await cached.handler(cached.request());assert.equal(cached.counts.parse,0);
  const limited=fixture({limit:true});assert.equal((await limited.handler(limited.request())).status,429);assert.equal(limited.counts.parse,0);
  const status=fixture();await status.handler(status.request({action:'status',consent:null}));assert.equal(status.counts.download,0);assert.equal(status.counts.claim,0);
});
test('unexpected errors never disclose provider messages, text, tokens or keys',async()=>{
  const h=fixture({parseFailure:true});const result=await (await h.handler(h.request())).json();
  assert.equal(result.error,'processing_failed');assert.deepEqual(h.counts.updates,[{status:'failed',error_code:'processing_failed'}]);
  assert.ok(!JSON.stringify(result).includes('provider payload'));
});
