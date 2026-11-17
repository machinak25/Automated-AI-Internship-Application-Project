import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AutoApplyWorkspace } from '@/components/auto-apply/workspace';
export const metadata:Metadata={title:'Auto-Apply Beta',robots:{index:false,follow:false}};
export default function AutoApplyPage(){return <Suspense fallback={<p role="status" className="p-8 text-sm text-slate-500">Preparing your workspace…</p>}><AutoApplyWorkspace/></Suspense>;}
