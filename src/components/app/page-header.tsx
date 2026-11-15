import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  eyebrow?: string;
};

export function PageHeader({ title, description, action, eyebrow = "Your Applyra workspace" }: PageHeaderProps) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-5 sm:mb-10">
      <div className="min-w-0">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">{eyebrow}</p>
        <h1 className="text-3xl font-extrabold tracking-[-0.04em] text-navy-900 sm:text-[36px] sm:leading-tight">{title}</h1>
        {description && (
          <p className="mt-3 max-w-xl text-sm leading-7 text-slate-500">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}
