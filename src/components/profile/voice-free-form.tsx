'use client';
// Mode B — "Tell Aplyvio About Yourself": free-form voice. The student records one or more short segments; each is
// transcribed and interpreted by the existing backend into grounded profile/questionnaire fields and experience
// entries. Nothing is saved until the student selects it on the grouped review screen. Confirmed answers go to the
// same profile/questionnaire/profile_entries tables Auto-Apply already reads. Legal/eligibility are never inferred.
import { useState } from 'react';
import { Mic, Square, Sparkles, Plus, Check } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { saveProfile, type Profile } from '@/lib/profile';
import { saveQuestionnaire, type QuestionnaireFields } from '@/lib/questionnaire';
import { saveEntry } from '@/lib/entries';
import { requestVoiceSuggestions } from '@/lib/voice-onboarding';
import { useRecorder } from '@/components/onboarding/use-recorder';
import { VOICE_FIELDS, voicePatches, entryInput, ENTRY_GROUP, type VoiceSuggestion, type VoiceEntry, type VoiceField } from '../../../supabase/functions/_shared/voice-contract';

const GROUPS = ['Basics', 'Education', 'Skills', 'Career interests', 'Internship preferences', 'Experience and leadership', 'Projects and accomplishments'] as const;
const FIELD_GROUP: Record<VoiceField, typeof GROUPS[number]> = {
  full_name: 'Basics', preferred_name: 'Basics', phone: 'Basics', city: 'Basics',
  school: 'Education', major: 'Education', minor: 'Education', degree_level: 'Education', academic_year: 'Education', graduation_year: 'Education',
  technical_skills: 'Skills', programming_languages: 'Skills', software_tools: 'Skills', certifications: 'Skills', languages_spoken: 'Skills',
  career_interests: 'Career interests', fields_of_interest: 'Career interests', target_roles: 'Career interests', professional_summary: 'Career interests', research_experience_summary: 'Career interests',
  opportunity_types: 'Internship preferences', work_modes: 'Internship preferences', preferred_locations: 'Internship preferences', earliest_start_date: 'Internship preferences', hours_per_week: 'Internship preferences',
};
// Enum / array / number / date fields keep their validated value (not free-text editable).
const FIXED = new Set<VoiceField>(['degree_level', 'academic_year', 'graduation_year', 'opportunity_types', 'work_modes', 'fields_of_interest', 'earliest_start_date', 'hours_per_week']);

