"use client";

import type { ReactNode } from "react";
import { ArrowUpDown, Bookmark, ChevronDown, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import { INTERNSHIP_CATEGORIES } from "@/lib/internships";
import {
  LOCATION_MAX_LENGTH,
  SEARCH_MAX_LENGTH,
  SORT_OPTIONS,
  OPPORTUNITY_TYPE_OPTIONS,
  WORK_MODE_OPTIONS,
  type DiscoveryState,
} from "@/lib/internship-view";
import { cn } from "@/lib/utils";

const chip =
  "relative inline-flex h-8 max-w-full shrink-0 items-center gap-2 rounded-lg border px-2.5 text-[12px] font-medium outline-none transition-colors duration-150";
const chipIdle = "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50";
const chipActive = "border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-500";

type Option = { value: string; label: string };

/** A pill that opens the platform's own menu, so it works with any keyboard or screen reader. */
function FilterSelect({
  label,
  value,
  options,
  placeholder,
  icon,
  onChange,
}: {
  /** Accessible name, e.g. "Work arrangement". */
  label: string;
  value: string;
  options: Option[];
  /** Shown when nothing is selected; omit for menus that always have a value. */
  placeholder?: string;
  icon?: ReactNode;
  onChange: (value: string) => void;
}) {
  const selected = options.find((option) => option.value === value);
  const active = Boolean(placeholder && selected);

  return (
    <span
      className={cn(
        chip,
        active ? chipActive : chipIdle,
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40"
      )}
    >
      {icon}
      <span aria-hidden="true" className="max-w-[200px] truncate">{selected?.label ?? placeholder}</span>
      <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}

function TextFilter({
  id,
  label,
  placeholder,
  value,
  maxLength,
  icon,
  className,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  maxLength: number;
  icon: ReactNode;
  className?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400 [&_svg]:size-4">
        {icon}
      </span>
      <input
        id={id}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="block h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-9 text-[13px] text-navy-900 shadow-xs outline-none transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:ring-3 focus:ring-brand-500/10 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange("")}
          className="absolute inset-y-0 right-1.5 my-auto flex size-6 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

type FilterToolbarProps = {
  /** Takes the toolbar out of the tab order while a full-screen panel covers it. */
  inert?: boolean;
  state: DiscoveryState;
  searchText: string;
  locationText: string;
  filtered: boolean;
  onSearchText: (value: string) => void;
  onLocationText: (value: string) => void;
  onChange: (change: Partial<DiscoveryState>) => void;
  onClear: () => void;
};

export function FilterToolbar({
  inert = false,
  state,
  searchText,
  locationText,
  filtered,
  onSearchText,
  onLocationText,
  onChange,
  onClear,
}: FilterToolbarProps) {
  return (
    <div
      inert={inert}
      className="shrink-0 border-b border-slate-200 bg-white"
    >
      <div className="mx-auto w-full max-w-[1600px] px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex items-center justify-between gap-5">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.035em] text-navy-900">Explore internships</h1>
            <p className="mt-1.5 text-[12px] leading-5 text-slate-500">Find internships and co-ops from employer career boards.</p>
          </div>
        </div>
          <form
            role="search"
            aria-label="Search internships"
            onSubmit={(event) => event.preventDefault()}
            className="mt-4 flex min-w-0 flex-col gap-2 sm:flex-row"
          >
            <TextFilter
              id="internship-search"
              label="Search"
              placeholder="Search by title, company, or keyword"
              value={searchText}
              maxLength={SEARCH_MAX_LENGTH}
              icon={<Search aria-hidden="true" />}
              className="sm:flex-[2]"
              onChange={onSearchText}
            />
            <TextFilter
              id="internship-location"
              label="Location"
              placeholder="City, state, or country"
              value={locationText}
              maxLength={LOCATION_MAX_LENGTH}
              icon={<MapPin aria-hidden="true" />}
              className="sm:flex-1"
              onChange={onLocationText}
            />
          </form>
        <div
          role="group"
          aria-label="Filters"
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <span className="mr-1 hidden items-center gap-2 text-[12px] font-medium text-slate-400 sm:inline-flex"><SlidersHorizontal className="size-3.5" aria-hidden="true" />Filter by</span>
          <FilterSelect
            label="Work arrangement"
            placeholder="Work arrangement"
            value={state.workMode}
            options={WORK_MODE_OPTIONS}
            onChange={(workMode) => onChange({ workMode })}
          />
          <FilterSelect
            label="Opportunity type"
            placeholder="Internship or co-op"
            value={state.opportunityType}
            options={OPPORTUNITY_TYPE_OPTIONS}
            onChange={(opportunityType) => onChange({ opportunityType })}
          />
          <FilterSelect
            label="Category"
            placeholder="Category"
            value={state.category}
            options={INTERNSHIP_CATEGORIES}
            onChange={(category) => onChange({ category })}
          />
          <FilterSelect
            label="Sort by"
            value={state.sort}
            options={SORT_OPTIONS}
            icon={<ArrowUpDown className="size-3.5 opacity-60" aria-hidden="true" />}
            onChange={(sort) => onChange({ sort })}
          />
          <button
            type="button"
            aria-pressed={state.savedOnly}
            onClick={() => onChange({ savedOnly: !state.savedOnly })}
            className={cn(
              chip,
              state.savedOnly ? chipActive : chipIdle,
              "focus-visible:ring-2 focus-visible:ring-brand-500/40"
            )}
          >
            <Bookmark
              className={cn("size-3.5", state.savedOnly ? "fill-current" : "opacity-60")}
              aria-hidden="true"
            />
            Saved only
          </button>
          {filtered && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-slate-500 outline-none transition-colors hover:bg-slate-100 hover:text-navy-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <X className="size-3.5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
