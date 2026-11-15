import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { FormStatus } from "./use-section-form";

/** A small heading that splits a form into groups. Spans both grid columns. */
export function Subheading({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="border-t border-slate-200 pt-5 first:border-t-0 first:pt-0 sm:col-span-2">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-brand-700">{children}</h3>
      {hint && <p className="mt-1 text-[13px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** A value shown for reference that is edited in another section. */
export function ReferenceRow({
  label,
  value,
  source,
}: {
  label: string;
  value: string;
  source: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3">
      <p className="text-[13px] font-medium text-navy-900">{label}</p>
      <p className="mt-0.5 text-sm text-slate-700">
        {value || <span className="text-slate-400">Not provided yet</span>}
      </p>
      <p className="mt-1 text-[12px] text-slate-500">Edit this under {source}.</p>
    </div>
  );
}

type FormFooterProps = {
  status: FormStatus;
  saving: boolean;
  dirty: boolean;
  submitLabel?: string;
  onCancel?: () => void;
};

/** Status message plus Cancel / Save buttons, shared by every section form. */
export function FormFooter({
  status,
  saving,
  dirty,
  submitLabel = "Save changes",
  onCancel,
}: FormFooterProps) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
      <div className="min-h-10 min-w-0 flex-1" aria-live="polite">
        {status ? (
          <Notice tone={status.tone}>{status.text}</Notice>
        ) : dirty ? (
          <p className="pt-2.5 text-[13px] text-slate-500">You have unsaved changes.</p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={saving}>
          {saving ? "Saving…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}
