import { MAX_AUDIO_BYTES, VOICE_CONSENT, VOICE_FIELDS, validateAudio, type VoiceField } from '../_shared/voice-contract.ts';
import { suggestFromVoice } from './model.ts';
export type VoiceConfig={enabled:boolean;key:string;origins:string[];allowedUsers:string[]};
export type VoiceDeps={authenticate:(authorization:string)=>Promise<string|null>;hasResume:(userId:string)=>Promise<boolean>;limit:(userId:string,guided:boolean)=>Promise<boolean>;suggest:typeof suggestFromVoice};
export function createVoiceHandler(config:VoiceConfig,deps:VoiceDeps){return async(req:Request)=>{
  const origin=req.headers.get('origin'); const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
    ...(origin&&config.origins.includes(origin)?{'Access-Control-Allow-Origin':origin}:{}),'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
  const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&!config.origins.includes(origin))return reply({error:'origin_not_allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
  if(!config.enabled||!config.key)return reply({error:'not_enabled'},503);
  try{
    const authorization=req.headers.get('authorization')??'';
    if(!/^Bearer \S+$/i.test(authorization)||authorization.length>10000)return reply({error:'sign_in_required'},401);
    const user=await deps.authenticate(authorization);if(!user)return reply({error:'sign_in_required'},401);
    // Restricted beta: when an allow-list is configured, only those verified user ids may process voice.
    if(config.allowedUsers?.length&&!config.allowedUsers.includes(user))return reply({error:'not_enabled'},403);
    if(!await deps.hasResume(user))return reply({error:'resume_required'},409);
    if(!req.headers.get('content-type')?.startsWith('multipart/form-data'))return reply({error:'invalid_audio'},400);
    const reader=req.body?.getReader();if(!reader)return reply({error:'invalid_audio'},400);
    const chunks:Uint8Array[]=[];let length=0;
    for(;;){const{done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_AUDIO_BYTES+20000){await reader.cancel();return reply({error:'audio_too_large'},413);}chunks.push(value);}
    const body=new Uint8Array(length);let at=0;for(const c of chunks){body.set(c,at);at+=c.length;}
    const form=await new Response(body,{headers:{'Content-Type':req.headers.get('content-type')!}}).formData();
    if(form.get('consent')!==VOICE_CONSENT)return reply({error:'consent_required'},400);
    const question=form.get('question');if(question!==null&&(typeof question!=='string'||!Object.hasOwn(VOICE_FIELDS,question)))return reply({error:'invalid_question'},400);
    const file=form.get('audio');if(!(file instanceof File))return reply({error:'invalid_audio'},400);
    const bytes=new Uint8Array(await file.arrayBuffer());const seconds=validateAudio(bytes);if(question&&seconds>30)return reply({error:'invalid_audio'},400);
    if(!await deps.limit(user,Boolean(question)))return reply({error:'daily_limit'},429);
    // No database/storage writes and no transcript, audio, provider response or raw error logging.
    return reply(await deps.suggest(bytes,config.key,undefined,(question??undefined) as VoiceField|undefined));
  }catch(e){const code=e instanceof Error&&['invalid_audio','no_speech','invalid_suggestions'].includes(e.message)?e.message:'processing_failed';return reply({error:code},422);}
};}
