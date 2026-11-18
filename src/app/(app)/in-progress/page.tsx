import { Suspense } from 'react';
import type { Metadata } from 'next';
import { InProgressWorkspace } from '@/components/apply/in-progress';

export const metadata: Metadata = { title: 'In Progress', robots: { index: false, follow: false } };
export default function InProgressPage() {
  return <Suspense fallback={<p role="status" className="p-8 text-sm text-slate-500">Loading your applications…</p>}><InProgressWorkspace /></Suspense>;
}
