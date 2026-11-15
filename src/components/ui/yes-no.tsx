import { cn } from "@/lib/utils";

type YesNoProps = {
  id?: string;
  label: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  /** When provided, a third "Prefer not to answer" option is shown. */
  onDecline?: () => void;
  declined?: boolean;
  hint?: string;
  error?: string;
  optional?: boolean;
  yesLabel?: string;
  noLabel?: string;
  className?: string;
};

/** A segmented control for yes/no questions, optionally with "Prefer not to answer". */
export function YesNo({
  id,
  label,
  value,
  onChange,
  onDecline,
  declined = false,
  hint,
  error,
  optional,
  yesLabel = "Yes",
  noLabel = "No",
  className,
}: YesNoProps) {
  const options: Array<{ key: string; label: string; selected: boolean; select: () => void }> = [
    { key: "yes", label: yesLabel, selected: !declined && value === true, select: () => onChange(true) },
    { key: "no", label: noLabel, selected: !declined && value === false, select: () => onChange(false) },
  ];
  if (onDecline) {
    options.push({
      key: "declined",
      label: "Prefer not to answer",
      selected: declined,
      select: onDecline,
    });
  }

  return (
    <div id={id} className={cn("scroll-mt-24", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold text-navy-900">{label}</p>
        {optional && <span className="shrink-0 text-[12px] text-slate-400">Optional</span>}
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn(
          "mt-2 inline-grid w-full gap-1 rounded-2xl border p-1",
          onDecline ? "max-w-md grid-cols-[1fr_1fr_1.6fr]" : "max-w-xs grid-cols-2",
          error ? "border-red-300" : "border-slate-200 bg-white"
        )}
      >
        {options.map((option) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={option.selected}
            onClick={option.select}
            className={cn(
              "min-h-10 rounded-xl px-2 py-1 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-500/40",
              option.selected
                ? "bg-navy-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-navy-900"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="mt-1.5 text-[13px] text-red-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-[13px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}
