import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { boardFromUrl, candidate, discover, parseCsv, robotsPermit } from '../discovery.mjs';
import { publicAddress, sourceFetch, sourceText, apiGetter } from '../source-http.mjs';
import { policyAllows, validateConfig } from '../source-policy.mjs';

const noop=async()=>{};
const policy={status:'approved',scope:'all_records',discover:true,apiAccess:true,store:true,publish:true,
  evidence:'SYNTHETIC TEST AUTHORIZATION',reviewedBy:'Test operator',expiresAt:'2099-01-01T00:00:00Z'};
const source={id:'fixture',kind:'json_feed',url:'https://feeds.example.com/directory/companies.json',enabled:true,autoOnboard:true,intervalHours:24,boardIntervalHours:24,policy};
const record={company:'Synthetic Company',careerUrl:'https://jobs.ashbyhq.com/synthetic_board'};

test('ATS URL detection extracts real path/query identifiers without slug guessing',()=>{
  assert.deepEqual(boardFromUrl('https://jobs.eu.lever.co/provided-id/job'),{provider:'lever',boardId:'provided-id',region:'eu'});
  assert.equal(boardFromUrl('https://boards.greenhouse.io/embed/job_board?for=given-id').boardId,'given-id');
  assert.equal(candidate({company:'Given',careerUrl:'https://boards.greenhouse.io/embed/job_board?for=given-id'}).careerUrl,'https://boards.greenhouse.io/given-id');
  for(const url of ['https://careers.example.com','https://jobs.ashbyhq.com.evil.com/guess','https://user:pass@jobs.lever.co/guess','http://jobs.lever.co/guess']) assert.equal(boardFromUrl(url),null);
  assert.equal(candidate({company:'Not A Slug',careerUrl:'https://careers.example.com'}),null);
  assert.throws(()=>candidate({...record,provider:'lever',boardId:'synthetic_board'}));
  assert.throws(()=>candidate({...record,provider:'ashby',boardId:'synthetic_board',region:'eu'}));
});

test('feed records cannot grant themselves publication rights',async()=>{
  const found=await discover(source,{sleep:noop,fetcher:async()=>Response.json({version:1,next:null,companies:[{...record,policy,enabled:true,accessReviewed:true}]})});
  assert.equal(found.candidates.length,1);
  assert.equal(found.candidates[0].policy,undefined);
  assert.equal(found.candidates[0].enabled,undefined);
});

test('authorization expiry, missing evidence and disabled sources stop before networking',async()=>{
  assert.equal(policyAllows(policy,'publish'),true);
  for(const change of [{status:'pending'},{expiresAt:'2000-01-01'},{evidence:''},{discover:false}]) {
    await assert.rejects(discover({...source,policy:{...policy,...change}},{fetcher:()=>assert.fail('No network allowed')}));
  }
  await assert.rejects(discover({...source,enabled:false},{fetcher:()=>assert.fail('No network allowed')}));
  assert.throws(()=>validateConfig({version:1,sources:[{...source,id:undefined}],boards:[]}));
});

test('complete paginated directory feeds deduplicate candidates and retain unresolved counts',async()=>{
  const calls=[];
  const result=await discover(source,{sleep:noop,fetcher:async url=>{
    calls.push(url);
    return Response.json({version:1,next:calls.length===1?'page2.json':null,companies:calls.length===1?[record]:[record,{company:'Unknown',careerUrl:'https://unknown.example.com/jobs'}]});
  }});
  assert.equal(result.candidates.length,1);assert.equal(result.records,3);assert.equal(result.unresolved,1);assert.equal(calls.length,2);
});

test('partial, malformed, redirected, looping and out-of-scope discovery batches fail closed',async()=>{
  for(const value of [
    {version:1,companies:[record]}, {version:1,next:null,companies:[record],complete:false},
    {version:1,next:'https://evil.example.com/page',companies:[record]},
    {version:1,next:source.url,companies:[record]},
    {version:1,next:null,companies:[record,{...record,company:'Different Employer'}]},
  ]) await assert.rejects(discover(source,{sleep:noop,fetcher:async()=>Response.json(value)}));
  await assert.rejects(sourceText(source.url,{sleep:noop,fetcher:async()=>new Response('partial',{status:206})}));
  await assert.rejects(sourceText(source.url,{sleep:noop,fetcher:async()=>new Response('',{status:302})}));
  await assert.rejects(sourceText(source.url,{sleep:noop,fetcher:async()=>new Response('partial',{headers:{'content-range':'0-1/20'}})}));
});

