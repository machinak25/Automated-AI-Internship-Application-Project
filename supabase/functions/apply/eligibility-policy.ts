export type EligibilityDecision = {
  allowed: boolean;
  code:
    | "eligible"
    | "eligibility_ineligible"
    | "eligibility_review_required"
    | "eligibility_unavailable";
  message: string;
};

export function eligibilityDecision(
  match: { eligibility: string } | null
): EligibilityDecision {
  if (!match) {
    return {
      allowed: false,
      code: "eligibility_unavailable",
      message:
        "Eligibility could not be verified. Automatic application is paused.",
    };
  }

  switch (match.eligibility) {
    case "eligible":
      return {
        allowed: true,
        code: "eligible",
        message: "Eligibility checks passed.",
      };

    case "ineligible":
      return {
        allowed: false,
        code: "eligibility_ineligible",
        message:
          "A mandatory eligibility requirement was not satisfied.",
      };

    case "needs_review":
      return {
        allowed: false,
        code: "eligibility_review_required",
        message:
          "Eligibility requirements need confirmation before automatic application.",
      };

    default:
      return {
        allowed: false,
        code: "eligibility_unavailable",
        message: "Eligibility could not be verified.",
      };
  }
}

export type ApplicationMode =
  | "user_initiated"
  | "autopilot";

export function applicationEligibilityDecision(
  match: { eligibility: string } | null,
  mode: ApplicationMode
): EligibilityDecision {
  // Both modes use automated submission.
  // Unknown mandatory eligibility must be resolved first.
  if (mode !== "user_initiated" && mode !== "autopilot") {
    return eligibilityDecision(null);
  }

  return eligibilityDecision(match);
}
