import type { MatchResult } from "./internship-matching.ts";

const ELIGIBILITY_ORDER = {
  eligible: 0,
  needs_review: 1,
  ineligible: 2,
} as const;

export function rankingScore(
  match: MatchResult | null
): number {
  if (!match || match.score === null) return -1;

  return match.score * (match.coverage / 100);
}

export function compareMatches(
  a: MatchResult | null,
  b: MatchResult | null
): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const eligibilityDifference =
    ELIGIBILITY_ORDER[a.eligibility] -
    ELIGIBILITY_ORDER[b.eligibility];

  if (eligibilityDifference !== 0) {
    return eligibilityDifference;
  }

  const scoreDifference =
    rankingScore(b) - rankingScore(a);

  if (scoreDifference !== 0) {
    return scoreDifference;
  }

  return b.coverage - a.coverage;
}

export function rankInternships<T>(
  jobs: T[],
  getMatch: (job: T) => MatchResult | null
): T[] {
  return jobs
    .map((job, index) => ({
      job,
      index,
      match: getMatch(job),
    }))
    .sort((a, b) =>
      compareMatches(a.match, b.match) ||
      a.index - b.index
    )
    .map(entry => entry.job);
}
