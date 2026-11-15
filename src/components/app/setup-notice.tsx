"use client";

import { Database } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";
import { useSession } from "./session-provider";

/**
 * Shown at the top of signed-in pages when the database is missing tables
 * or columns the app needs, or when loading the account failed.
 */
export function SetupNotice({ className }: { className?: string }) {
  const { loadError } = useSession();
  if (!loadError) return null;

  if (loadError.schema) {
    return (
      <div role="alert" className={cn("rounded-3xl border border-amber-200 bg-amber-50 p-5", className)}>
        <div className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-white text-amber-700">
            <Database className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 text-sm leading-6">
            <p className="font-semibold text-navy-900">Database setup required</p>
            <p className="mt-0.5 text-slate-600">
              Your Supabase project is behind this version of Applyra. Your existing data is
              safe and still shown, but new fields can&apos;t be saved yet. Open your
              project&apos;s <strong>SQL Editor</strong> and run the files in{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[12px] text-navy-900">
                supabase/migrations
              </code>{" "}
              that you haven&apos;t run yet, in order, then reload this page. Steps are in{" "}
              <code className="font-mono text-[12px]">supabase/README.md</code>.
            </p>
            <p className="mt-2 break-words font-mono text-[12px] text-slate-500">
              {loadError.message}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Notice tone="error" className={className}>
      We couldn&apos;t load part of your account: {loadError.message}
    </Notice>
  );
}
