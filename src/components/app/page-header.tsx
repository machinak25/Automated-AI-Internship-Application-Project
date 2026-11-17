import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  eyebrow?: string;
};

export function PageHeader({ title, description, action, eyebrow }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-2 text-[11px] font-medium text-slate-500">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-navy-900">{title}</h1>
        {description && (
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-slate-500">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}
