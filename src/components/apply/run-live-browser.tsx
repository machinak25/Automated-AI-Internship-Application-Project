'use client';
import { memo, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, CircleCheck, LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { LiveBrowserWorkspace } from '@/components/auto-apply/live-browser-workspace';
import { safeViewerUrl } from '@/lib/live-browser';
import { supabase } from '@/lib/supabase';
import { applyRequest, ApplyApiError, STAGE_LABEL, STATUS_LABEL, type ApplyRun } from '@/lib/one-click-apply';

/** `/live-browser?run=<id>`: one-click CAPTCHA takeover. Otherwise the existing review-first Live Browser. */
export function LiveBrowserRouter() {
  const run = useSearchParams().get('run');
  return run ? <RunLiveBrowser key={run} id={run} /> : <LiveBrowserWorkspace />;
}

// The provider's viewer is a credential: held only in memory and this frame, never in the URL, storage or logs.
const Viewer = memo(function Viewer({ url }: { url: string }) {
  return <iframe src={url} title="Your application browser: complete the verification" className="h-[68vh] min-h-[480px] w-full border-0"
    sandbox="allow-scripts allow-same-origin allow-forms" allow="autoplay; clipboard-write" referrerPolicy="no-referrer" />;
});

function RunLiveBrowser({ id }: { id: string }) {
  const [run, setRun] = useState<ApplyRun | null>(null), [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(''), [missing, setMissing] = useState(false);
  const valid = /^[a-f0-9-]{36}$/.test(id);
  useEffect(() => {
    if (!valid) return;
    let active = true;
    const tick = async () => {
      const { data } = await supabase.from('application_runs').select('id, company, title, status, stage, message, submitted_at, confirmation').eq('id', id).maybeSingle();
      if (!active) return;
      if (!data) { setMissing(true); return; }
      setRun(data as ApplyRun);
      if (data.status !== 'captcha_required') setUrl(null);
    };
    void tick(); const timer = setInterval(tick, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [id, valid]);
  const waiting = run?.status === 'captcha_required';
  useEffect(() => {
    if (!waiting || url) return;
    let active = true;
    applyRequest<{ url: string }>(`/runs/${id}/live`, {}).then(r => { if (active) { const safe = safeViewerUrl(r.url); if (safe) { setUrl(safe); setError(''); } else setError('The live browser could not be opened safely.'); } })
      .catch(e => { if (active) setError(e instanceof ApplyApiError ? e.message : 'The live browser could not be opened.'); });
    return () => { active = false; };
  }, [waiting, url, id]);

  return <div className="mx-auto w-full max-w-6xl space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-[10px] font-medium text-brand-700"><LockKeyhole className="size-3" aria-hidden="true" />Your private browser</p>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-navy-900">Live Browser</h1>
        <p className="mt-2 max-w-xl text-[13px] leading-6 text-slate-500">{run ? `${run.title} · ${run.company}` : 'Loading your application…'}</p></div>
      <ButtonLink href={`/in-progress?run=${id}`} variant="secondary" size="sm"><ArrowLeft className="size-4" aria-hidden="true" />In Progress</ButtonLink>
    </header>
    {!valid || missing ? <Notice tone="error">This application link is not valid for your account.</Notice>
      : error ? <Notice tone="error">{error}</Notice> : null}
    {run && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs" aria-label="Application browser">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
        <p role="status" aria-live="polite" className="text-[13px] font-semibold text-navy-900">
          {waiting ? 'Complete the verification below. Aplyvio continues and submits automatically.' : `${STATUS_LABEL[run.status]} · ${STAGE_LABEL[run.stage] ?? run.stage}`}</p>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500"><ShieldCheck className="size-3.5" aria-hidden="true" />Only you can see this browser</span>
      </div>
      {waiting && url ? <div className="bg-slate-50"><Viewer url={url} /></div>
        : <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 px-6 py-12 text-center">
          {run.status === 'submitted' ? <><CircleCheck className="size-8 text-emerald-600" aria-hidden="true" /><p className="text-[15px] font-semibold text-navy-900">Submitted</p></>
            : waiting ? <><LoaderCircle className="size-6 animate-spin text-slate-400" aria-hidden="true" /><p className="text-sm text-slate-500">Opening your browser…</p></>
            : <><LoaderCircle className="size-6 animate-spin text-slate-400" aria-hidden="true" /><p className="text-sm text-slate-500">{run.message ?? 'Aplyvio is working on your application.'}</p></>}
          <ButtonLink href={`/in-progress?run=${id}`} variant="secondary" size="sm">Back to In Progress</ButtonLink>
        </div>}
    </section>}
  </div>;
}
