import type { ComponentProps } from "react";
import { FieldShell, describedBy, inputStyles } from "./field";

type TextareaProps = Omit<ComponentProps<"textarea">, "id"> & {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
};

export function Textarea({
  id,
  label,
  error,
  hint,
  optional,
  className,
  rows = 3,
  ...props
}: TextareaProps) {
  return (
    <FieldShell
      id={id}
      label={label}
      error={error}
      hint={hint}
      optional={optional}
      className={className}
    >
      <textarea
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={inputStyles({
          error: Boolean(error),
          className: "min-h-10 resize-y py-2.5 leading-6",
        })}
        {...props}
      />
    </FieldShell>
  );
}
