'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CircleCheck, Clock3, FlaskConical, LoaderCircle, MonitorPlay, RotateCw, TriangleAlert, X } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { Button, ButtonLink } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { inputStyles } from '@/components/ui/field';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { ApplyAuthorizationPanel } from './apply-authorization';
import { ACTIVE_STATUSES, WORKING_STATUSES, STAGE_LABEL, STATUS_LABEL, PROFILE_FIELD_LABEL, applyRequest, ApplyApiError, formatWhen, oneClickEnabled,
  useApplyAccess, type ApplyRun, type MissingQuestion, type RunStatus } from '@/lib/one-click-apply';

const COLUMNS = 'id, internship_id, kind, provider, company, title, location, application_url, status, stage, progress, missing_questions, answers, resume_name, error_code, message, confirmation, submit_clicks, submitted_at, created_at, updated_at, finished_at';
// Cases Aplyvio cannot complete safely: offer the employer's own application page instead.
const MANUAL = new Set(['employer_closed', 'employer_login', 'employer_automation_prohibited', 'employer_unavailable', 'no_supported_form', 'form_too_large',
  'posting_unavailable', 'employer_redirect', 'submit_button_not_found', 'field_fill_failed', 'resume_upload_failed', 'browser_limit_reached', 'too_many_attempts']);
const RETRYABLE = new Set(['automation_error', 'captcha_timeout', 'browser_unavailable', 'employer_rejected_form', 'resume_upload_failed', 'no_supported_form',
  'employer_redirect', 'submit_button_not_found', 'employer_captcha', 'retrying']);
const TONE: Record<RunStatus, string> = {
  preparing: 'border-slate-200 bg-slate-50 text-slate-700', applying: 'border-brand-200 bg-brand-50 text-brand-700', ready_to_resume: 'border-brand-200 bg-brand-50 text-brand-700',
  captcha_required: 'border-amber-200 bg-amber-50 text-amber-800', needs_attention: 'border-amber-200 bg-amber-50 text-amber-800',
  submitted: 'border-emerald-200 bg-emerald-50 text-emerald-800', submission_uncertain: 'border-orange-200 bg-orange-50 text-orange-800',
  failed: 'border-red-200 bg-red-50 text-red-700', cancelled: 'border-slate-200 bg-slate-50 text-slate-600',
};

function StatusBadge({ status, recovering = false }: { status: RunStatus; recovering?: boolean }) {
  const Icon = status === 'submitted' ? CircleCheck : WORKING_STATUSES.includes(status) && status !== 'captcha_required' ? LoaderCircle : status === 'cancelled' ? X : TriangleAlert;
  return <span className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold', TONE[status])}>
    <Icon className={cn('size-3', Icon === LoaderCircle && 'animate-spin')} aria-hidden="true" />{recovering ? 'Correction needed' : STATUS_LABEL[status]}</span>;
}

