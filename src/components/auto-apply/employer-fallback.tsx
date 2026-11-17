'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, TriangleAlert } from 'lucide-react';
import { useSession } from '@/components/app/session-provider';
import { employerUrl, type Internship } from '@/lib/internships';
import { fullNameOf } from '@/lib/profile';

/** Why Aplyvio is handing the student over to the employer's own page. Each text is literally true for its case. */
export const FALLBACK_REASONS: Record<string, string> = {
  not_configured: 'Assisted autofill is not switched on for this website yet.',
  unsupported: 'This employer uses an application system Aplyvio cannot fill automatically yet.',
  beta_not_approved: 'Assisted autofill is in a private beta, and this account is not approved yet.',
  beta_access_expired: 'Your assisted-autofill beta access has expired.',
  email_verification_required: 'Verify your email address to use assisted autofill.',
  live_employer_access_disabled: 'Live autofill on employer websites is switched off in this environment, so Aplyvio cannot open the employer form for you.',
  unsupported_application: 'This application page is not supported by assisted autofill.',
  application_identity_mismatch: 'This application page could not be securely matched to its employer and posting.',
  employer_needs_manual_attention: 'The employer requires a login or a human check that Aplyvio never bypasses.',
  backend_unreachable: 'The assisted-autofill service cannot be reached right now.',
  beta_unavailable: 'Assisted autofill is not available right now.',
};
export const FALLBACK_CODES = new Set(Object.keys(FALLBACK_REASONS));

function CopyRow({ label, value, href }: { label: string; value: string | null; href: string }) {
  const [copied, setCopied] = useState(false);
  return <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
    <span className="min-w-0"><span className="block text-xs text-slate-400">{label}</span>
      {value ? <span className="block break-words text-navy-900">{value}</span>
        : <Link href={href} className="inline-flex items-center gap-1 font-medium text-amber-700 underline"><TriangleAlert className="size-3.5" aria-hidden="true" />Missing: add it to your profile</Link>}</span>
    {value && <button type="button" aria-label={`Copy ${label}`} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:border-brand-300 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500/40"
      onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>
      {copied ? <><Check className="size-3.5" aria-hidden="true" />Copied</> : <><Copy className="size-3.5" aria-hidden="true" />Copy</>}</button>}
  </li>;
}

/**
 * The honest fallback: the employer's own application page plus the student's saved answers ready to copy.
 * Nothing is sent anywhere from here; legal, sponsorship and demographic answers are left to the student.
 */
export function EmployerFallback({ job, reason }: { job: Pick<Internship, 'company' | 'title' | 'application_url'> | null; reason: string }) {
  const { email, profile, questionnaire } = useSession();
  const href = job ? employerUrl(job.application_url) : null;
  const grad = profile?.graduation_year ? `${profile.graduation_month ? `${profile.graduation_month}/` : ''}${profile.graduation_year}` : null;
  // One list without repeats ("Tableau" can be both a tool and a skill).
  const skillItems = [questionnaire?.programming_languages, questionnaire?.software_tools, questionnaire?.technical_skills]
    .flatMap(v => (v ?? '').split(/\s*[;,\n]\s*/)).map(v => v.trim()).filter(Boolean);
  const skills = [...new Map(skillItems.map(v => [v.toLowerCase(), v])).values()].join(', ') || null;
  const rows: [string, string | null, string][] = [
    ['Full name', fullNameOf(profile) || null, '/profile#personal'], ['Email', profile?.contact_email || email || null, '/profile#personal'],
    ['Phone', profile?.phone ?? null, '/profile#personal'], ['School', profile?.school ?? null, '/profile#education'],
    ['Major', profile?.major ?? null, '/profile#education'], ['Expected graduation', grad, '/profile#education'],
    ['LinkedIn', profile?.linkedin_url ?? null, '/profile#personal'], ['Skills', skills, '/dashboard/questionnaire#skills'],
  ];
  return <section aria-labelledby="fallback-title" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-7">
    <h2 id="fallback-title" className="text-lg font-bold tracking-tight text-navy-900">Continue on the employer’s application page</h2>
    <p className="mt-1 text-sm leading-6 text-slate-500">{FALLBACK_REASONS[reason] ?? FALLBACK_REASONS.beta_unavailable} Nothing has been sent or submitted by Aplyvio. Your saved answers are below so you can copy them into the form.</p>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {href ? <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex h-11 items-center gap-2 rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800 focus-visible:ring-2 focus-visible:ring-brand-500/40">
        Open {job?.company ?? 'employer'} application<ExternalLink className="size-4" aria-hidden="true" /></a>
        : <p className="text-sm text-slate-500">{job ? 'This listing has no valid employer link.' : 'Loading the employer link…'}</p>}
      {href && <span className="text-xs text-slate-400">{new URL(href).hostname}</span>}
    </div>
    <h3 className="mt-6 text-sm font-semibold text-navy-900">Your application kit</h3>
    <ul className="mt-1 divide-y divide-slate-100">{rows.map(([label, value, to]) => <CopyRow key={label} label={label} value={value} href={to} />)}</ul>
    <p className="mt-3 text-xs leading-5 text-slate-500">Work authorization, sponsorship, legal attestations, consent and voluntary self-identification are yours to answer on the employer form. Aplyvio never answers them for you.</p>
  </section>;
}
