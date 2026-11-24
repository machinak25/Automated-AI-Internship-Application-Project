import test from "node:test";
import assert from "node:assert/strict";

import {
  selectAutomaticInternships,
} from "../../../supabase/functions/apply/automatic-selection.ts";

const applicant = {
  profile: null,
  preferences: null,
  questionnaire: null,
  workAuthorizations: [],
};

const now = Date.parse("2026-11-23T12:00:00Z");

const job = {
  id: "job-1",
  title: "Software Engineering Intern",
  description: "Must be currently enrolled.",
  location: "Irvine, California",
  work_mode: "on-site",
  category: "engineering",
  opportunity_type: "internship",
  is_active: true,
  is_approved: true,
  application_deadline: null,
};

test("invalid daily limits are rejected", () => {
  for (const limit of [-1, 0, 11, 1.5, NaN, Infinity]) {
    assert.deepEqual(
      selectAutomaticInternships(
        applicant, [job], new Set(), limit, now
      ),
      []
    );
  }
});

test("unknown eligibility blocks automatic selection", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      applicant, [job], new Set(), 3, now
    ),
    []
  );
});

test("matching errors fail closed", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      null, [job], new Set(), 3, now
    ),
    []
  );
});

test("empty candidate list returns no applications", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      applicant, [], new Set(), 3, now
    ),
    []
  );
});

const eligibleApplicant = {
  profile: {
    graduation_year: 2028,
    target_roles: "Software Engineering",
    fields_of_interest: null,
    fields_of_interest_other: null,
    work_modes: null,
    preferred_locations: null,
    opportunity_types: ["internship"],
    availability: null,
  },
  preferences: null,
  questionnaire: {
    authorized_to_work_us: true,
    requires_sponsorship: false,
    currently_enrolled: true,
    available_full_term: true,
    hours_per_week: 40,
    declined_questions: [],
    technical_skills: "Python",
    programming_languages: "Python",
    software_tools: null,
  },
  workAuthorizations: [],
};

const eligibleJob = {
  ...job,
  location: "Irvine, California, United States",
  description: [
    "Must be legally authorized to work in the United States.",
    "Visa sponsorship is not available.",
    "Must be currently enrolled.",
    "Must be available for the full internship term.",
    "Must graduate between 2027 and 2029.",
    "Must work 40 hours per week.",
  ].join("\n"),
};

test("eligible internship is selected", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      eligibleApplicant, [eligibleJob], new Set(), 3, now
    ),
    [eligibleJob]
  );
});

test("previously applied internships are excluded", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      eligibleApplicant,
      [eligibleJob],
      new Set([eligibleJob.id]),
      3,
      now
    ),
    []
  );
});

test("expired and inactive internships are excluded", () => {
  const candidates = [
    { ...eligibleJob, application_deadline: "2026-11-22" },
    { ...eligibleJob, id: "inactive", is_active: false },
    { ...eligibleJob, id: "unapproved", is_approved: false },
  ];

  assert.deepEqual(
    selectAutomaticInternships(
      eligibleApplicant, candidates, new Set(), 3, now
    ),
    []
  );
});

test("duplicate internships are selected only once", () => {
  assert.deepEqual(
    selectAutomaticInternships(
      eligibleApplicant,
      [eligibleJob, eligibleJob],
      new Set(),
      3,
      now
    ),
    [eligibleJob]
  );
});

test("automatic selection respects remaining daily limit", () => {
  const candidates = Array.from(
    { length: 5 },
    (_, i) => ({ ...eligibleJob, id: `eligible-${i}` })
  );

  assert.equal(
    selectAutomaticInternships(
      eligibleApplicant, candidates, new Set(), 2, now
    ).length,
    2
  );
});

test("stronger preference matches are prioritized", () => {
  const weaker = {
    ...eligibleJob,
    id: "weaker",
    title: "Accounting Intern",
  };

  const stronger = {
    ...eligibleJob,
    id: "stronger",
  };

  const selected = selectAutomaticInternships(
    eligibleApplicant,
    [weaker, stronger],
    new Set(),
    1,
    now
  );

  assert.equal(selected[0]?.id, "stronger");
});
