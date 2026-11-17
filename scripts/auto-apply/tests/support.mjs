// Test doubles only. No environment files, network, cloud browsers or real users.
import { randomUUID } from 'node:crypto';
import { SYNTHETIC_APPLYRA_STUDENT } from '../../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { betaService } from '../service.mjs';
import { requireThat } from '../security.mjs';
export const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
// C: signed in but e-mail not verified. D: verified but never approved for the beta.
export const C='55555555-5555-4555-8555-555555555555',D='66666666-6666-4666-8666-666666666666';
export const JOB='33333333-3333-4333-8333-333333333333',RESUME='44444444-4444-4444-8444-444444444444';
export const fields=[
  {af:['1'],kind:'text',label:'Email',name:'email',required:true,inputType:'email'},
  {af:['2'],kind:'file',label:'Resume/CV',name:'resume',required:true,inputType:'file'},
  {af:['3'],kind:'select',label:'Consent to receive SMS messages',name:'sms',required:true,options:['Choose','Yes','No']},
  {af:['4'],kind:'select',label:'Are you legally authorized to work in the United States?',name:'work',required:true,options:['Choose','Yes','No']},
  {af:['5'],kind:'textarea',label:'Tell us about a project',name:'essay',required:true,inputType:'textarea'},
  {af:['6'],kind:'file',label:'Cover letter',name:'cover',required:false,inputType:'file'},
  {af:['7'],kind:'select',label:'Gender',name:'gender',required:false,options:['Choose','Male','Female','Decline']},
];
export async function setup({allowLive=true}={}) {
  let now=Date.now();const calls={inspect:0,fill:0,stop:0,ai:0,manual:0,downloads:0};
  const buffers=new Map(), rows=new Map(), limits=new Map(),leases=new Map(),records=[],logs=[];
  // Allowlist as the database function would decide it (migration 0010). A and B are approved testers.
  const verified=new Set([A,B,D]);
  const allowlist=new Map([[A,{expires:Date.now()+30*86400000,revoked:false}],[B,{expires:Date.now()+30*86400000,revoked:false}]]);
  const fixture=structuredClone(SYNTHETIC_APPLYRA_STUDENT);
  const byteFile=Buffer.from('%PDF-1.4\nEntirely synthetic resume\n%%EOF');buffers.set(`${A}/resume.pdf`,byteFile);
  const profile={...fixture.profile,user_id:A};
  const tables={profiles:[profile],questionnaire_responses:[{...fixture.questionnaire,user_id:A}],
    application_preferences:[{...fixture.preferences,user_id:A}],profile_entries:fixture.entries.map(e=>({...e,user_id:A})),
    answer_library:[],employer_answers:[],work_authorizations:[],export_control_eligibility:[],
    resumes:[{id:RESUME,user_id:A,storage_path:`${A}/resume.pdf`,file_name:'Synthetic.pdf',file_size:byteFile.length,mime_type:'application/pdf',is_default:true}],
    internships:[{id:JOB,provider:'lever',board_id:'fictional',external_id:'synthetic-posting',company:'Fictional Company',title:'Summer 2027 Intern',
      location:'Boston, MA',description:'A fictional role for tests.',application_url:'https://jobs.lever.co/fictional/synthetic-posting',is_active:true,is_approved:true}]};
  const client=user=>({
    from(table){const filters=[];let single=false;const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},order(){return q;},limit(){return q;},
      maybeSingle(){single=true;return q;},then(resolve,reject){let result=(tables[table]??[]).filter(r=>(!r.user_id||r.user_id===user.id)&&filters.every(([k,v])=>r[k]===v));
        return Promise.resolve({data:structuredClone(single?result[0]??null:result),error:null}).then(resolve,reject);}};return q;},
    storage:{from(){return{async download(path){calls.downloads++;return path.startsWith(user.id+'/')&&buffers.has(path)?{data:new Blob([buffers.get(path)]),error:null}:{data:null,error:{message:'denied'}};}};}},
  });
  const store={
    async limit(k,n,s){let b=limits.get(k);if(!b||b.reset<=now){b={hits:0,reset:now+s*1000};limits.set(k,b);}return ++b.hits<=n;},
    async reserve(entries){const live=entries.map(([k,,s])=>{let b=limits.get(k);if(!b||b.reset<=now){b={hits:0,reset:now+s*1000};}return b;});
      if(entries.some(([,n],i)=>live[i].hits+1>n))return false;entries.forEach(([k],i)=>{live[i].hits++;limits.set(k,live[i]);});return true;},
    async access(uid){const a=allowlist.get(uid);return !verified.has(uid)?'email_unverified':!a||a.revoked?'not_approved':a.expires<=now?'expired':'allowed';},
    async record(row){if(store.failRecords)throw new Error('synthetic record store failure');records.push(structuredClone(row));},
    async activeSession(uid){return leases.get(uid)?.id??null;},
    async leasedSessions(){return[...leases.values()].map(l=>l.id);},
    async staleSessions(statuses,before){return[...rows.values()].filter(r=>statuses.includes(r.state.status)&&(r.updated_at??new Date(0).toISOString())<before).map(r=>structuredClone(r));},
    async create(user_id,state){const row={id:randomUUID(),user_id,state,revision:0,expires_at:new Date(now+86400000).toISOString(),updated_at:new Date(now).toISOString()};rows.set(row.id,structuredClone(row));return row;},
    async get(id,uid){const row=rows.get(id);requireThat(row?.user_id===uid,'application_not_found',404);return structuredClone(row);},
    async save(row,state){requireThat(rows.get(row.id)?.revision===row.revision,'application_changed_reload',409);const next={...row,state:structuredClone(state),revision:row.revision+1,updated_at:new Date(now).toISOString()};rows.set(row.id,next);return structuredClone(next);},
    async claim(uid,id,worker,seconds){if(leases.has(uid))return false;leases.set(uid,{id,worker,seconds});return true;},
    async cloud(uid,id,worker,cloudId){Object.assign(leases.get(uid),{cloudId});},
    async release(uid,id,worker){if(leases.get(uid)?.worker===worker)leases.delete(uid);},async expiredLeases(){return[];},async purge(){},failRecords:false,
  };
  const driver={
    async inspect(target){calls.inspect++;return{fields:structuredClone(fields),landedUrl:target.url};},
    async fill(state,options){calls.fill++;await options.onStage('filling');requireThat(!await options.isCancelled(),'application_cancelled');
      return{rows:[{question:'Email',required:true,status:'filled',requiredUnanswered:false}],liveAvailable:true};},
    async stop(){calls.stop++;return{totalUsd:0};},async shutdown(){},async reviewUrl(){return'https://live.browser-use.com/synthetic';},
    async manualReview(){calls.manual++;},
  };
  const luna={model:'gpt-6-luna',async structured(args){calls.ai++;const input=JSON.parse(args.input);const fact=input.FACTS[1];
    return{model:'gpt-6-luna',usage:{input_tokens:100,output_tokens:40},costUsd:0.00003,
      data:{status:'draft',draft:'I write Python scripts that log sensor data.',claims:[{text:'I write Python scripts that log sensor data.',fact_ids:[fact.id]}],
        supporting_fact_ids:[fact.id],missing_information:[],job_requirements_not_supported:[]}};}};
  const confirmed='2026-01-01T00:00:00Z';
  const identities={a:{id:A,email_confirmed_at:confirmed},b:{id:B,email_confirmed_at:confirmed},c:{id:C,email_confirmed_at:null},
    d:{id:D,email_confirmed_at:confirmed},anon:{id:A,email_confirmed_at:confirmed,is_anonymous:true}};
  const service=betaService({store,driver,luna,apiKey:'not-a-key',enabled:true,allowLive,
    authenticate:async jwt=>identities[jwt]??null,userClient:client,clock:()=>now,log:(event,fields)=>logs.push({event,...fields})});
  const user=await service.protect('a');
  return{service,store,driver,luna,user,calls,tables,rows,limits,leases,buffers,client,records,logs,allowlist,verified,advance:ms=>{now+=ms;}};
}
