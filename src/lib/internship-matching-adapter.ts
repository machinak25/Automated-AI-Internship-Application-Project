export type MatchingListing = {
  title: string;
  description: string | null;
  location: string | null;
  work_mode: string | null;
  category: string;
  opportunity_type: string;
};
import type { MatchingJob } from "./internship-matching.ts";
import { detectInternshipCountry } from "./internship-country.ts";

export function toMatchingJob(
  internship: MatchingListing
): MatchingJob {
  const detection = detectInternshipCountry(
    internship.location
  );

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

    // Only explicit country evidence is accepted.
    // Inferred or ambiguous locations require review.
    countryCode:
      detection.confidence === "explicit"
        ? detection.countryCode
        : null,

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
