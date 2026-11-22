// TEST-ONLY paid check: real spoken free-form bio -> deployed function -> multiple fields + grounded experience entries.
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { readEnvFile, TEST_REF } from './test-db.mjs';
const pub = await readEnvFile('.env.frontend-test.local'); const cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL?.includes(TEST_REF)) { console.error('Refusing: not TEST.'); process.exit(1); }
function canonicalWav(text) { const a='/tmp/aplyvio-bio.aiff', w='/tmp/aplyvio-bio.raw.wav';
  execFileSync('say',['-o',a,text]); execFileSync('afconvert',['-f','WAVE','-d','LEI16@16000','-c','1',a,w]);
  const buf=readFileSync(w); let i=12,pcm=null; while(i+8<=buf.length){const id=buf.toString('latin1',i,i+4),size=buf.readUInt32LE(i+4); if(id==='data'){pcm=buf.subarray(i+8,i+8+size);break;} i+=8+size+(size&1);}
  rmSync(a,{force:true}); rmSync(w,{force:true}); if(pcm.length%2)pcm=pcm.subarray(0,pcm.length-1);
  const out=Buffer.alloc(44+pcm.length); out.write('RIFF',0); out.writeUInt32LE(out.length-8,4); out.write('WAVE',8); out.write('fmt ',12);
  out.writeUInt32LE(16,16); out.writeUInt16LE(1,20); out.writeUInt16LE(1,22); out.writeUInt32LE(16000,24); out.writeUInt32LE(32000,28); out.writeUInt16LE(2,32); out.writeUInt16LE(16,34); out.write('data',36); out.writeUInt32LE(pcm.length,40); pcm.copy(out,44); return out; }
const sb=createClient(pub.NEXT_PUBLIC_SUPABASE_URL,pub.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false}});
const { data:a, error }=await sb.auth.signInWithPassword({email:cred.TEST_SYNTHETIC_STUDENT_EMAIL,password:cred.TEST_SYNTHETIC_STUDENT_PASSWORD});
if(error){console.error('sign-in failed');process.exit(1);}
const bio="I'm studying business at UC Irvine, and I'm really interested in product management and consulting. I led a nonprofit team of ten people and organized several hackathons.";
const wav=canonicalWav(bio);
const form=new FormData(); form.set('audio',new Blob([wav],{type:'audio/wav'}),'onboarding.wav'); form.set('consent','voice-onboarding-v1'); // no question => free-form
const t0=Date.now();
const res=await fetch(`${pub.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/voice-onboarding`,{method:'POST',headers:{Authorization:`Bearer ${a.session.access_token}`,Origin:'http://localhost:3100'},body:form});
const body=await res.json(); const ms=Date.now()-t0;
console.log(`spoke (${((wav.length-44)/32000).toFixed(1)}s): "${bio}"`);
console.log(`HTTP ${res.status} in ${ms} ms`);
console.log('transcript:', JSON.stringify(body.transcript ?? body.error ?? body));
console.log('fields:', (body.suggestions??[]).map(s=>`${s.field}="${s.value}"`).join(', ') || '(none)');
console.log('entries:', (body.entries??[]).map(e=>`[${e.entry_type}] "${e.title}"`).join(' ; ') || '(none)');
