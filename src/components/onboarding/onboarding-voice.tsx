'use client';
// During onboarding, let the student choose how to complete their profile: a guided question path or a free-form
// "tell us about yourself" recording. Both reuse the existing voice backend and save to the same tables. Typing is
// always available inside each mode; the manual questionnaire remains the fallback when voice is off.
import { useState } from 'react';
import { ListChecks, MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import { GuidedQuestions } from './guided-questions';
import { VoiceFreeForm } from '@/components/profile/voice-free-form';

function ModeTab({ active, onClick, icon: Icon, title, detail }: { active: boolean; onClick: () => void; icon: typeof ListChecks; title: string; detail: string }) {
  return <button type="button" aria-pressed={active} onClick={onClick}
    className={cn('rounded-2xl border p-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-500/40',
      active ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200 bg-white hover:border-brand-200')}>
    <Icon className={cn('size-5', active ? 'text-brand-700' : 'text-slate-400')} aria-hidden="true" />
    <p className="mt-2 font-semibold text-navy-900">{title}</p>
    <p className="mt-1 text-[13px] leading-6 text-slate-500">{detail}</p>
  </button>;
}

export function OnboardingVoice() {
  const [mode, setMode] = useState<'guided' | 'free'>('guided');
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <ModeTab active={mode === 'guided'} onClick={() => setMode('guided')} icon={ListChecks} title="Guide me through questions" detail="Answer a few short questions, one at a time, by voice or typing. We skip anything your résumé already covered." />
      <ModeTab active={mode === 'free'} onClick={() => setMode('free')} icon={MessageSquare} title="Let me tell you about myself" detail="Talk freely about your education, experience, projects, skills and interests. We’ll organize it for your review." />
    </div>
    {mode === 'guided' ? <GuidedQuestions showProgress /> : <VoiceFreeForm />}
  </div>;
}
