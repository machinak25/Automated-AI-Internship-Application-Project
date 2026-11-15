import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type CheckboxProps = Omit<ComponentProps<"input">, "type" | "id"> & {
  id: string;
  label: string;
};

export function Checkbox({ id, label, className, ...props }: CheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={cn("inline-flex cursor-pointer items-center gap-2.5 text-[13px] text-slate-700", className)}
    >
      <input
        id={id}
        type="checkbox"
        className="size-4 cursor-pointer rounded border-slate-300 accent-brand-600 outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        {...props}
      />
      {label}
    </label>
  );
}
