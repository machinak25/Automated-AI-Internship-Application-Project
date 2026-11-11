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
        "flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center",
        className
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 [&_svg]:size-5">
        {icon}
      </div>
      {badge && (
        <span className="mt-5 rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
          {badge}
        </span>
      )}
      <h2 className={cn("text-[15px] font-semibold text-navy-900", badge ? "mt-3" : "mt-5")}>
        {title}
      </h2>
      <p className="mt-1.5 max-w-sm text-sm leading-6 text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
