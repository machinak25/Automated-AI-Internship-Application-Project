import {
  evaluateInternship,
  type InternshipMatchingInput,
  type MatchResult,
} from "../../../src/lib/internship-matching.ts";

import {
  toMatchingJob,
  type MatchingListing,
} from "../../../src/lib/internship-matching-adapter.ts";

import {
  eligibilityDecision,
  applicationEligibilityDecision,
  type ApplicationMode,
  type EligibilityDecision,
} from "./eligibility-policy.ts";

type ApplicantMatchingData = Pick<
  InternshipMatchingInput,
  "profile" |
  "preferences" |
  "questionnaire" |
  "workAuthorizations"
>;

export function evaluateSavedMatch(
  applicant: ApplicantMatchingData,
  listing: MatchingListing
): MatchResult {
  return evaluateInternship({
    profile: applicant.profile,
    preferences: applicant.preferences,
    questionnaire: applicant.questionnaire,
    workAuthorizations: applicant.workAuthorizations,
    job: toMatchingJob(listing),
  });
}

export function evaluateAutomaticApplication(
  applicant: ApplicantMatchingData,
  listing: MatchingListing
): EligibilityDecision {
  try {
    const match = evaluateSavedMatch(
      applicant,
      listing
    );

    return eligibilityDecision(match);
  } catch {
    return eligibilityDecision(null);
  }
}

export function evaluateApplicationEligibility(
  applicant: ApplicantMatchingData,
  listing: MatchingListing,
  mode: ApplicationMode
): EligibilityDecision {
  try {
    const match = evaluateSavedMatch(
      applicant,
      listing
    );

    return applicationEligibilityDecision(
      match,
      mode
    );
  } catch {
    return eligibilityDecision(null);
  }
}
