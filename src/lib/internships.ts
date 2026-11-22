import { supabase } from "./supabase";

export const INTERNSHIP_COLUMNS = "id,provider,board_id,external_id,company,title,location,work_mode,category,opportunity_type,description,source_url,application_url,published_at,application_deadline,first_seen_at,last_verified_at";
export const INTERNSHIP_PAGE_SIZE = 18;
export const INTERNSHIP_CATEGORIES = [
  { value: "engineering", label: "Engineering & technology" },
  { value: "data", label: "Data & analytics" },
  { value: "business", label: "Business & operations" },
  { value: "finance", label: "Finance & accounting" },
  { value: "marketing", label: "Marketing & communications" },
  { value: "design", label: "Design" },
  { value: "research", label: "Research" },
  { value: "other", label: "Other" },
];
export const WORK_MODE_LABELS: Record<string, string> = {
  remote: "Remote", hybrid: "Hybrid", "on-site": "On-site",
};

export type Internship = {
  id: string;
  provider: "greenhouse" | "lever" | "ashby";
  board_id: string;
  external_id: string;
  company: string;
  title: string;
  location: string | null;
  work_mode: string | null;
  category: string;
  opportunity_type: "internship" | "co-op" | "student";
  description: string;
  source_url: string;
  application_url: string;
  published_at: string | null;
  application_deadline: string | null;
  first_seen_at: string;
  last_verified_at: string;
};

export type InternshipFilters = {
  search: string;
  location: string;
  workMode: string;
  /** "" (all), "internship" or "co-op". */
  opportunityType: string;
  category: string;
  sort: string;
  page: number;
  savedOnly: boolean;
};

export function queryInternships(
  filters: InternshipFilters,
  userId: string | null,
  pageSize = INTERNSHIP_PAGE_SIZE
) {
  const columns = filters.savedOnly
    ? `${INTERNSHIP_COLUMNS},saved_internships!inner(user_id)`
    : INTERNSHIP_COLUMNS;
  let query = supabase.from("internships").select(columns, { count: "exact" })
    .eq("is_active", true).eq("is_approved", true);
  if (filters.search.trim()) {
    query = query.textSearch("search_document", filters.search.trim(), { type: "websearch", config: "english" });
  }
  if (filters.location.trim()) {
    const escaped = filters.location.trim().replace(/[\\%_]/g, "\\$&");
    query = query.ilike("location", `%${escaped}%`);
  }
  if (filters.workMode === "unknown") query = query.is("work_mode", null);
  else if (filters.workMode) query = query.eq("work_mode", filters.workMode);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.opportunityType) query = query.eq("opportunity_type", filters.opportunityType);
  if (filters.savedOnly) query = query.eq("saved_internships.user_id", userId ?? "00000000-0000-0000-0000-000000000000");
  if (filters.sort === "deadline") query = query.order("application_deadline", { ascending: true, nullsFirst: false });
  query = query.order("sort_date", { ascending: false }).order("id", { ascending: true });
  return query.range(filters.page * pageSize, (filters.page + 1) * pageSize - 1);
}

export function internshipDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
}

export function employerUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") &&
        !/^\d+(\.\d+){3}$/.test(url.hostname)) return url.href;
  } catch { /* Treat malformed source links as unavailable. */ }
  return null;
}

/**
 * Fetch every filtered listing before personalized ranking.
 * Never silently return incomplete ranking results.
 */
export async function fetchAllFilteredInternships(
  filters: InternshipFilters,
  userId: string | null,
  signal?: AbortSignal
): Promise<Internship[]> {
  const batchSize = 250;
  const maxResults = 10000;
  const results: Internship[] = [];
  const seen = new Set<string>();

  for (let page = 0; ; page++) {
    if (signal?.aborted) {
      throw new Error("Ranking request cancelled.");
    }

    let query = queryInternships(
      { ...filters, sort: "newest", page },
      userId,
      batchSize
    );

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error, count } = await query;

    if (error) {
      throw new Error(error.message);
    }

    if (count === null || count > maxResults) {
      throw new Error(
        "Unable to rank all results. Narrow your filters."
      );
    }

    const rows = (data ?? []) as unknown as Internship[];

    for (const row of rows) {
      if (seen.has(row.id)) {
        throw new Error(
          "Listings changed during ranking. Please retry."
        );
      }

      seen.add(row.id);
      results.push(row);
    }

    if (results.length > maxResults) {
      throw new Error("Too many results to rank.");
    }

    if (rows.length < batchSize || results.length >= count) {
      if (results.length !== count) {
        throw new Error(
          "Incomplete ranking results. Please retry."
        );
      }

      return results;
    }
  }
}