test('CSV supports quoted company names and rejects incomplete data',()=>{
  assert.deepEqual(parseCsv('company,careerUrl\r\n"Example, Inc",https://jobs.lever.co/given\r\n'),[{company:'Example, Inc',careerUrl:'https://jobs.lever.co/given'}]);
  assert.throws(()=>parseCsv('company,careerUrl\n"unfinished'));
  assert.throws(()=>parseCsv('company,careerUrl\nOnly a name'));
});

test('authorized sitemap and employer HTML adapters obey robots and never follow arbitrary links',async()=>{
  assert.equal(robotsPermit('User-agent: *\nDisallow: /'),false);
  for(const kind of ['sitemap','employer_page']) {
    const calls=[];
    const configured={...source,kind,company:'Synthetic Company',robotsReviewed:true};
    const result=await discover(configured,{sleep:noop,fetcher:async url=>{
      calls.push(url);
      if(url.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /');
      return new Response(kind==='sitemap'?'<urlset><url><loc>https://jobs.ashbyhq.com/given</loc></url></urlset>':'<html><a href="https://evil.example.com/never-fetch">Other</a><iframe src="https://jobs.ashbyhq.com/given"></iframe></html>');
    }});
    assert.equal(result.candidates[0].boardId,'given');assert.equal(calls.length,2);
    await assert.rejects(discover(configured,{sleep:noop,fetcher:async()=>new Response('User-agent: *\nDisallow: /')}));
  }
  await assert.rejects(discover({...source,kind:'sitemap',company:'Given',robotsReviewed:true},{sleep:noop,fetcher:async url=>new Response(url.endsWith('/robots.txt')?'Allow: /':'<!DOCTYPE x><urlset></urlset>')}));
});

test('discovery HTTP blocks local/private networks and pins reviewed DNS without credentials',async()=>{
  for(const address of ['127.0.0.1','10.0.0.1','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1','::1']) assert.equal(publicAddress(address),false);
  await assert.rejects(sourceFetch(source.url,{}, {resolver:async()=>[{address:'127.0.0.1',family:4}],requester:()=>assert.fail('Private network contacted')}));
  let pinned;
  const response=await sourceFetch(source.url,{}, {resolver:async()=>[{address:'93.184.216.34',family:4}],requester:(_url,options,callback)=>{
    assert.equal(options.agent,false);assert.equal(options.headers.Authorization,undefined);
    options.lookup('rebound-host',{},(_err,address)=>{pinned=address;});
    const req=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};
    req.end=()=>{const res=new EventEmitter();res.statusCode=200;res.headers={};res.complete=true;callback(res);queueMicrotask(()=>{res.emit('data',Buffer.from('safe'));res.emit('end');});};return req;
  }});
  assert.equal(pinned,'93.184.216.34');assert.equal(await response.text(),'safe');
});

test('ATS transport allows only documented API hosts and bounded retries',async()=>{
  const waits=[];let calls=0;
  const get=apiGetter({sleep:async n=>waits.push(n),fetcher:async()=>++calls===1?new Response('',{status:429,headers:{'retry-after':'2'}}):Response.json({jobs:[]})});
  await get('https://api.ashbyhq.com/posting-api/job-board/given');
  assert.equal(calls,2);assert.ok(waits.includes(2000));
  await assert.rejects(get('https://evil.example.com/steal'));
  assert.equal(calls,2);
});

test('optional licensed-feed tokens are backend-only, scoped to the reviewed feed and never sourced from Supabase credentials',async()=>{
  const token='SYNTHETIC_FEED_TEST_ONLY';
  const seen=[];
  await discover({...source,bearerEnv:'APPLYRA_FEED_PRIMARY_TOKEN'},{env:{APPLYRA_FEED_PRIMARY_TOKEN:token},sleep:noop,
    fetcher:async(url,options)=>{seen.push({url,token:options.bearerToken});return Response.json({version:1,next:null,companies:[record]});}});
  assert.equal(seen[0].token,token);assert.equal(seen[0].url,source.url);
  await assert.rejects(discover({...source,bearerEnv:'SUPABASE_SERVICE_ROLE_KEY'},{env:{SUPABASE_SERVICE_ROLE_KEY:token},fetcher:()=>assert.fail('Must not read/forward database key')}));
  await assert.rejects(discover({...source,bearerEnv:'APPLYRA_FEED_PRIMARY_TOKEN'},{env:{},fetcher:()=>assert.fail('Missing auth must fail before fetching')}));
  await assert.rejects(discover({...source,bearerEnv:'APPLYRA_FEED_PRIMARY_TOKEN'},{env:{APPLYRA_FEED_PRIMARY_TOKEN:token,SUPABASE_SERVICE_ROLE_KEY:token},fetcher:()=>assert.fail('Misfiled database key must not leave backend')}));
});
