import { Check, CircleDashed, Minus } from "lucide-react";
import type { SectionStatus } from "@/lib/setup";
import { cn } from "@/lib/utils";

const base =
  "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium";

/** Complete / In progress / Not started. Optional sections never read as a problem. */
export function StatusBadge({
  status,
  optional = false,
  className,
}: {
  status: SectionStatus;
  optional?: boolean;
  className?: string;
}) {
  if (status === "complete") {
    return (
      <span className={cn(base, "border-emerald-200 bg-emerald-50 text-emerald-700", className)}>
        <Check className="size-3" strokeWidth={3} aria-hidden="true" />
        {optional ? "Added" : "Complete"}
      </span>
    );
  }
  if (optional) {
    return (
      <span className={cn(base, "border-slate-200 bg-white text-slate-500", className)}>
        Optional
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span className={cn(base, "border-amber-200 bg-amber-50 text-amber-700", className)}>
        <Minus className="size-3" strokeWidth={3} aria-hidden="true" />
        In progress
      </span>
    );
  }
  return (
    <span className={cn(base, "border-slate-200 bg-white text-slate-500", className)}>
      <CircleDashed className="size-3" aria-hidden="true" />
      Not started
    </span>
  );
}

/** Small dot used in compact navigation lists. */
export function StatusDot({ status, optional = false }: { status: SectionStatus; optional?: boolean }) {
  if (status === "complete") {
    return (
      <span className="relative flex size-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
        <Check className="size-3" strokeWidth={3} aria-hidden="true" />
        <span className="sr-only">Complete</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        // `relative` keeps the screen-reader text inside the dot, so it can't
        // widen the page when the dot sits in a horizontally scrolling row.
        "relative size-4.5 shrink-0 rounded-full border-2",
        status === "partial" && !optional ? "border-amber-400" : "border-slate-300"
      )}
    >
      <span className="sr-only">
        {optional ? "Optional" : status === "partial" ? "In progress" : "Not started"}
      </span>
    </span>
  );
}