type Draft = { value: string | string[] | boolean | null; reuse: boolean };
function QuestionInput({ q, draft, onChange, disabled, rejected = false }: { q: MissingQuestion; draft: Draft; onChange: (d: Draft) => void; disabled: boolean; rejected?: boolean }) {
  const id = `q-${q.id.slice(0, 12)}`;
  return <fieldset className={cn('rounded-lg border p-3', rejected ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-slate-50/60')} disabled={disabled}>
    {rejected && <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-amber-800"><TriangleAlert className="size-3.5" aria-hidden="true" />Correction required</p>}
    <legend className="sr-only">{q.wording}</legend>
    <p className="text-[13px] font-semibold leading-5 text-navy-900">{q.wording} <span className="font-normal text-slate-400">{q.required || rejected ? '(required)' : '(optional)'}</span></p>
    <p className="mt-0.5 text-[11.5px] leading-4 text-slate-500">{q.reason}</p>
    <div className="mt-2.5">
      {q.kind === 'consent' ? <div className="space-y-1.5 text-[13px]">
        <label className="flex items-center gap-2"><input type="radio" name={id} className="accent-brand-600" checked={draft.value === true} onChange={() => onChange({ ...draft, value: true })} />I agree to this statement</label>
        <label className="flex items-center gap-2"><input type="radio" name={id} className="accent-brand-600" checked={draft.value === false} onChange={() => onChange({ ...draft, value: false })} />I do not agree{q.required ? ' (Aplyvio will not submit this application)' : ''}</label>
      </div>
        : q.kind === 'checkboxes' ? <div className="space-y-1.5 text-[13px]">{q.options.map(o => <label key={o} className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-brand-600"
          checked={Array.isArray(draft.value) && draft.value.includes(o)} onChange={e => { const cur = Array.isArray(draft.value) ? draft.value : []; onChange({ ...draft, value: e.target.checked ? [...cur, o] : cur.filter(v => v !== o) }); }} />{o}</label>)}</div>
        : q.kind !== 'file' && q.options.length ? <select id={id} aria-label={q.wording} className={inputStyles({ className: 'h-10' })} value={typeof draft.value === 'string' ? draft.value : ''}
          onChange={e => onChange({ ...draft, value: e.target.value })}><option value="">Choose an answer</option>{q.options.map(o => <option key={o}>{o}</option>)}</select>
        : <textarea id={id} aria-label={q.wording} className={inputStyles({ className: cn('py-2', q.kind === 'textarea' || q.kind === 'file' ? 'min-h-28' : 'min-h-11') })} maxLength={12000}
          placeholder={q.kind === 'file' ? 'Write it here; Aplyvio attaches it as a PDF.' : 'Your answer'} value={typeof draft.value === 'string' ? draft.value : ''} onChange={e => onChange({ ...draft, value: e.target.value })} />}
    </div>
    {q.reusable && <label className="mt-2 flex items-center gap-2 text-[12px] text-slate-600"><input type="checkbox" className="accent-brand-600" checked={draft.reuse} onChange={e => onChange({ ...draft, reuse: e.target.checked })} />Save this answer for future applications</label>}
  </fieldset>;
}

function initialDraft(q: MissingQuestion): Draft {
  const p = q.proposed;
  if (q.kind === 'consent') return { value: null, reuse: false };
  if (q.kind === 'checkboxes') return { value: [], reuse: false };
  if (typeof p === 'string' && ((q.kind !== 'select' && q.kind !== 'radio') || q.options.includes(p))) return { value: p, reuse: false };
  return { value: '', reuse: false };
}

function RunCard({ run, focused, onChange }: { run: ApplyRun; focused: boolean; onChange: (r: ApplyRun) => void }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [focused]);
  const questions = run.status === 'needs_attention' ? run.missing_questions ?? [] : [];
  const recoveryProgress = run.progress as (typeof run.progress & { rejectedIds?: string[] }) | undefined;
  const rejectedIds = new Set<string>(
    Array.isArray(recoveryProgress?.rejectedIds) ? recoveryProgress.rejectedIds : []
  );
  const recovering = run.status === 'needs_attention' &&
    run.error_code === 'employer_rejected_form' && questions.length > 0;
  const isRejected = (q: MissingQuestion) => recovering && (rejectedIds.size === 0 || rejectedIds.has(q.id));
  const draftOf = (q: MissingQuestion) => drafts[q.id] ?? initialDraft(isRejected(q) ? { ...q, proposed: null } : q);
  const hasValue = (v: Draft['value']) => v !== null && (typeof v !== 'string' || v.trim().length > 0) && !(Array.isArray(v) && !v.length);
  const complete = questions.every(q => {
    if (isRejected(q)) return Boolean(drafts[q.id]) && hasValue(draftOf(q).value);
    return !q.required || hasValue(draftOf(q).value);
  });
  async function act(path: string, body: unknown = {}) {
    setBusy(true); setError('');
    try { const r = await applyRequest<{ run: ApplyRun }>(`/runs/${run.id}/${path}`, body); if (path === 'answers') setDrafts({}); onChange(r.run); }
    catch (e) { setError(e instanceof ApplyApiError ? e.message : 'Something went wrong. Refresh to check the current application status.'); }
    finally { setBusy(false); }
  }
  const save = () => act('answers', { answers: questions.map(q => ({ questionId: q.id, value: draftOf(q).value, reuse: draftOf(q).reuse }))
    .filter(a => hasValue(a.value)) });
  const total = run.progress?.total ?? 0, filled = Math.min(total, run.progress?.filled ?? 0);
  return <article ref={ref} id={`run-${run.id}`} className={cn('rounded-xl border bg-white p-4 shadow-xs sm:p-5', focused ? 'border-brand-300 ring-2 ring-brand-500/20' : 'border-slate-200')}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-slate-500">{run.company}{run.kind === 'controlled_test' && <span className="ml-2 rounded border border-slate-200 px-1 text-[10px]">Practice</span>}</p>
        <h3 className="mt-0.5 break-words text-[15px] font-semibold text-navy-900">{run.title}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500"><span className="inline-flex items-center gap-1"><Clock3 className="size-3" aria-hidden="true" />Started {formatWhen(run.created_at)}</span>
          {run.resume_name && <span>Résumé: {run.resume_name}</span>}</p>
      </div>
      <StatusBadge status={run.status} recovering={recovering} />
    </div>
    <div className="mt-3" role="status" aria-live="polite">
      <p className="text-[12.5px] font-medium text-navy-900">{STAGE_LABEL[run.stage] ?? run.stage}</p>
      {total > 0 && (WORKING_STATUSES.includes(run.status) || recovering) && <div className="mt-1.5 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-slate-100" aria-label={`${filled} of ${total} fields filled`}>
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.round((filled / total) * 100)}%` }} /></div>}
      {recovering && total > 0 && <p className="mt-1 text-[11.5px] text-slate-500">{filled} of {total} fields previously completed</p>}
      {run.message && <p className="mt-1.5 text-[12.5px] leading-5 text-slate-600">{run.message}</p>}
      {run.status === 'submitted' && run.confirmation && <p className="mt-1.5 text-[11.5px] leading-5 text-slate-500">Evidence: “{run.confirmation.text}”{run.confirmation.receipt ? ` · receipt ${run.confirmation.receipt.slice(0, 8)}${run.confirmation.receiptVerified ? ' (verified by the test server)' : ''}` : ''} · {formatWhen(run.submitted_at)}</p>}
    </div>
    {error && <Notice tone="error" className="mt-3">{error}</Notice>}
    {run.status === 'captcha_required' && <div className="mt-3"><ButtonLink href={`/live-browser?run=${run.id}`}><MonitorPlay className="size-4" aria-hidden="true" />Open Live Browser</ButtonLink></div>}
    {questions.length > 0 && <div className="mt-4 space-y-3">
      {recovering && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
        <p className="font-semibold">Your application needs a correction</p>
        <p className="mt-1">Correct the highlighted answers to continue. Aplyvio preserves unaffected fields when the browser is still active and uses saved answers to rebuild the form if it expires.</p>
        <p className="mt-1">Your application has not been verified as submitted.</p>
      </div>}
      <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{recovering ? 'Correct answers to continue' : 'Answer to continue'}</p>
      {questions.map(q => <QuestionInput key={q.id} q={q} rejected={isRejected(q)} draft={draftOf(q)} disabled={busy} onChange={d => setDrafts(x => ({ ...x, [q.id]: d }))} />)}
      <Button onClick={save} disabled={busy || !complete} loading={busy}>{recovering ? 'Save correction & resume' : 'Save & resume'}</Button>
    </div>}
    <div className="mt-3 flex flex-wrap gap-2">
      {run.status === 'needs_attention' && !questions.length && rejectedIds.size === 0 && RETRYABLE.has(String(run.error_code)) && <Button size="sm" variant="secondary" disabled={busy} onClick={() => act('retry')}><RotateCw className="size-3.5" aria-hidden="true" />Retry</Button>}
      {ACTIVE_STATUSES.includes(run.status) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('cancel')}>Cancel application</Button>}
      {run.internship_id && <Link href={`/internships?job=${run.internship_id}`} className="inline-flex h-9 items-center px-2 text-[12.5px] font-medium text-slate-500 underline">View posting</Link>}
      {MANUAL.has(String(run.error_code)) && run.kind === 'employer' && <a href={run.application_url} target="_blank" rel="noopener noreferrer nofollow"
        className="inline-flex h-9 items-center px-2 text-[12.5px] font-medium text-brand-700 underline">Apply on the employer’s site<span className="sr-only"> (opens in a new tab)</span></a>}
    </div>
  </article>;
}

export function InProgressWorkspace() {
  const { userId } = useSession();
  const focus = useSearchParams().get('run');
  const [version, setVersion] = useState(0);
  const access = useApplyAccess(version);
  const [runs, setRuns] = useState<ApplyRun[] | null>(null), [loadError, setLoadError] = useState('');
  const [practiceBusy, setPracticeBusy] = useState(false), [practiceError, setPracticeError] = useState('');
  const kicked = useRef(new Map<string, number>());
  const load = useCallback(() => supabase.from('application_runs').select(COLUMNS).order('created_at', { ascending: false }).limit(60).then(({ data, error }) => {
    if (error) { setLoadError('Your applications could not be loaded. Refresh to try again.'); return; }
    setLoadError(''); setRuns(data as ApplyRun[]);
  }), []);
  useEffect(() => {
    if (!access?.allowed) return;
    let active = true;
    supabase.from('application_runs').select(COLUMNS).order('created_at', { ascending: false }).limit(60).then(({ data, error }) => {
      if (!active) return;
      if (error) setLoadError('Your applications could not be loaded. Refresh to try again.'); else setRuns(data as ApplyRun[]);
    });
    return () => { active = false; };
  }, [access]);
  const working = runs?.some(r => WORKING_STATUSES.includes(r.status)) ?? false;
  useEffect(() => {
    if (!access?.allowed) return;
    const timer = setInterval(() => { void load(); }, working ? 3000 : 15000);
    return () => clearInterval(timer);
  }, [access, working, load]);
  // A run whose worker went quiet (for example after a backend restart) is nudged; the backend ignores busy ones.
  useEffect(() => {
    for (const r of runs ?? []) {
      if (!WORKING_STATUSES.includes(r.status) || Date.now() - Date.parse(r.updated_at) < 60_000) continue;
      if (Date.now() - (kicked.current.get(r.id) ?? 0) < 60_000) continue;
      kicked.current.set(r.id, Date.now()); void applyRequest(`/runs/${r.id}/kick`, {}).catch(() => {});
    }
  }, [runs]);
  const replace = (r: ApplyRun) => setRuns(list => (list ?? []).map(x => x.id === r.id ? r : x));
  async function practice(test: 'auto' | 'captcha' | 'question') {
    setPracticeBusy(true); setPracticeError('');
    try { const r = await applyRequest<{ run: ApplyRun }>('/apply', { test }); setRuns(list => [r.run, ...(list ?? [])]); }
    catch (e) { setPracticeError(e instanceof ApplyApiError ? e.message : 'The practice application could not start.'); }
    finally { setPracticeBusy(false); }
  }
  const active = (runs ?? []).filter(r => ACTIVE_STATUSES.includes(r.status));
  const finished = (runs ?? []).filter(r => !ACTIVE_STATUSES.includes(r.status));

  return <div className="mx-auto w-full max-w-4xl space-y-6">
    <header>
      <h1 className="text-2xl font-semibold tracking-[-0.035em] text-navy-900">In Progress</h1>
      <p className="mt-2 max-w-2xl text-[13px] leading-6 text-slate-500">Applications Aplyvio is submitting for you, paused for a verification, or waiting for an answer only you can give.</p>
    </header>
    {!oneClickEnabled() ? <Notice tone="info">Apply with Aplyvio isn’t available on this site yet.</Notice>
      : access === null ? <p role="status" className="py-8 text-center text-sm text-slate-500">Checking your access…</p>
      : !access.allowed ? <Notice tone="info">Apply with Aplyvio is in a private beta for approved accounts. Your account hasn’t been enabled yet.</Notice>
      : <>
        {(!access.ready) && <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-[13px] leading-5 text-amber-900">
          <p className="font-semibold">Before your first one-click application</p>
          <ul className="list-disc space-y-1 pl-5">
            {!access.standing && <li>Turn on one-click apply authorization below.</li>}
            {!access.resumes.length && <li><Link href="/dashboard/resume" className="underline">Upload a résumé</Link>.</li>}
            {!access.profile.complete && <li><Link href="/profile" className="underline">Complete your profile</Link>: {access.profile.missing.map(m => PROFILE_FIELD_LABEL[m] ?? m).join(', ')}.</li>}
          </ul>
        </section>}
        {userId && (access.standing ? <details className="rounded-xl border border-slate-200 bg-white p-4 text-[13px] shadow-xs">
          <summary className="cursor-pointer font-semibold text-navy-900">One-click authorization: on <span className="font-normal text-slate-500">· review or change</span></summary>
          <div className="mt-3"><ApplyAuthorizationPanel userId={userId} compact aiAvailable={access.aiAnswersAvailable === true} onSaved={() => setVersion(v => v + 1)} /></div>
        </details> : <ApplyAuthorizationPanel userId={userId} aiAvailable={access.aiAnswersAvailable === true} onSaved={() => setVersion(v => v + 1)} />)}
        {access.employerSubmission === 'held' && <Notice tone="info">Private beta: for real employers Aplyvio fills and checks everything, then holds the final submission until the owner approves that posting. Practice applications below submit fully.</Notice>}
        {loadError && <Notice tone="error">{loadError}</Notice>}
        <section aria-labelledby="active-title" className="space-y-3">
          <h2 id="active-title" className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Running, paused or waiting ({active.length})</h2>
          {runs === null ? <p role="status" className="text-sm text-slate-500">Loading…</p>
            : active.length ? active.map(r => <RunCard key={r.id} run={r} focused={focus === r.id} onChange={replace} />)
            : <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-[13px] text-slate-500">Nothing in progress. Choose a supported internship and click <strong>Apply with Aplyvio</strong>.
              <div className="mt-3"><ButtonLink href="/internships" variant="secondary" size="sm">Explore internships</ButtonLink></div></div>}
        </section>
        {finished.length > 0 && <section aria-labelledby="history-title" className="space-y-3">
          <h2 id="history-title" className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Recent results</h2>
          {finished.slice(0, 20).map(r => <RunCard key={r.id} run={r} focused={focus === r.id} onChange={replace} />)}
        </section>}
        {access.standing && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-navy-900"><FlaskConical className="size-4 text-slate-500" aria-hidden="true" />Practice application</h2>
          <p className="mt-1 text-[12.5px] leading-5 text-slate-500">Runs the real one-click flow on Aplyvio’s own test form with your saved profile and résumé. Nothing is sent to an employer; the test server keeps only a hash receipt.</p>
          {practiceError && <Notice tone="error" className="mt-2">{practiceError}</Notice>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={practiceBusy || !access.ready} onClick={() => practice('auto')}>Automatic submission</Button>
            <Button size="sm" variant="secondary" disabled={practiceBusy || !access.ready} onClick={() => practice('captcha')}>With a CAPTCHA</Button>
            <Button size="sm" variant="secondary" disabled={practiceBusy || !access.ready} onClick={() => practice('question')}>With an unanswered question</Button>
          </div>
        </section>}
      </>}
  </div>;
}
