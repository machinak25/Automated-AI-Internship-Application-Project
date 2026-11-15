import type { ReactNode } from "react";
import { Card } from "./card";
import { cn } from "@/lib/utils";

type FormSectionProps = {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
};

/** A titled card that groups related form fields. */
export function FormSection({ id, title, description, children, className }: FormSectionProps) {
  return (
    <Card id={id} className={cn("scroll-mt-20", className)}>
      <div className="rounded-t-3xl border-b border-slate-100 bg-slate-50/60 px-5 py-5 sm:px-6">
        <h2 className="text-base font-extrabold tracking-tight text-navy-900">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-6 text-slate-500">{description}</p>}
      </div>
      <div className="grid gap-6 p-5 sm:grid-cols-2 sm:p-6">{children}</div>
    </Card>
  );
}
