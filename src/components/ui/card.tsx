import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type CardProps = ComponentProps<"div"> & { tone?: "default" | "sage" };

export function Card({ className, tone = "default", ...props }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-xl border shadow-xs",
        tone === "sage" ? "border-brand-200/70 bg-brand-50/40" : "border-slate-200 bg-white",
        className
      )}
      {...props}
    />
  );
}
