'use client';
// "Complete with Voice" entry point for the questionnaire page. Two modes, both optional and owner-gated upstream:
//   A — Answer Remaining Questions (the guided one-at-a-time voice flow, progress-tracked, skips answered questions)
//   B — Tell Aplyvio About Yourself (free-form voice; grouped review; saves to profile/questionnaire/profile_entries)
// The manual questionnaire remains fully available alongside this.
import { useState } from 'react';
import { ArrowLeft, ListChecks, Mic, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GuidedQuestions } from '@/components/onboarding/guided-questions';
import { VoiceFreeForm } from './voice-free-form';

export function VoiceQuestionnaire() {
  const [mode, setMode] = useState<'closed' | 'choose' | 'answer' | 'about'>('closed');

  if (mode === 'answer') return <div className="mb-6 space-y-3"><Button type="button" variant="ghost" size="sm" onClick={() => setMode('choose')}><ArrowLeft className="size-4" aria-hidden="true" />Back to voice options</Button><GuidedQuestions showProgress /></div>;
  if (mode === 'about') return <div className="mb-6 space-y-3"><Button type="button" variant="ghost" size="sm" onClick={() => setMode('choose')}><ArrowLeft className="size-4" aria-hidden="true" />Back to voice options</Button><VoiceFreeForm /></div>;

  if (mode === 'choose') return <Card tone="sage" className="mb-6 p-5 sm:p-6">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-navy-900">Complete with voice</h2>
      <Button type="button" variant="ghost" size="sm" onClick={() => setMode('closed')}>Close</Button>
    </div>
    <p className="mt-1 text-[13px] leading-6 text-slate-600">Choose how you’d like to use your voice. You can always switch back to typing — nothing saves until you confirm.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <button type="button" onClick={() => setMode('answer')} className="rounded-2xl border border-slate-200 bg-white p-4 text-left outline-none hover:border-brand-300 focus-visible:ring-2 focus-visible:ring-brand-500/40">
        <ListChecks className="size-5 text-brand-700" aria-hidden="true" /><p className="mt-2 font-semibold text-navy-900">Answer remaining questions</p>
        <p className="mt-1 text-[13px] leading-6 text-slate-500">Go through the questions you haven’t answered yet, one at a time, by voice or typing.</p></button>
      <button type="button" onClick={() => setMode('about')} className="rounded-2xl border border-slate-200 bg-white p-4 text-left outline-none hover:border-brand-300 focus-visible:ring-2 focus-visible:ring-brand-500/40">
        <MessageSquare className="size-5 text-brand-700" aria-hidden="true" /><p className="mt-2 font-semibold text-navy-900">Tell Aplyvio about yourself</p>
        <p className="mt-1 text-[13px] leading-6 text-slate-500">Talk freely about your education, experience, projects, skills and interests. We’ll organize it for your review.</p></button>
    </div>
  </Card>;

  return <Card tone="sage" className="mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
    <div className="max-w-xl"><h2 className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Mic className="size-4 text-brand-700" aria-hidden="true" />Prefer to talk?</h2>
      <p className="mt-1 text-[13px] leading-6 text-slate-600">Answer the remaining questions by voice, or just tell Aplyvio about yourself and we’ll organize it. Typing always works too.</p></div>
    <Button type="button" variant="secondary" size="sm" onClick={() => setMode('choose')}><Mic className="size-4" aria-hidden="true" />Complete with Voice</Button>
  </Card>;
}
