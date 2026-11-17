import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { buttonStyles } from '@/components/ui/button';
import type { Internship } from '@/lib/internships';
import { autoApplyEnabled, autofillSupported } from '@/lib/auto-apply-links';
/**
 * "Apply with Aplyvio": opens the assisted-application workspace for this listing. Supported application systems get
 * the review-first autofill flow (when the backend allows it); every other case gets an honest hand-off to the
 * employer's page with the student's saved answers. Hidden unless the site was built with the feature switched on.
 */
export function ApplyWithApplyra({job,className}:{job:Internship;className?:string}){
  if(!autoApplyEnabled())return null;
  const assisted=autofillSupported(job.application_url);
  return <Link href={`/auto-apply?job=${encodeURIComponent(job.id)}`}
    title={assisted?'Review your saved answers and start an assisted application':'This employer form cannot be filled automatically yet: get your saved answers and the employer link'}
    className={buttonStyles({variant:'primary',size:'sm',className:`relative z-10 px-3 text-[12px] ${className??''}`})}>
    <Sparkles className="size-3.5" aria-hidden="true"/>Apply with Aplyvio
  </Link>;
}
