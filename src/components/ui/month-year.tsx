import { MONTHS } from "@/lib/options";
import { ChevronDown } from "lucide-react";
import { inputStyles } from "./field";

type MonthYearProps = {
  id: string;
  label: string;
  month: string;
  year: string;
  onChange: (value: { month: string; year: string }) => void;
  error?: string;
  optional?: boolean;
  disabled?: boolean;
  yearPlaceholder?: string;
  className?: string;
};

/** A month dropdown plus a year box, used for start/end dates and graduation. */
export function MonthYear({
  id,
  label,
  month,
  year,
  onChange,
  error,
  optional,
  disabled,
  yearPlaceholder = "Year",
  className,
}: MonthYearProps) {
  return (
    <fieldset id={id} className={className} disabled={disabled}>
      <div className="flex items-baseline justify-between gap-3">
        <legend className="text-[13px] font-medium text-navy-900">{label}</legend>
        {optional && <span className="shrink-0 text-[12px] text-slate-400">Optional</span>}
      </div>
      <div className="mt-1.5 grid grid-cols-[1.4fr_1fr] gap-2">
        <div className="relative">
          <select
            aria-label={`${label} month`}
            value={month}
            onChange={(e) => onChange({ month: e.target.value, year })}
            className={inputStyles({ error: Boolean(error), className: "h-10 appearance-none pr-9" })}
          >
            <option value="">Month</option>
            {MONTHS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
        </div>
        <input
          aria-label={`${label} year`}
          type="number"
          inputMode="numeric"
          placeholder={yearPlaceholder}
          value={year}
          onChange={(e) => onChange({ month, year: e.target.value })}
          className={inputStyles({ error: Boolean(error), className: "h-10" })}
        />
      </div>
      {error && <p className="mt-1.5 text-[13px] text-red-600">{error}</p>}
    </fieldset>
  );
}