export function VoiceFreeForm() {
  const session = useSession();
  const recorder = useRecorder(30);
  const [consent, setConsent] = useState(false);
  const [work, setWork] = useState<'idle' | 'processing' | 'saving'>('idle');
  const [rows, setRows] = useState<VoiceSuggestion[]>([]), [entries, setEntries] = useState<VoiceEntry[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [pickedFields, setPickedFields] = useState<Set<VoiceField>>(new Set()), [pickedEntries, setPickedEntries] = useState<Set<number>>(new Set());
  const [segments, setSegments] = useState(0), [error, setError] = useState(''), [message, setMessage] = useState('');
  const busy = work !== 'idle' || recorder.status !== 'idle';

  async function onSegment(wav: Blob) {
    setWork('processing'); setError(''); setMessage('');
    try {
      const res = await requestVoiceSuggestions(wav);
      setSegments(n => n + 1);
      setRows(prev => { const map = new Map(prev.map(r => [r.field, r])); for (const s of res.suggestions) map.set(s.field, s); return [...map.values()]; });
      setEntries(prev => { const seen = new Set(prev.map(e => `${e.entry_type}|${e.title.toLowerCase()}`)); return [...prev, ...res.entries.filter(e => !seen.has(`${e.entry_type}|${e.title.toLowerCase()}`))]; });
      if (!res.suggestions.length && !res.entries.length) setMessage('No new details were found in that recording. Try describing your school, skills, experience or interests.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Voice processing failed. Nothing was saved.'); }
    finally { setWork('idle'); }
  }
  const current = (field: VoiceField) => { const v = VOICE_FIELDS[field][0] === 'profile' ? session.profile?.[field as keyof Profile] : session.questionnaire?.[field as keyof QuestionnaireFields];
    return Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v); };
  const valueOf = (r: VoiceSuggestion) => edits[`f:${r.field}`] ?? r.value;

  async function save() {
    if (busy) return; setWork('saving'); setError(''); setMessage('');
    let savedProfile = false;
    try {
      const chosen = rows.filter(r => pickedFields.has(r.field)).map(r => ({ ...r, value: valueOf(r) }));
      const declined = new Set(session.questionnaire?.declined_questions ?? []);
      const patches = voicePatches(chosen.filter(r => !(VOICE_FIELDS[r.field][0] === 'questionnaire' && declined.has(r.field))));
      if (Object.keys(patches.profile).length) { const res = await saveProfile(session.userId, patches.profile as Partial<Profile>); if (res.error || !res.profile) throw Error('Profile answers could not be saved.'); session.setProfile(res.profile); savedProfile = true; }
      if (Object.keys(patches.questionnaire).length) { const res = await saveQuestionnaire(session.userId, patches.questionnaire as Partial<QuestionnaireFields>, session.questionnaire); if (res.error || !res.questionnaire) throw Error('Questionnaire answers could not be saved.'); session.setQuestionnaire(res.questionnaire); }
      const chosenEntries = [...pickedEntries].map(i => entries[i]).filter(Boolean);
      for (const e of chosenEntries) {
        const input = entryInput(e);
        input.title = edits[`t:${e.entry_type}|${e.title}`] ?? input.title;
        input.description = edits[`d:${e.entry_type}|${e.title}`] ?? input.description;
        const { error } = await saveEntry(session.userId, input); if (error) throw Error('An experience could not be saved.');
      }
      if (typeof session.reload === 'function') await session.reload();
      // Drop saved items from the review list.
      setRows(prev => prev.filter(r => !pickedFields.has(r.field)));
      setEntries(prev => prev.filter((_, i) => !pickedEntries.has(i)));
      setPickedFields(new Set()); setPickedEntries(new Set());
      const n = chosen.length + chosenEntries.length;
      setMessage(`${n} ${n === 1 ? 'detail' : 'details'} saved to your profile. Aplyvio can use them for future applications. Review the rest or record more.`);
    } catch (e) { setError(`${savedProfile ? 'Profile answers were saved. ' : ''}${e instanceof Error ? e.message : 'Saving failed.'} Your other answers are unchanged.`); }
    finally { setWork('idle'); }
  }

  const grouped = GROUPS.map(g => ({ g,
    fields: rows.filter(r => FIELD_GROUP[r.field] === g),
    entries: entries.map((e, i) => ({ e, i })).filter(({ e }) => ENTRY_GROUP[e.entry_type] === g),
  })).filter(x => x.fields.length || x.entries.length);
  const totalPicked = pickedFields.size + pickedEntries.size;

  return <section className="rounded-3xl border border-brand-200 bg-white p-5 shadow-xs sm:p-7" aria-labelledby="freeform-title">
    <div className="flex items-start gap-3"><span className="rounded-2xl bg-brand-50 p-3 text-brand-700"><Mic className="size-5" aria-hidden="true" /></span>
      <div><h2 id="freeform-title" className="text-lg font-semibold tracking-tight text-navy-900">Tell Aplyvio about yourself</h2>
        <p className="mt-1 text-sm leading-6 text-slate-500">Tell us about your education, work experience, projects, skills, interests, accomplishments, and the internships you’re looking for. Speak naturally — we’ll organize it for you to review.</p></div></div>

    <Notice tone="info" className="mt-4">Each recording is sent to OpenAI for transcription and to suggest answers. Aplyvio does not store your recording or transcript. Nothing is saved to your profile until you select it below. Please avoid sensitive information; legal, eligibility, consent and demographic questions are answered only with direct choices, never by voice.</Notice>
    {!recorder.supported && <Notice tone="info" className="mt-3">Voice recording isn’t supported in this browser. Use the manual questionnaire, or a current browser with microphone access over HTTPS.</Notice>}
    <label className="mt-4 flex items-start gap-2 text-sm text-slate-600"><input type="checkbox" className="mt-1 accent-brand-600" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />I agree to send my recordings to OpenAI to suggest onboarding answers.</label>

    <div className="mt-4 flex flex-wrap items-center gap-3">
      {recorder.status === 'recording'
        ? <Button type="button" onClick={recorder.stop}><Square className="size-4" aria-hidden="true" />Stop recording ({Math.floor(recorder.elapsed / 60)}:{String(recorder.elapsed % 60).padStart(2, '0')} / 0:30)</Button>
        : <Button type="button" variant={segments ? 'secondary' : 'primary'} disabled={!recorder.supported || !consent || busy} onClick={() => void recorder.start(onSegment)}>
            {segments ? <><Plus className="size-4" aria-hidden="true" />Add another recording</> : <><Mic className="size-4" aria-hidden="true" />Start recording</>}</Button>}
      <span role="status" aria-live="polite" className="text-sm text-slate-500">
        {recorder.status === 'requesting' ? 'Waiting for microphone permission…' : recorder.status === 'converting' ? 'Preparing recording…'
          : work === 'processing' ? 'Transcribing and organizing…' : work === 'saving' ? 'Saving selected details…'
          : segments ? `${segments} recording${segments === 1 ? '' : 's'} added` : ''}</span>
    </div>
    {(recorder.error || error) && <Notice tone="error" className="mt-3">{recorder.error || error}</Notice>}
    {message && <Notice tone="success" className="mt-3">{message}</Notice>}

    {grouped.length > 0 && <div className="mt-6 space-y-5">
      <div><h3 className="text-base font-semibold text-navy-900">Here’s what Aplyvio learned about you</h3>
        <p className="text-sm text-slate-500">All suggestions start unchecked. Select the ones to save; edit any text first. Choosing a detail that replaces a saved value is shown below it.</p></div>
      {grouped.map(({ g, fields, entries: ents }) => <div key={g} className="rounded-2xl border border-slate-200 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{g}</p>
        <div className="mt-3 space-y-3">
          {fields.map(r => { const existing = current(r.field); const editable = !FIXED.has(r.field); return <label key={r.field} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="checkbox" className="mt-1 accent-brand-600" disabled={busy} checked={pickedFields.has(r.field)} onChange={e => setPickedFields(s => { const n = new Set(s); if (e.target.checked) n.add(r.field); else n.delete(r.field); return n; })} />
            <span className="min-w-0 flex-1 space-y-1 text-sm"><span className="block font-semibold text-navy-900">{VOICE_FIELDS[r.field][1]}</span>
              {editable ? <input className="w-full rounded-lg border border-slate-300 p-2 text-sm" disabled={busy} value={valueOf(r)} maxLength={2000} onChange={e => setEdits(x => ({ ...x, [`f:${r.field}`]: e.target.value }))} />
                : <span className="block break-words text-slate-700">{r.value}</span>}
              {existing && existing !== valueOf(r) && <span className="block break-words text-xs text-amber-800">Currently saved: {existing}. Selecting this replaces it.</span>}
              <span className="block break-words text-xs text-slate-500">You said: “{r.evidence}”</span></span></label>; })}
          {ents.map(({ e, i }) => <label key={`${e.entry_type}-${i}`} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="checkbox" className="mt-1 accent-brand-600" disabled={busy} checked={pickedEntries.has(i)} onChange={ev => setPickedEntries(s => { const n = new Set(s); if (ev.target.checked) n.add(i); else n.delete(i); return n; })} />
            <span className="min-w-0 flex-1 space-y-1 text-sm"><span className="block font-semibold text-navy-900 capitalize">{e.entry_type.replace('_', ' ')}</span>
              <input className="w-full rounded-lg border border-slate-300 p-2 text-sm" disabled={busy} defaultValue={e.title} maxLength={200} onChange={ev => setEdits(x => ({ ...x, [`t:${e.entry_type}|${e.title}`]: ev.target.value }))} />
              {e.description && <textarea className="w-full rounded-lg border border-slate-300 p-2 text-sm" disabled={busy} defaultValue={e.description} maxLength={2000} onChange={ev => setEdits(x => ({ ...x, [`d:${e.entry_type}|${e.title}`]: ev.target.value }))} />}
              <span className="block text-xs text-amber-800">New experience — added to your profile, not replacing anything.</span>
              <span className="block break-words text-xs text-slate-500">You said: “{e.evidence}”</span></span></label>)}
        </div></div>)}
      <Button type="button" loading={work === 'saving'} disabled={busy || totalPicked === 0} onClick={() => void save()}><Check className="size-4" aria-hidden="true" />Save selected information ({totalPicked})</Button>
    </div>}
  </section>;
}
