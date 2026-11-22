
import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateEligibility,
  scorePreferences,
  evaluateMatch,
  checkSponsorship,
  checkGraduation,
  checkWorkingHours,
  buildStudentEligibility,
  extractEmployerRequirements,
  evaluateInternship,
} from "../../../src/lib/internship-matching.ts";

const hardCheck = (status) => ({
  id: "test_requirement",
  status,
  reason: "Test requirement",
});

const preference = (status, weight = 10) => ({
  id: "test_preference",
  status,
  weight,
  reason: "Test preference",
});

const questionnaire = {
  authorized_to_work_us: true,
  requires_sponsorship: false,
  currently_enrolled: true,
  available_full_term: true,
  hours_per_week: 40,
  declined_questions: [],
  technical_skills: "Python, JavaScript",
  programming_languages: "Python",
  software_tools: null,
};

const job = {
  title: "Software Engineering Intern",
  description: "",
  countryCode: "US",
  location: "California",
  workMode: "hybrid",
  opportunityType: "internship",
  term: "summer_2027",
  categories: ["software"],
  skills: ["Python"],
};

test("01 - All mandatory checks pass", () => {
  assert.equal(
    evaluateEligibility([
      hardCheck("pass"),
      hardCheck("pass"),
    ]),
    "eligible"
  );
});

test("02 - Failed requirement blocks eligibility", () => {
  assert.equal(
    evaluateEligibility([
      hardCheck("pass"),
      hardCheck("fail"),
    ]),
    "ineligible"
  );
});

test("03 - Unknown requirement needs review", () => {
  assert.equal(
    evaluateEligibility([
      hardCheck("pass"),
      hardCheck("unknown"),
    ]),
    "needs_review"
  );
});

test("04 - Empty eligibility checks need review", () => {
  assert.equal(
    evaluateEligibility([]),
    "needs_review"
  );
});

test("05 - Sponsorship incompatibility fails", () => {
  assert.equal(
    checkSponsorship(true, false).status,
    "fail"
  );
});

test("06 - Missing sponsorship information is unknown", () => {
  assert.equal(
    checkSponsorship(true, null).status,
    "unknown"
  );
});

test("07 - Available sponsorship passes", () => {
  assert.equal(
    checkSponsorship(true, true).status,
    "pass"
  );
});

test("08 - Graduation inside required window passes", () => {
  assert.equal(
    checkGraduation(2028, 2027, 2029).status,
    "pass"
  );
});

test("09 - Graduation outside required window fails", () => {
  assert.equal(
    checkGraduation(2030, 2027, 2029).status,
    "fail"
  );
});

test("10 - Insufficient weekly hours fails", () => {
  assert.equal(
    checkWorkingHours(20, 40).status,
    "fail"
  );
});

test("11 - Weighted preference scoring", () => {
  const result = scorePreferences([
    preference("match", 30),
    preference("mismatch", 10),
  ]);

  assert.equal(result.score, 75);
  assert.equal(result.coverage, 100);
});

test("12 - Unknown preferences reduce coverage", () => {
  const result = scorePreferences([
    preference("match", 50),
    preference("unknown", 50),
  ]);

  assert.equal(result.score, 100);
  assert.equal(result.coverage, 50);
});

test("13 - All unknown preferences produce no score", () => {
  const result = scorePreferences([
    preference("unknown"),
  ]);

  assert.equal(result.score, null);
  assert.equal(result.coverage, 0);
});

test("14 - Perfect preference score cannot override failure", () => {
  const result = evaluateMatch(
    [hardCheck("fail")],
    [preference("match", 100)]
  );

  assert.equal(result.score, 100);
  assert.equal(result.eligibility, "ineligible");
  assert.equal(result.canAutoApply, false);
});

test("15 - Explicit employer requirements are extracted", () => {
  const result = extractEmployerRequirements(
    "Visa sponsorship is not available.\n" +
    "Must be currently enrolled.\n" +
    "Must graduate between 2027 and 2029.\n" +
    "Must work 40 hours per week."
  );

  assert.equal(
    result.requirements.sponsorshipAvailable,
    false
  );

  assert.equal(
    result.requirements.enrollmentRequired,
    true
  );

  assert.equal(
    result.requirements.minimumGraduationYear,
    2027
  );

  assert.equal(
    result.requirements.maximumGraduationYear,
    2029
  );

  assert.equal(
    result.requirements.minimumHoursPerWeek,
    40
  );

  assert.equal(
    result.evidence.sponsorship,
    "Visa sponsorship is not available."
  );
});

test("16 - Conflicting sponsorship statements stay unknown", () => {
  const result = extractEmployerRequirements(
    "Visa sponsorship is not available.\n" +
    "Visa sponsorship is available."
  );

  assert.equal(
    result.requirements.sponsorshipAvailable,
    null
  );
});

test("17 - Preferred enrollment is not mandatory", () => {
  const result = extractEmployerRequirements(
    "Currently enrolled students preferred."
  );

  assert.equal(
    result.requirements.enrollmentRequired,
    null
  );
});

test("18 - Declined student answers remain unknown", () => {
  const result = buildStudentEligibility(
    {
      ...questionnaire,
      declined_questions: [
        "authorized_to_work_us",
        "requires_sponsorship",
        "hours_per_week",
      ],
    },
    [],
    "US"
  );

  assert.equal(result.authorizedToWork, null);
  assert.equal(result.requiresSponsorship, null);
  assert.equal(result.hoursPerWeek, null);
});

test("19 - US authorization does not transfer to Canada", () => {
  const result = buildStudentEligibility(
    questionnaire,
    [],
    "CA"
  );

  assert.equal(result.authorizedToWork, null);
  assert.equal(result.requiresSponsorship, null);
});

test("20 - Combined evaluator detects sponsorship incompatibility", () => {
  const result = evaluateInternship({
    profile: null,
    preferences: null,
    questionnaire: {
      ...questionnaire,
      requires_sponsorship: true,
    },
    workAuthorizations: [],
    job: {
      ...job,
      description: "Visa sponsorship is not available.",
    },
  });

  assert.equal(result.eligibility, "ineligible");
  assert.equal(result.canAutoApply, false);

  const sponsorship = result.hardChecks.find(
    check => check.id === "sponsorship"
  );

  assert.equal(sponsorship.status, "fail");

  assert.equal(
    sponsorship.evidence,
    "Visa sponsorship is not available."
  );
});
