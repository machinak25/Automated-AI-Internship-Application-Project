import { supabase } from './supabase';
import { validateSuggestions, validateEntries, VOICE_CONSENT, type VoiceSuggestion, type VoiceEntry, type VoiceField } from '../../supabase/functions/_shared/voice-contract';
export const VOICE_ENABLED = process.env.NEXT_PUBLIC_VOICE_ONBOARDING_ENABLED === 'true';
// Optional public allow-list (user ids are not secret). Empty = available to every account where the flag is on.
const VOICE_ALLOWED_IDS = (process.env.NEXT_PUBLIC_VOICE_ALLOWED_USER_IDS ?? '').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
export function voiceAvailableFor(userId: string | null | undefined): boolean {
  return VOICE_ENABLED && Boolean(userId) && (VOICE_ALLOWED_IDS.length === 0 || VOICE_ALLOWED_IDS.includes(String(userId).toLowerCase()));
}
export async function requestVoiceSuggestions(audio: Blob, question?: VoiceField): Promise<{transcript:string;suggestions:VoiceSuggestion[];entries:VoiceEntry[]}> {
  const {data}=await supabase.auth.getSession();if(!data.session)throw Error('Please sign in again.');
  const form=new FormData();form.set('audio',audio,'onboarding.wav');form.set('consent',VOICE_CONSENT);if(question)form.set('question',question);
  let res:Response;
  try{res=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/voice-onboarding`,{method:'POST',headers:{Authorization:`Bearer ${data.session.access_token}`},body:form,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(140000)});}catch{throw Error('The voice service could not be reached. Your recording was not saved. You can try again or use the questionnaire.');}
  const body=await res.json().catch(()=>({}));
  if(!res.ok){const messages:Record<string,string>={resume_required:'Upload your resume before answering by voice.',not_enabled:'Voice onboarding is not enabled yet. You can continue with the questionnaire.',daily_limit:'Voice usage is temporarily limited. Guided questions allow up to 25 attempts per day and six per minute. Please continue manually or try later.',sign_in_required:'Please sign in again.',no_speech:'No clear speech was found. Try a shorter recording in a quiet place.',invalid_audio:'This recording could not be read. Try again or use the questionnaire.'};throw Error(messages[body.error]??'Voice processing failed. Nothing was saved. Please use the questionnaire or try again.');}
  if(typeof body.transcript!=='string'||body.transcript.length>16000)throw Error('The voice service returned an invalid response. Nothing was saved.');
  const entries=question?[]:(Array.isArray(body.entries)?validateEntries(body.entries,body.transcript):[]);
  return {transcript:body.transcript,suggestions:validateSuggestions(body,body.transcript),entries};
}
// Mono, 16 kHz, 16-bit PCM. The server independently verifies the header and three-minute sample limit.
export function pcmWav(samples:Float32Array):Uint8Array {
  if(!samples.length||samples.length>180*16000)throw Error('Please keep recordings under three minutes.');
  const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer);const str=(o:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,b.length-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++){const s=Math.max(-1,Math.min(1,Number.isFinite(samples[i])?samples[i]:0));v.setInt16(44+i*2,s<0?s*32768:s*32767,true);}return b;
}
export async function recordingToWav(blob:Blob):Promise<Blob>{
  const ctx=new AudioContext();try{const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());if(decoded.duration>180)throw Error('Please keep recordings under three minutes.');
    const offline=new OfflineAudioContext(1,Math.ceil(decoded.duration*16000),16000);const source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start();const rendered=await offline.startRendering();
    return new Blob([new Uint8Array(pcmWav(rendered.getChannelData(0)))],{type:'audio/wav'});
  }finally{await ctx.close();}
}
