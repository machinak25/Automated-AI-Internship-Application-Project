// Shared, bounded suggestions only. No consent, demographic or eligibility fields are permitted.
export const VOICE_FIELDS = {
  full_name: ['profile', 'Full name'], preferred_name: ['profile', 'Preferred name'],
  phone: ['profile', 'Phone'], city: ['profile', 'City'], school: ['profile', 'School'], major: ['profile', 'Major'], minor: ['profile', 'Minor'],
  degree_level: ['profile', 'Degree level'], academic_year: ['profile', 'Academic year'], graduation_year: ['profile', 'Graduation year'],
  target_roles: ['profile', 'Target roles'], preferred_locations: ['profile', 'Preferred locations'],
  fields_of_interest: ['profile', 'Fields of interest'], opportunity_types: ['profile', 'Opportunity types'], work_modes: ['profile', 'Work arrangement'],
  earliest_start_date: ['questionnaire', 'Start date'], hours_per_week: ['questionnaire', 'Hours per week'], technical_skills: ['questionnaire', 'Technical skills'], programming_languages: ['questionnaire', 'Programming languages'],
  software_tools: ['questionnaire', 'Software tools'], certifications: ['questionnaire', 'Certifications'],
  languages_spoken: ['questionnaire', 'Languages spoken'], professional_summary: ['questionnaire', 'About you'],
  career_interests: ['questionnaire', 'Career interests'], research_experience_summary: ['questionnaire', 'Research experience'],
} as const;
export type VoiceField = keyof typeof VOICE_FIELDS;
export type VoiceSuggestion = { field: VoiceField; value: string; evidence: string };
export const VOICE_CONSENT = 'voice-onboarding-v1';
export const MAX_AUDIO_BYTES = 44 + 180 * 16000 * 2;
export const CHOICES: Partial<Record<VoiceField, readonly string[]>> = {
  fields_of_interest: ['software','ai_ml','data','engineering','business','finance','consulting','marketing','economics','entrepreneurship','healthcare','biology','law_policy','other'],
  degree_level: ['associate','bachelors','masters','phd','other'], academic_year: ['freshman','sophomore','junior','senior','graduate','other'],
  opportunity_types: ['internship','job','part_time','research','fellowship','other'], work_modes: ['on_site','hybrid','remote'],
};
export function validateSuggestions(raw: unknown, transcript: string): VoiceSuggestion[] {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as {suggestions?:unknown}).suggestions)) throw Error('invalid_suggestions');
  const rows = (raw as {suggestions:unknown[]}).suggestions;
  if (rows.length > Object.keys(VOICE_FIELDS).length) throw Error('invalid_suggestions');
  const seen = new Set<string>();
  return rows.map(row => {
    if (!row || typeof row !== 'object') throw Error('invalid_suggestions');
    const r = row as Record<string,unknown>;
    if (typeof r.field !== 'string' || !Object.hasOwn(VOICE_FIELDS,r.field) || seen.has(r.field) ||
      typeof r.value !== 'string' || !r.value.trim() || r.value.length > 2000 || typeof r.evidence !== 'string' ||
      !r.evidence.trim() || r.evidence.length > 2000 || !transcript.includes(r.evidence)) throw Error('invalid_suggestions');
    const field = r.field as VoiceField, value = r.value.trim(); seen.add(field);
    if (CHOICES[field] && !value.split(',').every(v=>CHOICES[field]!.includes(v.trim()))) throw Error('invalid_suggestions');
    if (!CHOICES[field] && !['earliest_start_date','hours_per_week'].includes(field) && !transcript.toLowerCase().includes(value.toLowerCase())) throw Error('invalid_suggestions');
    if (field === 'graduation_year' && (!/^\d{4}$/.test(value) || +value < 2000 || +value > 2100)) throw Error('invalid_suggestions');
    if (field === 'hours_per_week' && (!/^\d+$/.test(value) || +value < 1 || +value > 80)) throw Error('invalid_suggestions');
    if (field === 'earliest_start_date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)) throw Error('invalid_suggestions');
    return {field,value,evidence:r.evidence};
  });
}
// Discrete experience items a free-form answer may mention. Saved to the existing profile_entries table.
// Only student-stated facts: title/description/organization must be exact contiguous quotes; dates are never inferred.
export const ENTRY_TYPES = ['work','internship','project','leadership','extracurricular','volunteer','accomplishment'] as const;
export type VoiceEntryType = typeof ENTRY_TYPES[number];
export type VoiceEntry = { entry_type: VoiceEntryType; title: string; organization: string | null; description: string | null; evidence: string };
export const ENTRY_GROUP: Record<VoiceEntryType, string> = {
  work: 'Experience and leadership', internship: 'Experience and leadership', leadership: 'Experience and leadership',
  volunteer: 'Experience and leadership', extracurricular: 'Experience and leadership',
  project: 'Projects and accomplishments', accomplishment: 'Projects and accomplishments',
};
export function validateEntries(raw: unknown, transcript: string): VoiceEntry[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw Error('invalid_suggestions');
  if (raw.length > 12) throw Error('invalid_suggestions');
  const t = transcript.toLowerCase();
  const seen = new Set<string>();
  return raw.map(row => {
    if (!row || typeof row !== 'object') throw Error('invalid_suggestions');
    const r = row as Record<string, unknown>;
    const has = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 2000 && t.includes(v.toLowerCase());
    if (typeof r.entry_type !== 'string' || !(ENTRY_TYPES as readonly string[]).includes(r.entry_type)) throw Error('invalid_suggestions');
    if (!has(r.title) || !has(r.evidence)) throw Error('invalid_suggestions');
    if (r.description != null && !has(r.description)) throw Error('invalid_suggestions');
    if (r.organization != null && !has(r.organization)) throw Error('invalid_suggestions');
    const key = `${r.entry_type}|${String(r.title).trim().toLowerCase()}`;
    if (seen.has(key)) throw Error('invalid_suggestions'); seen.add(key);
    return { entry_type: r.entry_type as VoiceEntryType, title: String(r.title).trim(),
      organization: r.organization != null ? String(r.organization).trim() : null,
      description: r.description != null ? String(r.description).trim() : null, evidence: String(r.evidence) };
  });
}
/** A profile_entries row from a confirmed voice entry: only stated fields; dates are never inferred. */
export function entryInput(e: VoiceEntry) {
  return { entry_type: e.entry_type, title: e.title.slice(0, 200), organization: e.organization ? e.organization.slice(0, 200) : null,
    location: null, start_month: null, start_year: null, end_month: null, end_year: null, is_current: false,
    description: e.description ? e.description.slice(0, 2000) : null };
}
export function voicePatches(rows: VoiceSuggestion[]) {
  const profile: Record<string,unknown> = {}, questionnaire: Record<string,unknown> = {};
  for (const r of rows) {
    if (!Object.hasOwn(VOICE_FIELDS,r.field)) throw Error('invalid_suggestions');
    const value = ['graduation_year','hours_per_week'].includes(r.field) ? Number(r.value) : ['opportunity_types','work_modes','fields_of_interest'].includes(r.field) ? [...new Set(r.value.split(',').map(s=>s.trim()))] : r.value;
    (VOICE_FIELDS[r.field][0] === 'profile' ? profile : questionnaire)[r.field] = value;
  }
  return {profile,questionnaire};
}
// Fixed mono PCM WAV avoids trusting client duration metadata or permitting arbitrarily long compressed audio.
export function validateAudio(bytes: Uint8Array): number {
  if (bytes.length <= 44 || bytes.length > MAX_AUDIO_BYTES) throw Error('invalid_audio');
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), str=(n:number,l:number)=>new TextDecoder().decode(bytes.slice(n,n+l));
  if (str(0,4)!=='RIFF'||str(8,4)!=='WAVE'||str(12,4)!=='fmt '||str(36,4)!=='data'||v.getUint32(4,true)!==bytes.length-8||
    v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||v.getUint32(24,true)!==16000||
    v.getUint32(28,true)!==32000||v.getUint16(32,true)!==2||v.getUint16(34,true)!==16||v.getUint32(40,true)!==bytes.length-44||(bytes.length-44)%2) throw Error('invalid_audio');
  return (bytes.length-44)/32000;
}
