import Link from 'next/link';
import { ChevronRight, UserRound } from 'lucide-react';

/** Shared, presentation-only workspace header. Every action has an existing route. */
export function WorkspaceHeader({title,inert=false}:{title:string;inert?:boolean}){
  return <header inert={inert} className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 lg:flex">
    <div className="flex items-center gap-2 text-[12px]"><span className="text-slate-400">Workspace</span><ChevronRight className="size-3 text-slate-300" aria-hidden="true"/><span className="font-medium text-navy-900">{title}</span></div>
    <Link href="/profile" className="inline-flex items-center gap-2 rounded-md text-[12px] text-slate-500 outline-none hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500/40"><UserRound className="size-3.5" aria-hidden="true"/>Your profile</Link>
  </header>;
}
