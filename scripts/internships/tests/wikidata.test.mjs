import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {companyFromEntity,wikidataCompanies,verifyBoard,pipelineFeed,summarize} from '../wikidata.mjs';
import {robotsRules,pageLinks,publicCareerClient,inspectCompany,automationRestricted} from '../public-careers.mjs';
import {normalized} from '../common.mjs';

const noop=async()=>{};
const statement=(value,rank='normal')=>({rank,id:'Q123$fixture',mainsnak:{snaktype:'value',datavalue:{value}}});
const entity={id:'Q123',lastrevid:1,labels:{en:{value:'SYNTHETIC COMPANY FIXTURE'}},claims:{P31:[statement({id:'Q783794'})],P856:[statement('https://example.com')]}};

test('Wikidata records use actual labels/current website statements, never invented names or slugs',()=>{
  const result=companyFromEntity(entity);assert.equal(result.company,entity.labels.en.value);assert.equal(result.officialWebsite,'https://example.com');
  assert.equal(companyFromEntity({...entity,labels:{}}),null);
  assert.equal(companyFromEntity({...entity,claims:{...entity.claims,P576:[statement('+2000-01-01')]}}),null);
  assert.equal(companyFromEntity({...entity,claims:{...entity.claims,P856:[statement('https://old.example.com','deprecated')]}}),null);
  const preferred=companyFromEntity({...entity,claims:{...entity.claims,P856:[statement('https://old.example.com'),statement('https://current.example.com','preferred')]}});
  assert.equal(preferred.officialWebsite,'https://current.example.com');
});

test('Wikidata adapter respects maxlag and bounded retries; requests only official API',async()=>{
  const calls=[];const waits=[];
  const result=await wikidataCompanies({limit:1,sleep:async ms=>waits.push(ms),fetcher:async(url,options)=>{
    assert.equal(url.origin,'https://www.wikidata.org');assert.equal(options.redirect,'error');assert.match(options.headers['User-Agent'],/ApplyraDiscovery/);
    calls.push(url.href);
    if(calls.length===1)return Response.json({error:{code:'maxlag'}});
    if(url.searchParams.get('action')==='query')return Response.json({query:{search:[{title:'Q123'}]}});
    return Response.json({entities:{Q123:entity}});
  }});
  assert.equal(result.companies.length,1);assert.equal(calls.length,3);assert.ok(waits.includes(5000));
  let tries=0;await assert.rejects(wikidataCompanies({limit:1,sleep:noop,fetcher:async()=>{tries++;return Response.json({error:{code:'maxlag'}});}}));assert.equal(tries,3);
});

test('robots rules apply path specificity, bot groups, wildcards, encoded paths and crawl delay',()=>{
  const rules=robotsRules('User-agent: *\nDisallow: /private\nAllow: /private/careers\nDisallow: /*?blocked=\nDisallow: /café\nCrawl-delay: 2\nUser-agent: OtherBot\nDisallow: /');
  assert.equal(rules.allowed('https://example.com/private/data'),false);
  assert.equal(rules.allowed('https://example.com/private/careers'),true);
  assert.equal(rules.allowed('https://example.com/jobs?blocked=yes'),false);
  assert.equal(rules.allowed('https://example.com/caf%C3%A9'),false);
  assert.equal(rules.delayMs,2000);
  assert.equal(robotsRules('User-agent: *\nDisallow: /\nUser-agent: ApplyraDiscovery\nAllow: /jobs').allowed('https://example.com/jobs'),true);
});

test('HTML extraction keeps explicit ATS IDs and nested career labels, discards nofollow/tracking',()=>{
  const links=pageLinks('<a href="/people"><span>Careers</span></a><a rel="nofollow" href="https://jobs.lever.co/do-not-follow">Jobs</a><iframe src="https://boards.greenhouse.io/embed/job_board?for=explicit_fixture&amp;tracking=x"></iframe>','https://example.com');
  assert.equal(links[0].text,'Careers');assert.equal(links[1].board.boardId,'explicit_fixture');assert.equal(links[1].url,'https://boards.greenhouse.io/explicit_fixture');assert.equal(links.length,2);
});

