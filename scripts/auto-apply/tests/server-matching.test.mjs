import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateSavedMatch,
  evaluateAutomaticApplication,
} from "../../../supabase/functions/apply/matching.ts";

import {
  evaluateInternship,
} from "../../../src/lib/internship-matching.ts";

import {
  toMatchingJob,
} from "../../../src/lib/internship-matching-adapter.ts";

const applicant = {
  profile: null,
  preferences: null,
  questionnaire: null,
  workAuthorizations: [],
};

const listing = {
  title: "Software Engineering Intern",
  description: "Must be currently enrolled.",
  location: "Irvine, California",
  work_mode: "on-site",
  category: "engineering",
  opportunity_type: "internship",
};

test("server and shared engine return identical results", () => {
  assert.deepEqual(
    evaluateSavedMatch(applicant, listing),
    evaluateInternship({
      ...applicant,
      job: toMatchingJob(listing),
    })
  );
});

test("missing applicant information requires review", () => {
  const result = evaluateAutomaticApplication(
    applicant,
    listing
  );

  assert.equal(result.allowed, false);
  assert.equal(result.code, "eligibility_review_required");
});

test("unconfirmed employment country blocks automation", () => {
  const match = evaluateSavedMatch(applicant, listing);

  assert.ok(
    match.hardChecks.some(
      check =>
        check.id === "job_country" &&
        check.status === "unknown"
    )
  );

  assert.equal(
    evaluateAutomaticApplication(applicant, listing).allowed,
    false
  );
});

test("explicit enrollment mismatch blocks application", () => {
  const student = {
    ...applicant,
    questionnaire: {
      authorized_to_work_us: true,
      requires_sponsorship: false,
      currently_enrolled: false,
      available_full_term: true,
      hours_per_week: 40,
      declined_questions: [],
      technical_skills: null,
      programming_languages: null,
      software_tools: null,
    },
  };

  const result = evaluateAutomaticApplication(
    student,
    listing
  );

  assert.equal(result.allowed, false);
  assert.equal(result.code, "eligibility_ineligible");
});

test("evaluation errors fail closed", () => {
  const result = evaluateAutomaticApplication(
    null,
    listing
  );

  assert.equal(result.allowed, false);
  assert.equal(result.code, "eligibility_unavailable");
});
