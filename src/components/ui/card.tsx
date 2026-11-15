import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type CardProps = ComponentProps<"div"> & { tone?: "default" | "sage" };

export function Card({ className, tone = "default", ...props }: CardProps) {
  return (
    <div
      className={cn(
        "rounded-3xl border shadow-[0_3px_16px_-10px_rgb(36_59_43/0.14)]",
        tone === "sage" ? "border-[#dce5cc] bg-[#eef3e3]" : "border-slate-200 bg-white",
        className
      )}
      {...props}
    />
  );
}
