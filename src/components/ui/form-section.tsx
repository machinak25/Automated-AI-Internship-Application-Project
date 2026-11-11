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
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="text-[15px] font-semibold text-navy-900">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}
      </div>
      <div className="grid gap-5 p-6 sm:grid-cols-2">{children}</div>
    </Card>
  );
}
