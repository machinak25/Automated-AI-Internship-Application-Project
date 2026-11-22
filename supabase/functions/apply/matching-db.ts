import type { SupabaseClient } from "@supabase/supabase-js";

import {
  loadApplicant,
} from "../../../scripts/auto-apply/applicant.mjs";

import {
  evaluateApplicationEligibility,
} from "./matching.ts";

import {
  eligibilityDecision,
  type ApplicationMode,
  type EligibilityDecision,
} from "./eligibility-policy.ts";

import type {
  MatchingListing,
} from "../../../src/lib/internship-matching-adapter.ts";

export async function checkSavedEligibility(
  admin: SupabaseClient,
  userId: string,
  listing: MatchingListing,
  mode: ApplicationMode
): Promise<EligibilityDecision> {
  try {
    const applicant = await loadApplicant(admin, userId);

    if (!applicant.profile ||
        applicant.profile.user_id !== userId) {
      return eligibilityDecision(null);
    }

    return evaluateApplicationEligibility(
      {
        profile: applicant.profile,
        questionnaire: applicant.questionnaire,
        preferences: applicant.preferences,
        workAuthorizations: applicant.workAuthorizations,
      },
      listing,
      mode
    );
  } catch {
    return eligibilityDecision(null);
  }
}
