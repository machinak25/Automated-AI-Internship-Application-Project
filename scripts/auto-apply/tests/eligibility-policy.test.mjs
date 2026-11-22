import test from "node:test";
import assert from "node:assert/strict";

import {
  eligibilityDecision,
} from "../../../supabase/functions/apply/eligibility-policy.ts";

test("eligible applicant may proceed", () => {
  assert.equal(
    eligibilityDecision({ eligibility: "eligible" }).allowed,
    true
  );
});

test("ineligible applicant is blocked", () => {
  assert.equal(
    eligibilityDecision({ eligibility: "ineligible" }).allowed,
    false
  );
});

test("high score cannot override ineligibility", () => {
  assert.equal(
    eligibilityDecision({
      eligibility: "ineligible",
      score: 100,
      coverage: 100,
    }).allowed,
    false
  );
});

test("unresolved eligibility requires review", () => {
  const result = eligibilityDecision({
    eligibility: "needs_review",
    score: 100,
  });

  assert.equal(result.allowed, false);
  assert.equal(result.code, "eligibility_review_required");
});

test("missing matching result blocks application", () => {
  assert.equal(eligibilityDecision(null).allowed, false);
});

test("unrecognized eligibility status blocks application", () => {
  assert.equal(
    eligibilityDecision({ eligibility: "unexpected" }).allowed,
    false
  );
});

import {
  applicationEligibilityDecision,
} from "../../../supabase/functions/apply/eligibility-policy.ts";

test("user-initiated automatic submission requires confirmed eligibility", () => {
  const result = applicationEligibilityDecision(
    { eligibility: "needs_review" },
    "user_initiated"
  );

  assert.equal(result.allowed, false);
  assert.equal(result.code, "eligibility_review_required");
});

test("autopilot cannot continue when review is needed", () => {
  assert.equal(
    applicationEligibilityDecision(
      { eligibility: "needs_review" },
      "autopilot"
    ).allowed,
    false
  );
});

test("neither mode overrides failed eligibility", () => {
  for (const mode of ["user_initiated", "autopilot"]) {
    assert.equal(
      applicationEligibilityDecision(
        { eligibility: "ineligible" },
        mode
      ).allowed,
      false
    );
  }
});

test("neither mode continues after evaluation failure", () => {
  for (const mode of ["user_initiated", "autopilot"]) {
    assert.equal(
      applicationEligibilityDecision(null, mode).allowed,
      false
    );
  }
});
