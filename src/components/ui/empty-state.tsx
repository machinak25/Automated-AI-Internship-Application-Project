import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  description: string;
  /** Small label above the title, e.g. "Coming soon". */
  badge?: string;
  action?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  badge,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-xl border border-slate-200 bg-white px-5 py-12 text-center shadow-xs",
        className
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 [&_svg]:size-5">
        {icon}
      </div>
      {badge && (
        <span className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
          {badge}
        </span>
      )}
      <h2 className={cn("text-base font-semibold text-navy-900", badge ? "mt-3" : "mt-4")}>
        {title}
      </h2>
      <p className="mt-2 max-w-md text-[13px] leading-6 text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
