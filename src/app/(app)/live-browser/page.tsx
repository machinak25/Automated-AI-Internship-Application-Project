import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LiveBrowserWorkspace } from '@/components/auto-apply/live-browser-workspace';

export const metadata:Metadata={title:'Live Browser',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function LiveBrowserPage(){
  return <Suspense fallback={<p role="status" className="p-8 text-sm text-slate-500">Checking your browser session…</p>}><LiveBrowserWorkspace/></Suspense>;
}
