import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Shared input appearance for text inputs, selects and textareas. */
export function inputStyles({
  error,
  className,
}: {
  error?: boolean;
  className?: string;
} = {}) {
  return cn(
    "block w-full rounded-lg border bg-white px-3 text-[13px] text-navy-900 shadow-xs outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-slate-400",
    "focus:border-brand-500 focus:ring-3 focus:ring-brand-500/15",
    "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none",
    error
      ? "border-red-300 focus:border-red-400 focus:ring-red-500/15"
      : "border-slate-200 hover:border-slate-300",
    className
  );
}

type ShellProps = {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  className?: string;
  children: ReactNode;
};

/** Label, control and message layout shared by every field type. */
export function FieldShell({ id, label, error, hint, optional, className, children }: ShellProps) {
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="block text-[13px] font-semibold text-navy-900">
          {label}
        </label>
        {optional && <span className="text-[12px] text-slate-400">Optional</span>}
      </div>
      <div className="relative mt-1.5">{children}</div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-[13px] text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, error?: string, hint?: string) {
  return error ? `${id}-error` : hint ? `${id}-hint` : undefined;
}

type FieldProps = Omit<ComponentProps<"input">, "id"> & {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  /** Element rendered inside the input on the right, e.g. a show/hide toggle. */
  trailing?: ReactNode;
};

export function Field({
  id,
  label,
  error,
  hint,
  optional,
  trailing,
  className,
  ...props
}: FieldProps) {
  return (
    <FieldShell
      id={id}
      label={label}
      error={error}
      hint={hint}
      optional={optional}
      className={className}
    >
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={inputStyles({
          error: Boolean(error),
          className: cn("h-11", trailing ? "pr-10" : undefined),
        })}
        {...props}
      />
      {trailing && (
        <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>
      )}
    </FieldShell>
  );
}
