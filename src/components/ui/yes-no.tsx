import { cn } from "@/lib/utils";

type YesNoProps = {
  id?: string;
  label: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  hint?: string;
  error?: string;
  optional?: boolean;
  yesLabel?: string;
  noLabel?: string;
  className?: string;
};

/** A two-option segmented control for boolean questions. */
export function YesNo({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  optional,
  yesLabel = "Yes",
  noLabel = "No",
  className,
}: YesNoProps) {
  const options: Array<{ value: boolean; label: string }> = [
    { value: true, label: yesLabel },
    { value: false, label: noLabel },
  ];

  return (
    <div id={id} className={cn("scroll-mt-24", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-medium text-navy-900">{label}</p>
        {optional && <span className="text-[12px] text-slate-400">Optional</span>}
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "mt-2 grid w-full max-w-xs grid-cols-2 rounded-lg border p-1",
          error ? "border-red-300" : "border-slate-200 bg-white"
        )}
      >
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                "h-8 rounded-md text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
                selected
                  ? "bg-navy-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-navy-900"
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {error ? (
        <p className="mt-1.5 text-[13px] text-red-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-[13px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}
