'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { supabase } from '@/lib/supabase';
import type { Standing } from '@/lib/one-click-apply';

const VERSION = 'one-click-apply-v1';
const DEFAULTS: Standing = {
  batch_apply_enabled: false,
  automatic_apply_enabled: false,
  automatic_daily_limit: 3,
  version: VERSION, auto_submit: false, certify_accuracy: false, acknowledge_privacy: false, use_saved_legal_answers: false, demographic_mode: 'leave_blank' };

/**
 * Standing permissions for one-click apply, granted during profile setup (never during an application).
 * Saved to the student's own row (row-level security); every Apply click records a snapshot of them.
 */
export function ApplyAuthorizationPanel({ userId, onSaved, compact = false, aiAvailable = false }: { userId: string; onSaved?: (s: Standing) => void; compact?: boolean; aiAvailable?: boolean }) {
  const [form, setForm] = useState<Standing>(DEFAULTS);
  const [saved, setSaved] = useState<Standing | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    supabase.from('apply_authorizations').select('*').eq('user_id', userId).maybeSingle().then(({ data }) => {
      if (!active) return; if (data) { setForm(data as Standing); setSaved(data as Standing); } setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);
  const set = (patch: Partial<Standing>) => { setForm(f => ({ ...f, ...patch })); setMessage(null); };
  async function save() {
    setBusy(true); setMessage(null);
    const { ai_written_answers, ...rest } = form;
    rest.batch_apply_enabled = Boolean(form.auto_submit && form.batch_apply_enabled);
    rest.automatic_apply_enabled = Boolean(form.auto_submit && form.automatic_apply_enabled);
    rest.automatic_daily_limit = Math.max(1, Math.min(10, Math.trunc(form.automatic_daily_limit || 3)));
    const row = { ...rest, ...(aiAvailable ? { ai_written_answers: Boolean(ai_written_answers) } : {}), user_id: userId, version: VERSION, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from('apply_authorizations').upsert(row).select('*').single();
    setBusy(false);
    if (error || !data) { setMessage({ tone: 'error', text: 'Your authorization could not be saved. Please try again.' }); return; }
    setSaved(data as Standing); setForm(data as Standing);
    setMessage({ tone: 'success', text: data.auto_submit ? 'Saved. One click on “Apply with Aplyvio” now submits that application for you.' : 'Saved. One-click submission is off.' });
    onSaved?.(data as Standing);
  }
  const box = (key: keyof Standing, title: string, detail: string, disabled = false) => (
    <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 text-[13px] leading-5">
      <input type="checkbox" className="mt-1 accent-brand-600" checked={Boolean(form[key])} disabled={disabled || busy} onChange={e => set({ [key]: e.target.checked } as Partial<Standing>)} />
      <span><span className="font-semibold text-navy-900">{title}</span><span className="mt-0.5 block text-slate-500">{detail}</span></span>
    </label>);
  if (loading) return <p role="status" className="text-sm text-slate-500">Loading your authorization…</p>;
  return (
    <section id="authorization" aria-labelledby="authorization-title" className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden="true" />
        <div>
          <h2 id="authorization-title" className="text-[15px] font-semibold text-navy-900">One-click apply authorization</h2>
          {!compact && <p className="mt-1 text-[13px] leading-5 text-slate-500">Decide these once. Afterwards, clicking “Apply with Aplyvio” on an internship completes and submits that one application without asking again, unless a CAPTCHA appears.</p>}
        </div>
      </div>
      <div className="mt-4 space-y-2.5">
        {box('auto_submit', 'Complete and submit applications when I click Apply with Aplyvio',
          'Aplyvio fills the employer’s form with my saved profile, the résumé I choose, my questionnaire answers and the declarations below, then submits it. Each click covers only that one application.')}
        {box('batch_apply_enabled', 'Allow batch applications',
          'Apply to multiple internships that I explicitly select and approve.', !form.auto_submit)}
        {box('automatic_apply_enabled', 'Allow automatic applications',
          'Authorize future automatic applications to eligible internships within my daily limit. Automatic scheduling is not active yet.', !form.auto_submit)}
        {form.automatic_apply_enabled && form.auto_submit && (
          <label className="block rounded-lg border border-slate-200 bg-white p-3 text-[13px]">
            <span className="font-semibold text-navy-900">Daily automatic application limit</span>
            <select
              className="mt-2 block w-full rounded-md border border-slate-200 p-2"
              value={form.automatic_daily_limit ?? 3}
              disabled={busy}
              onChange={e => set({ automatic_daily_limit: Number(e.target.value) })}
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                <option key={n} value={n}>{n} per day</option>
              ))}
            </select>
          </label>
        )}
        {box('certify_accuracy', 'Confirm accuracy statements for me',
          'Tick required statements such as “I certify the information I provided is true, accurate and complete”.', !form.auto_submit)}
        {box('acknowledge_privacy', 'Acknowledge employer privacy notices for the application',
          'Tick required acknowledgements of the employer’s applicant privacy notice or processing of my data for that application.', !form.auto_submit)}
        {box('use_saved_legal_answers', 'Use my saved work-authorization and sponsorship answers',
          'Answer work-authorization, visa-sponsorship and export-control questions from my saved answers for the job’s country.', !form.auto_submit)}
        {aiAvailable && box('ai_written_answers', 'Write short answers to open-ended questions for me',
          'For questions like “Why are you interested in this company?”, Aplyvio sends the question, the job description and relevant facts from my résumé and profile to OpenAI, writes a short answer based only on those facts, and submits it without asking me first. If my information is not enough, it asks me instead. Never used for legal, eligibility, consent or demographic questions.', !form.auto_submit)}
        <fieldset className="rounded-lg border border-slate-200 bg-white p-3 text-[13px] leading-5" disabled={!form.auto_submit || busy}>
          <legend className="px-1 font-semibold text-navy-900">Voluntary self-identification (gender, ethnicity, veteran status)</legend>
          {([['leave_blank', 'Leave these blank when they are optional'], ['use_saved', 'Use my saved voluntary answers'], ['decline', 'Choose “decline to answer”']] as const).map(([value, label]) => (
            <label key={value} className="mt-1.5 flex items-center gap-2"><input type="radio" name="demographic_mode" className="accent-brand-600" checked={form.demographic_mode === value} onChange={() => set({ demographic_mode: value })} />{label}</label>))}
        </fieldset>
      </div>
      <p className="mt-3 text-[12px] leading-5 text-slate-500">Aplyvio never accepts marketing, text-message, talent-community or recording opt-ins, never writes essays for you, and never guesses. When a question has no truthful saved answer, the application waits in In Progress with the employer’s exact wording.</p>
      {message && <Notice tone={message.tone} className="mt-3">{message.text}</Notice>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={save} loading={busy} disabled={busy}>Save authorization</Button>
        {saved && <span className="text-[12px] text-slate-500">{saved.auto_submit ? 'One-click submission is on' : 'One-click submission is off'}{saved.approved_at ? ` · saved ${new Date(saved.approved_at).toLocaleDateString()}` : ''}</span>}
      </div>
    </section>
  );
}
