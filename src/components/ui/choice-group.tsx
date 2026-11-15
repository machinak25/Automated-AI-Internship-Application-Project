import { Check } from "lucide-react";
import type { Option } from "@/lib/options";
import { cn } from "@/lib/utils";

type ChoiceGroupProps = {
  id?: string;
  label: string;
  options: Option[];
  value: string[];
  onChange: (value: string[]) => void;
  hint?: string;
  error?: string;
  optional?: boolean;
  /** Show option descriptions in a card layout instead of compact chips. */
  cards?: boolean;
  className?: string;
};

/** Multi-select presented as toggle buttons. */
export function ChoiceGroup({
  id,
  label,
  options,
  value,
  onChange,
  hint,
  error,
  optional,
  cards = false,
  className,
}: ChoiceGroupProps) {
  function toggle(option: string) {
    onChange(
      value.includes(option) ? value.filter((v) => v !== option) : [...value, option]
    );
  }

  return (
    <fieldset id={id} className={cn("scroll-mt-24", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <legend className="text-[13px] font-semibold text-navy-900">{label}</legend>
        {optional && <span className="shrink-0 text-[12px] text-slate-400">Optional</span>}
      </div>
      {hint && !error && <p className="mt-1 text-[13px] text-slate-500">{hint}</p>}
      <div
        className={cn(
          "mt-2",
          cards ? "grid gap-2.5 sm:grid-cols-2" : "flex flex-wrap gap-2"
        )}
      >
        {options.map((option) => {
          const selected = value.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(option.value)}
              className={cn(
                "group rounded-2xl border text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
                cards
                  ? "flex items-start gap-3 p-4"
                  : "inline-flex min-h-10 items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium",
                selected
                  ? "border-brand-500 bg-brand-50 text-navy-900"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-navy-900"
              )}
            >
              {cards ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded border transition-colors",
                    selected
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white"
                  )}
                >
                  {selected && <Check className="size-3" strokeWidth={3} />}
                </span>
              ) : (
                selected && (
                  <Check className="size-3.5 shrink-0 text-brand-600" strokeWidth={3} aria-hidden="true" />
                )
              )}
              <span className="min-w-0">
                <span className={cn("block", cards && "text-sm font-semibold")}>
                  {option.label}
                </span>
                {cards && option.description && (
                  <span className="mt-0.5 block text-[13px] leading-5 text-slate-500">
                    {option.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {error && <p className="mt-1.5 text-[13px] text-red-600">{error}</p>}
    </fieldset>
  );
}
