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
        "flex flex-col items-center rounded-3xl border border-slate-200 bg-white px-5 py-16 text-center shadow-[0_3px_16px_-10px_rgb(36_59_43/0.14)]",
        className
      )}
    >
      <div className="flex size-16 -rotate-6 items-center justify-center rounded-[22px] bg-[#eee9fa] text-[#6b5891] [&_svg]:size-7">
        {icon}
      </div>
      {badge && (
        <span className="mt-5 rounded-full border border-brand-100 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
          {badge}
        </span>
      )}
      <h2 className={cn("text-xl font-extrabold tracking-tight text-navy-900", badge ? "mt-4" : "mt-6")}>
        {title}
      </h2>
      <p className="mt-3 max-w-md text-sm leading-7 text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