test('public career client honors robots redirects, deny rules, host rate limits and nofollow',async()=>{
  const calls=[];
  const client=publicCareerClient({sleep:noop,intervalMs:0,fetcher:async url=>{
    calls.push(url);
    if(url==='https://example.com/robots.txt')return new Response('',{status:301,headers:{location:'https://www.example.com/robots.txt'}});
    if(url.endsWith('/robots.txt'))return new Response('User-agent: *\nDisallow: /private');
    if(url.endsWith('/limited'))return new Response('',{status:429});
    return new Response('<html><a href="/jobs">Jobs</a></html>',{headers:{'x-robots-tag':'nofollow'}});
  }});
  assert.equal((await client.page('https://example.com/private')).reason,'robots_disallowed');assert.equal(calls.length,2);
  assert.equal((await client.page('https://example.com/')).links.length,0);
  assert.equal((await client.page('https://example.com/limited')).reason,'page_http_429');
  const before=calls.length;assert.equal((await client.page('https://example.com/other')).reason,'host_rate_limited_skip');assert.equal(calls.length,before);
});

test('company inspection visits explicit career links only and stops for clear anti-automation terms',async()=>{
  const calls=[];const client={page:async url=>{calls.push(url);return url==='https://example.com/'?{ok:true,url,links:[{url:'https://example.com/people',text:'Careers'}]}:{ok:true,url,links:[{url:'https://jobs.ashbyhq.com/explicit_fixture',text:'Open roles',board:{provider:'ashby',boardId:'explicit_fixture'}}]};}};
  const result=await inspectCompany({company:'SYNTHETIC',officialWebsite:'https://example.com/'},{client});assert.equal(result.boards[0].boardId,'explicit_fixture');assert.deepEqual(calls,['https://example.com/','https://example.com/people']);
  assert.equal(automationRestricted('You may not use robots or automated means to extract data.'),true);
  assert.equal(automationRestricted('Read our information and apply to open jobs.'),false);
});

test('real board verification can report zero matches without weakening importer empty guards',async()=>{
  const board={company:'SYNTHETIC',provider:'ashby',boardId:'explicit_fixture'};
  const result=await verifyBoard(board,{adapters:{ashby:async()=>({complete:true,total:5,rows:[]})}});assert.equal(result.verification,'verified');assert.equal(result.internshipCount,0);
  const empty=await verifyBoard(board,{adapters:{ashby:async()=>({complete:true,total:0,rows:[]})}});assert.equal(empty.verification,'empty_unconfirmed');
  const failed=await verifyBoard(board,{adapters:{ashby:async()=>{throw new Error('RAW PRIVATE DIAGNOSTIC');}}});assert.equal(failed.internshipCount,null);assert.ok(!failed.reason.includes('PRIVATE'));
});

test('pipeline feed carries verified identities with no invented authorization or database writes',()=>{
  const row=normalized({externalId:'fixture',title:'Software Intern',sourceUrl:'https://example.com/job',applicationUrl:'https://example.com/apply'});assert.ok(row);
  const report={runId:'SIMULATED_UNIT_TEST',companies:[{company:'SYNTHETIC',status:'ats_links_found',boards:[{provider:'ashby',boardId:'explicit_fixture',region:'global',careerUrl:'https://jobs.ashbyhq.com/explicit_fixture',verification:'verified',internshipCount:2,publishedListings:5}]}]};
  const feed=pipelineFeed(report);assert.equal(feed.companies[0].boardId,'explicit_fixture');assert.equal(feed.companies[0].policy,undefined);assert.equal(feed.provenance.publicationPermission,'unreviewed');
  const totals=summarize(report);assert.equal(totals.internshipListingsFound,2);assert.equal(totals.databaseWrites,0);
});

test('Wikidata CLI never loads env files or imports a credentialed database client',async()=>{
  const pkg=JSON.parse(await readFile(new URL('../../../package.json',import.meta.url),'utf8'));assert.equal(pkg.scripts['internships:wikidata'],'node scripts/internships/wikidata.mjs');
  const source=await readFile(new URL('../wikidata.mjs',import.meta.url),'utf8');assert.doesNotMatch(source,/from ['"].*backend|createBackendClient|\.rpc\(/);
});
