import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type NoticeProps = {
  tone: "success" | "error" | "info";
  children: ReactNode;
  className?: string;
};

export function Notice({ tone, children, className }: NoticeProps) {
  const Icon = tone === "success" ? CircleCheck : tone === "info" ? Info : CircleAlert;

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex animate-fade-in items-start gap-3 rounded-2xl border px-4 py-3 text-[13px] leading-5",
        tone === "success"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : tone === "info" ? "border-brand-200 bg-brand-50 text-slate-600" : "border-red-200 bg-red-50 text-red-700",
        className
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
