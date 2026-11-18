import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LiveBrowserRouter } from '@/components/apply/run-live-browser';

export const metadata:Metadata={title:'Live Browser',robots:{index:false,follow:false},referrer:'no-referrer'};
export default function LiveBrowserPage(){
  return <Suspense fallback={<p role="status" className="p-8 text-sm text-slate-500">Checking your browser session…</p>}><LiveBrowserRouter/></Suspense>;
}
