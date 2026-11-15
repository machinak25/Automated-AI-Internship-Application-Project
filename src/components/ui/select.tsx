import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import type { Option } from "@/lib/options";
import { FieldShell, describedBy, inputStyles } from "./field";

type SelectProps = Omit<ComponentProps<"select">, "id" | "children"> & {
  id: string;
  label: string;
  options: Option[];
  placeholder?: string;
  error?: string;
  hint?: string;
  optional?: boolean;
};

export function Select({
  id,
  label,
  options,
  placeholder = "Select…",
  error,
  hint,
  optional,
  className,
  ...props
}: SelectProps) {
  return (
    <FieldShell
      id={id}
      label={label}
      error={error}
      hint={hint}
      optional={optional}
      className={className}
    >
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={inputStyles({ error: Boolean(error), className: "h-11 appearance-none pr-9" })}
        {...props}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
      />
    </FieldShell>
  );
}
