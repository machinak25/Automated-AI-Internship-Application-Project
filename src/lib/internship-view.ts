import { INTERNSHIP_CATEGORIES, type Internship, type InternshipFilters } from "./internships";

/** Everything the discovery page keeps in the address bar. */
export type DiscoveryState = InternshipFilters & {
  /** Selected listing id (the `job` query parameter), or "". */
  job: string;
};

export const INTERNSHIPS_PATH = "/internships";
export const SAVED_INTERNSHIPS_HREF = `${INTERNSHIPS_PATH}?saved=1`;

export const SEARCH_MAX_LENGTH = 200;
export const LOCATION_MAX_LENGTH = 120;

export const WORK_MODE_OPTIONS = [
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "on-site", label: "On-site" },
  { value: "unknown", label: "Not specified" },
];

export const OPPORTUNITY_TYPE_OPTIONS = [
  { value: "internship", label: "Internships" },
  { value: "co-op", label: "Co-ops" },
];

export const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "best_match", label: "Best match" },
  { value: "deadline", label: "Application deadline" },
];

export const OPPORTUNITY_TYPE_LABELS: Record<Internship["opportunity_type"], string> = {
  internship: "Internship",
  "co-op": "Co-op",
  student: "Student role",
};

export const PROVIDER_LABELS: Record<Internship["provider"], string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
};

export const INTERNSHIP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function categoryLabel(value: string) {
  return INTERNSHIP_CATEGORIES.find((category) => category.value === value)?.label ?? null;
}

function oneOf(options: Array<{ value: string }>, value: string | null, fallback: string) {
  return options.some((option) => option.value === value) ? (value as string) : fallback;
}

type ParamSource = { get(name: string): string | null };

/** Reads the page state from a query string, ignoring anything unrecognised. */
export function parseDiscoveryState(params: ParamSource): DiscoveryState {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  return {
    search: (params.get("q") ?? "").slice(0, SEARCH_MAX_LENGTH),
    location: (params.get("loc") ?? "").slice(0, LOCATION_MAX_LENGTH),
    workMode: oneOf(WORK_MODE_OPTIONS, params.get("mode"), ""),
    opportunityType: oneOf(OPPORTUNITY_TYPE_OPTIONS, params.get("type"), ""),
    category: oneOf(INTERNSHIP_CATEGORIES, params.get("category"), ""),
    sort: oneOf(SORT_OPTIONS, params.get("sort"), "newest"),
    page: Number.isSafeInteger(page) && page > 1 ? page - 1 : 0,
    savedOnly: params.get("saved") === "1",
    job: params.get("job") ?? "",
  };
}

/** The shareable URL for a page state. Defaults are left out to keep links short. */
export function discoveryHref(state: DiscoveryState) {
  const params = new URLSearchParams();
  if (state.search.trim()) params.set("q", state.search);
  if (state.location.trim()) params.set("loc", state.location);
  if (state.workMode) params.set("mode", state.workMode);
  if (state.opportunityType) params.set("type", state.opportunityType);
  if (state.category) params.set("category", state.category);
  if (state.sort !== "newest") params.set("sort", state.sort);
  if (state.savedOnly) params.set("saved", "1");
  if (state.page > 0) params.set("page", String(state.page + 1));
  if (state.job) params.set("job", state.job);
  const query = params.toString();
  return query ? `${INTERNSHIPS_PATH}?${query}` : INTERNSHIPS_PATH;
}

export function hasActiveFilters(state: DiscoveryState) {
  return Boolean(
    state.search.trim() ||
      state.location.trim() ||
      state.workMode ||
      state.opportunityType ||
      state.category ||
      state.savedOnly ||
      state.sort !== "newest"
  );
}
