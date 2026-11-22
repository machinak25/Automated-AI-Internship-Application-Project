export type MatchingListing = {
  title: string;
  description: string | null;
  location: string | null;
  work_mode: string | null;
  category: string;
  opportunity_type: string;
};
import type { MatchingJob } from "./internship-matching.ts";

export function toMatchingJob(
  internship: MatchingListing
): MatchingJob {
  const workMode =
    internship.work_mode === "on-site"
      ? "on_site"
      : internship.work_mode === "remote" ||
          internship.work_mode === "hybrid"
        ? internship.work_mode
        : null;

  const directlyMappedCategories = [
    "data",
    "business",
    "finance",
    "marketing",
  ];

  const categories =
    directlyMappedCategories.includes(internship.category)
      ? [internship.category]
      : [];

  return {
    title: internship.title,
    description: internship.description ?? "",
    location: internship.location,

    // Employment country is not a structured field.
    // Do not infer authorization jurisdiction.
    countryCode: null,

    workMode,

    opportunityType:
      internship.opportunity_type === "internship"
        ? "internship"
        : null,

    // These fields are not yet provided by the database.
    term: null,
    categories,
    skills: [],
  };
}
