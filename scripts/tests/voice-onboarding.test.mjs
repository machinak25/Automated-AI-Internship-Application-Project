import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAudio,validateSuggestions,validateEntries,entryInput,voicePatches,MAX_AUDIO_BYTES,VOICE_CONSENT} from '../../supabase/functions/_shared/voice-contract.ts';
import {createVoiceHandler} from '../../supabase/functions/voice-onboarding/handler.ts';
import {suggestFromVoice,TRANSCRIPTION_MODEL} from '../../supabase/functions/voice-onboarding/model.ts';
function wav(samples=1600){const b=new Uint8Array(44+samples*2),v=new DataView(b.buffer);for(const[o,s]of[[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])for(let i=0;i<s.length;i++)b[o+i]=s.charCodeAt(i);for(const[o,n]of[[4,b.length-8],[16,16],[24,16000],[28,32000],[40,samples*2]])v.setUint32(o,n,true);for(const[o,n]of[[20,1],[22,1],[32,2],[34,16]])v.setUint16(o,n,true);return b;}
const transcript='My name is Jordan Example. I study Biology at Fictional College. I graduate in 2028 and want remote internships.';
const suggestions=[{field:'school',value:'Fictional College',evidence:'Fictional College'},{field:'graduation_year',value:'2028',evidence:'graduate in 2028'},{field:'work_modes',value:'remote',evidence:'remote internships'}];
function fixture(opts={}){const calls={auth:0,limit:0,suggest:0};const handler=createVoiceHandler({enabled:true,key:'synthetic-key',origins:['https://synthetic.invalid'],...opts.config},{authenticate:async()=>{calls.auth++;return opts.badAuth?null:'fictional-user';},hasResume:async()=>!opts.noResume,limit:async()=>{calls.limit++;return !opts.limited;},suggest:async()=>{calls.suggest++;if(opts.providerError)throw Error('SECRET-PRIVATE-CONTENT');return {transcript,suggestions};}});return{calls,handler};}
function req(patch={}){const f=new FormData();f.set('audio',new Blob([wav()],{type:'audio/wav'}),'synthetic.wav');f.set('consent',patch.consent??VOICE_CONSENT);return new Request('https://synthetic.invalid/voice',{method:'POST',headers:{Origin:'https://synthetic.invalid',Authorization:'Bearer synthetic',...patch.headers},body:f});}
test('audio duration is independently bounded by validated PCM samples',()=>{assert.equal(validateAudio(wav()),.1);assert.equal(validateAudio(wav(180*16000)),180);assert.throws(()=>validateAudio(wav(180*16000+1)));const b=wav();b[22]=2;assert.throws(()=>validateAudio(b));assert.throws(()=>validateAudio(new Uint8Array(44)));const forged=wav();new DataView(forged.buffer).setUint32(40,2,true);assert.throws(()=>validateAudio(forged));});
test('evidence, duplicate fields, unsupported and fabricated answers fail closed',()=>{assert.deepEqual(validateSuggestions({suggestions},transcript),suggestions);for(const s of [{field:'requires_sponsorship',value:'false',evidence:'remote internships'},{field:'school',value:'Invented University',evidence:'Fictional College'},{field:'major',value:'Biology',evidence:'not in transcript'},{field:'work_modes',value:'unsafe',evidence:'remote internships'}])assert.throws(()=>validateSuggestions({suggestions:[s]},transcript));assert.throws(()=>validateSuggestions({suggestions:[suggestions[0],suggestions[0]]},transcript));});
test('selected suggestions produce narrow typed patches, never completion or consent',()=>{assert.deepEqual(voicePatches(suggestions),{profile:{school:'Fictional College',graduation_year:2028,work_modes:['remote']},questionnaire:{}});assert.deepEqual(voicePatches([]),{profile:{},questionnaire:{}});assert.throws(()=>voicePatches([{field:'auto_submit',value:'true',evidence:'yes'}]));});
test('disabled, disallowed origins, invalid auth and consent never call paid providers',async()=>{for(const [opts,request,status]of [[{config:{enabled:false}},req(),503],[{},req({headers:{Origin:'https://other.invalid'}}),403],[{badAuth:true},req(),401],[{},req({consent:'no'}),400],[{},req({headers:{Authorization:''}}),401]]){const f=fixture(opts);assert.equal((await f.handler(request)).status,status);assert.equal(f.calls.suggest,0);}});
test('authenticated OPTIONS is not needed and does not invoke providers',async()=>{const f=fixture();assert.equal((await f.handler(new Request('https://synthetic.invalid',{method:'OPTIONS',headers:{Origin:'https://synthetic.invalid'}}))).status,204);assert.deepEqual(f.calls,{auth:0,limit:0,suggest:0});});
test('paid limit is checked and fails closed before any provider request',async()=>{const f=fixture({limited:true});assert.equal((await f.handler(req())).status,429);assert.equal(f.calls.limit,1);assert.equal(f.calls.suggest,0);});
test('body cap applies without Content-Length, before model or rate calls',async()=>{const f=fixture();const r=new Request('https://synthetic.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic','Content-Type':'multipart/form-data; boundary=fixture'},body:new Uint8Array(MAX_AUDIO_BYTES+20001)});assert.equal((await f.handler(r)).status,413);assert.equal(f.calls.limit,0);assert.equal(f.calls.suggest,0);});
test('valid request returns suggestions only; raw provider errors are sanitized',async()=>{const f=fixture();const r=await f.handler(req());assert.equal(r.status,200);assert.deepEqual(await r.json(),{transcript,suggestions});assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(f.calls.suggest,1);const bad=fixture({providerError:true});const error=await bad.handler(req());assert.equal(error.status,422);assert.equal((await error.text()).includes('SECRET'),false);});
function provider(){const calls=[];const fetcher=async(url,opts)=>{calls.push({url,opts});if(url.endsWith('/transcriptions')){assert.equal(opts.body.get('model'),TRANSCRIPTION_MODEL);return Response.json({text:transcript});}const b=JSON.parse(opts.body);assert.equal(b.model,'gpt-6-luna');assert.equal(b.store,false);assert.equal(b.text.format.strict,true);return Response.json({model:'gpt-6-luna',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions})}]}]});};return{calls,fetcher};}
test('mocked speech-to-structured flow uses two bounded calls, no retries or database writes',async()=>{const f=provider();assert.deepEqual(await suggestFromVoice(wav(),'fixture',f.fetcher),{transcript,suggestions,entries:[]});assert.equal(f.calls.length,2);});
test('provider failures and unexpected text model are rejected with no fallback',async()=>{let calls=0;await assert.rejects(()=>suggestFromVoice(wav(),'fixture',async()=>{calls++;return new Response('private',{status:429});}),/provider_unavailable/);assert.equal(calls,1);const f=provider();await assert.rejects(()=>suggestFromVoice(wav(),'fixture',async(url,opts)=>url.endsWith('/transcriptions')?f.fetcher(url,opts):Response.json({model:'other',status:'completed',output:[]})),/invalid_suggestions/);});
test('guided request accepts only supported target questions and caps audio at 30 seconds',async()=>{const f=fixture();let form=new FormData();form.set('audio',new Blob([wav(31*16000)]),'synthetic.wav');form.set('consent',VOICE_CONSENT);form.set('question','school');const request=f=>new Request('https://synthetic.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic',Origin:'https://synthetic.invalid'},body:f});assert.equal((await f.handler(request(form))).status,400);assert.equal(f.calls.suggest,0);form=new FormData();form.set('audio',new Blob([wav()]),'synthetic.wav');form.set('consent',VOICE_CONSENT);form.set('question','requires_sponsorship');assert.equal((await f.handler(request(form))).status,400);assert.equal(f.calls.suggest,0);});
test('guided extraction cannot return other profile fields',async()=>{const f=provider();await assert.rejects(()=>suggestFromVoice(wav(),'fixture',f.fetcher,'school'),/invalid_suggestions/);});

