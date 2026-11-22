import { createClient } from '@supabase/supabase-js';
import { createVoiceHandler } from './handler.ts';
import { suggestFromVoice } from './model.ts';
import { REQUIRED_OPENAI_MODEL, requireLunaModel } from '../_shared/openai-model.ts';
requireLunaModel(Deno.env.get('OPENAI_MODEL')??REQUIRED_OPENAI_MODEL);
const url=Deno.env.get('SUPABASE_URL')??'';
const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(createVoiceHandler({enabled:Deno.env.get('VOICE_ONBOARDING_ENABLED')==='true',key:Deno.env.get('OPENAI_API_KEY')??'',
  origins:(Deno.env.get('VOICE_ALLOWED_ORIGINS')??'http://localhost:3100').split(',').map(s=>s.trim()).filter(Boolean),
  allowedUsers:(Deno.env.get('VOICE_ALLOWED_USER_IDS')??'').split(',').map(s=>s.trim().toLowerCase()).filter(s=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s))}, {
  async authenticate(header){const{data,error}=await admin.auth.getUser(header.replace(/^Bearer\s+/i,''));return !error&&data.user?.email_confirmed_at&&!data.user.is_anonymous?data.user.id:null;},
  async hasResume(user){const{data,error}=await admin.from('resumes').select('id').eq('user_id',user).limit(1);return !error&&Boolean(data?.length);},
  async limit(user,guided){const{data,error}=await admin.rpc('reserve_auto_apply_limits',{p_keys:[`voice:${guided?'guided':'intro'}:user:${user}`,`voice:minute:${user}`,'voice:global:day','voice:global:minute'],p_limits:[guided?25:3,guided?6:1,1000,10],p_seconds:[86400,60,86400,60]});return !error&&data===true;},suggest:suggestFromVoice,
}));
