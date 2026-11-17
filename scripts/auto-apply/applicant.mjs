import { listResumes, chooseResume, downloadAuthorizedResume } from '../application/resume-store.mjs';
import { requireThat, sha256 } from './security.mjs';

export async function loadApplicant(client, userId) {
  const one = async table => {
    const r = await client.from(table).select('*').eq('user_id',userId).maybeSingle();
    requireThat(!r.error, 'profile_schema_not_ready', 503); return r.data;
  };
  const many = async table => {
    const r = await client.from(table).select('*').eq('user_id',userId).order('id').limit(100);
    requireThat(!r.error, 'profile_schema_not_ready', 503); return r.data ?? [];
  };
  const [profile,questionnaire,preferences,entries,answerLibrary,employerAnswers,workAuthorizations,exportControl] = await Promise.all([
    one('profiles'),one('questionnaire_responses'),one('application_preferences'),many('profile_entries'),many('answer_library'),
    many('employer_answers'),many('work_authorizations'),one('export_control_eligibility'),
  ]);
  requireThat(profile && profile.user_id === userId, 'complete_profile_first');
  return { profile, questionnaire:questionnaire??{declined_questions:[]},preferences:preferences??{declined_fields:[]},
    entries,answerLibrary,employerAnswers,workAuthorizations,exportControl,disclosures:null };
}
export function profileVersion(data) { return sha256(JSON.stringify(data)); }
export async function preparation(client,userId) {
  const [data,resumes] = await Promise.all([loadApplicant(client,userId),listResumes(client)]);
  requireThat(resumes.every(r => r.storage_path.startsWith(userId+'/')), 'resume_ownership_mismatch',403);
  return { data, resumes, primaryResumeId: resumes.length ? chooseResume(resumes).id : null };
}
export async function authorizedResume(client,userId,state) {
  const permission = state.permission;
  requireThat(permission && permission.expiresAt > Date.now(), 'authorization_expired',403);
  if (!permission.resumeId) return null;
  const file = await downloadAuthorizedResume(client,{userId,session:{
    autofillPermissionAt:permission.at,resumeShareAuthorizedAt:permission.at,
    selectedResumeId:permission.resumeId,selectedResumePath:permission.resumePath,authorizedOrigin:new URL(state.target.url).origin,
  }});
  requireThat(!permission.resumeSha || permission.resumeSha === file.sha256, 'resume_version_changed',409);
  return file;
}
// AI gets relevant saved facts, not the whole account or legal/demographic answers.
export function writingFacts(data) {
  const trim = value => typeof value === 'string' ? value.slice(0,4000) : value;
  return { profile:data.profile,questionnaire:Object.fromEntries(Object.entries(data.questionnaire).map(([k,v])=>[k,trim(v)])),
    preferences:Object.fromEntries(Object.entries(data.preferences).map(([k,v])=>[k,trim(v)])),
    entries:data.entries.slice(0,16).map(e=>({...e,description:String(e.description??'').slice(0,1200)})) };
}