test('a saved own resume is required server-side before any paid processing',async()=>{const f=fixture({noResume:true});const r=await f.handler(req());assert.equal(r.status,409);assert.equal((await r.json()).error,'resume_required');assert.equal(f.calls.limit,0);assert.equal(f.calls.suggest,0);});

test('restricted beta: only allow-listed user ids may process voice; others are refused before any provider call',async()=>{
  const allowed=fixture({config:{allowedUsers:['fictional-user']}});
  assert.equal((await allowed.handler(req())).status,200);assert.equal(allowed.calls.suggest,1);
  const blocked=fixture({config:{allowedUsers:['someone-else']}});
  const r=await blocked.handler(req());assert.equal(r.status,403);assert.equal((await r.json()).error,'not_enabled');
  assert.equal(blocked.calls.limit,0);assert.equal(blocked.calls.suggest,0);
  const open=fixture({config:{allowedUsers:[]}});assert.equal((await open.handler(req())).status,200);
});

const bioTranscript="I study business at UC Irvine. I led a nonprofit team of ten people and organized several hackathons.";
const bioEntries=[{entry_type:'leadership',title:'led a nonprofit team of ten people',organization:null,description:'led a nonprofit team of ten people',evidence:'led a nonprofit team of ten people'},{entry_type:'project',title:'organized several hackathons',organization:null,description:'organized several hackathons',evidence:'organized several hackathons'}];
test('free-form entries require exact quotes; invented titles, dates, orgs or numbers fail closed',()=>{
  assert.deepEqual(validateEntries(bioEntries,bioTranscript),bioEntries);
  assert.deepEqual(validateEntries(null,bioTranscript),[]);
  for(const bad of [
    {entry_type:'leadership',title:'President of a club',organization:null,description:null,evidence:'led a nonprofit team of ten people'}, // title not in transcript (invented)
    {entry_type:'internship',title:'led a nonprofit team of ten people',organization:'Google',description:null,evidence:'led a nonprofit team of ten people'}, // org not spoken
    {entry_type:'made_up',title:'organized several hackathons',organization:null,description:null,evidence:'organized several hackathons'}, // bad type
    {entry_type:'project',title:'organized several hackathons',organization:null,description:'built an app over 3 months',evidence:'organized several hackathons'}, // description invented
  ]) assert.throws(()=>validateEntries([bad],bioTranscript),/invalid_suggestions/);
  assert.throws(()=>validateEntries([bioEntries[0],bioEntries[0]],bioTranscript),/invalid_suggestions/); // duplicate
});
test('a confirmed voice entry maps to a profile_entries row with no inferred dates or organization',()=>{
  assert.deepEqual(entryInput(bioEntries[0]),{entry_type:'leadership',title:'led a nonprofit team of ten people',organization:null,location:null,start_month:null,start_year:null,end_month:null,end_year:null,is_current:false,description:'led a nonprofit team of ten people'});
});
function bioProvider(){return async(url,opts)=>{if(url.endsWith('/transcriptions'))return Response.json({text:bioTranscript});const schema=JSON.parse(opts.body).text.format.schema;assert.ok(schema.properties.entries);return Response.json({model:'gpt-6-luna',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions:[{field:'school',value:'UC Irvine',evidence:'UC Irvine'},{field:'major',value:'business',evidence:'study business'}],entries:bioEntries})}]}]});};}
test('free-form self-introduction extracts multiple fields AND grounded experience entries',async()=>{
  const out=await suggestFromVoice(wav(),'fixture',bioProvider());
  assert.equal(out.suggestions.length,2);assert.deepEqual(out.entries,bioEntries);
});
test('a single-question answer never returns experience entries even if the model offers them',async()=>{
  const oneField=async(url,opts)=>{if(url.endsWith('/transcriptions'))return Response.json({text:bioTranscript});return Response.json({model:'gpt-6-luna',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions:[{field:'school',value:'UC Irvine',evidence:'UC Irvine'}],entries:bioEntries})}]}]});};
  const out=await suggestFromVoice(wav(),'fixture',oneField,'school');
  assert.equal(out.suggestions.length,1);assert.deepEqual(out.entries,[]);
});
