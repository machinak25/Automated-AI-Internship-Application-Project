import { evaluateSavedMatch } from "./matching.ts";
import { rankInternships } from "../../../src/lib/internship-ranking.ts";
import type { MatchingListing } from "../../../src/lib/internship-matching-adapter.ts";

type Applicant = Parameters<typeof evaluateSavedMatch>[0];

type Candidate = MatchingListing & {
  id: string;
  is_active: boolean;
  is_approved: boolean;
  application_deadline: string | null;
};

export function selectAutomaticInternships<T extends Candidate>(
  applicant: Applicant,
  candidates: T[],
  previouslyApplied: ReadonlySet<string>,
  remainingLimit: number,
  now = Date.now()
): T[] {
  if (!Number.isInteger(remainingLimit) ||
      remainingLimit <= 0 ||
      remainingLimit > 10) return [];

  const seen = new Set<string>();

  const eligible = candidates.flatMap(job => {
    if (!job.is_active || !job.is_approved ||
        job.opportunity_type !== "internship" ||
        previouslyApplied.has(job.id) ||
        seen.has(job.id)) return [];

    if (job.application_deadline !== null) {
      const deadline = Date.parse(job.application_deadline);
      if (!Number.isFinite(deadline) ||
          deadline <= now) return [];
    }

    seen.add(job.id);

    try {
      const match = evaluateSavedMatch(applicant, job);

      if (match.eligibility !== "eligible" ||
          match.score === null ||
          !Number.isFinite(match.score) ||
          !Number.isFinite(match.coverage) ||
          match.score <= 0 ||
          match.coverage <= 0) return [];

      return [{ job, match }];
    } catch {
      return [];
    }
  });

  return rankInternships(eligible, entry => entry.match)
    .slice(0, remainingLimit)
    .map(entry => entry.job);
}
