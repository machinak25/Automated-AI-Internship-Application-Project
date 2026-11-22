
export type EligibilityStatus =
  | "eligible"
  | "needs_review"
  | "ineligible";

export type HardCheck = {
  id: string;
  status: "pass" | "fail" | "unknown";
  reason: string;
  evidence?: string;
};

export type PreferenceCheck = {
  id: string;
  status: "match" | "mismatch" | "unknown";
  weight: number;
  reason: string;
  evidence?: string;
};

export type MatchResult = {
  eligibility: EligibilityStatus;
  score: number | null;
  coverage: number;
  hardChecks: HardCheck[];
  preferenceChecks: PreferenceCheck[];
  strengths: string[];
  concerns: string[];
  canAutoApply: boolean;
};

export function evaluateEligibility(
  checks: HardCheck[]
): EligibilityStatus {
  if (checks.some(check => check.status === "fail")) {
    return "ineligible";
  }

  if (
    checks.length === 0 ||
    checks.some(check => check.status === "unknown")
  ) {
    return "needs_review";
  }

  return "eligible";
}

export function scorePreferences(
  checks: PreferenceCheck[]
) {
  let totalWeight = 0;
  let knownWeight = 0;
  let matchedWeight = 0;

  for (const check of checks) {
    if (
      !Number.isFinite(check.weight) ||
      check.weight <= 0
    ) {
      continue;
    }

    totalWeight += check.weight;

    if (check.status === "unknown") {
      continue;
    }

    knownWeight += check.weight;

    if (check.status === "match") {
      matchedWeight += check.weight;
    }
  }

  return {
    score: knownWeight > 0
      ? Math.round((matchedWeight / knownWeight) * 100)
      : null,

    coverage: totalWeight > 0
      ? Math.round((knownWeight / totalWeight) * 100)
      : 0,
  };
}

export function evaluateMatch(
  hardChecks: HardCheck[],
  preferenceChecks: PreferenceCheck[]
): MatchResult {
  const eligibility = evaluateEligibility(hardChecks);
  const { score, coverage } =
    scorePreferences(preferenceChecks);

  const strengths = [
    ...hardChecks
      .filter(check => check.status === "pass")
      .map(check => check.reason),

    ...preferenceChecks
      .filter(check => check.status === "match")
      .map(check => check.reason),
  ];

  const concerns = [
    ...hardChecks
      .filter(check => check.status !== "pass")
      .map(check => check.reason),

    ...preferenceChecks
      .filter(check => check.status !== "match")
      .map(check => check.reason),
  ];

  return {
    eligibility,
    score,
    coverage,
    hardChecks,
    preferenceChecks,
    strengths,
    concerns,

    // Keep automated applications disabled until
    // all required checks are integrated and tested.
    canAutoApply: false,
  };
}

export type StudentEligibility = {
  authorizedToWork: boolean | null;
  requiresSponsorship: boolean | null;
  currentlyEnrolled: boolean | null;
  availableFullTerm: boolean | null;
  graduationYear: number | null;
  hoursPerWeek: number | null;
};

export type EmployerRequirements = {
  workAuthorizationRequired: boolean | null;
  sponsorshipAvailable: boolean | null;
  enrollmentRequired: boolean | null;
  fullTermRequired: boolean | null;
  minimumGraduationYear: number | null;
  maximumGraduationYear: number | null;
  minimumHoursPerWeek: number | null;
};

function checkRequirement(
  id: string,
  required: boolean | null,
  actual: boolean | null,
  label: string
): HardCheck {
  if (required === null) {
    return {
      id,
      status: "unknown",
      reason: `Employer requirement unclear: ${label}`,
    };
  }

  if (required === false) {
    return {
      id,
      status: "pass",
      reason: `No mandatory requirement: ${label}`,
    };
  }

  if (actual === null) {
    return {
      id,
      status: "unknown",
      reason: `Student information missing: ${label}`,
    };
  }

  return {
    id,
    status: actual ? "pass" : "fail",
    reason: actual
      ? `Requirement satisfied: ${label}`
      : `Requirement not satisfied: ${label}`,
  };
}

export function checkSponsorship(
  required: boolean | null,
  available: boolean | null
): HardCheck {
  const id = "sponsorship";

  if (required === false) {
    return {
      id,
      status: "pass",
      reason: "Student reports no sponsorship requirement.",
    };
  }

  if (required === null || available === null) {
    return {
      id,
      status: "unknown",
      reason: "Sponsorship compatibility needs confirmation.",
    };
  }

  return {
    id,
    status: available ? "pass" : "fail",
    reason: available
      ? "Employer offers required sponsorship."
      : "Student requires sponsorship that the employer does not offer.",
  };
}

export function checkGraduation(
  year: number | null,
  minimum: number | null,
  maximum: number | null
): HardCheck {
  const id = "graduation";

  if (
    minimum !== null &&
    maximum !== null &&
    minimum > maximum
  ) {
    return {
      id,
      status: "unknown",
      reason: "Employer graduation requirements conflict.",
    };
  }

  if (minimum === null && maximum === null) {
    return {
      id,
      status: "unknown",
      reason: "Employer graduation window not specified.",
    };
  }

  if (year === null || !Number.isInteger(year)) {
    return {
      id,
      status: "unknown",
      reason: "Student graduation year needs confirmation.",
    };
  }

  const matches =
    (minimum === null || year >= minimum) &&
    (maximum === null || year <= maximum);

  return {
    id,
    status: matches ? "pass" : "fail",
    reason: matches
      ? "Graduation year matches the stated window."
      : "Graduation year is outside the stated window.",
  };
}

export function checkWorkingHours(
  available: number | null,
  required: number | null
): HardCheck {
  const id = "working_hours";

  if (
    available === null ||
    required === null ||
    !Number.isFinite(available) ||
    !Number.isFinite(required) ||
    available < 0 ||
    required < 0
  ) {
    return {
      id,
      status: "unknown",
      reason: "Weekly working hours need confirmation.",
    };
  }

  return {
    id,
    status: available >= required ? "pass" : "fail",
    reason: available >= required
      ? "Student meets the weekly hours requirement."
      : "Student cannot meet the required weekly hours.",
  };
}

export function buildEligibilityChecks(
  student: StudentEligibility,
  employer: EmployerRequirements
): HardCheck[] {
  return [
    checkRequirement(
      "work_authorization",
      employer.workAuthorizationRequired,
      student.authorizedToWork,
      "Work authorization for the job country"
    ),

    checkSponsorship(
      student.requiresSponsorship,
      employer.sponsorshipAvailable
    ),

    checkRequirement(
      "enrollment",
      employer.enrollmentRequired,
      student.currentlyEnrolled,
      "Current student enrollment"
    ),

    checkRequirement(
      "full_term",
      employer.fullTermRequired,
      student.availableFullTerm,
      "Availability for the full internship term"
    ),

    checkGraduation(
      student.graduationYear,
      employer.minimumGraduationYear,
      employer.maximumGraduationYear
    ),

    checkWorkingHours(
      student.hoursPerWeek,
      employer.minimumHoursPerWeek
    ),
  ];
}

export type MatchingQuestionnaire = {
  authorized_to_work_us: boolean | null;
  requires_sponsorship: boolean | null;
  currently_enrolled: boolean | null;
  available_full_term: boolean | null;
  hours_per_week: number | null;
  declined_questions: string[];
};

export type MatchingWorkAuthorization = {
  country_code: string;
  authorized: boolean | null;
  requires_sponsorship: boolean | null;
  confirmed_at: string | null;
};

function confirmedBoolean(
  value: unknown
): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function buildStudentEligibility(
  questionnaire: MatchingQuestionnaire | null,
  workAuthorizations: MatchingWorkAuthorization[],
  jobCountry: string | null,
  graduationYear: number | null = null
): StudentEligibility {
  const country = jobCountry?.trim().toUpperCase();

  let authorizedToWork: boolean | null = null;
  let requiresSponsorship: boolean | null = null;

  const declined = new Set(
    questionnaire?.declined_questions ?? []
  );

  if (country === "US") {
    if (!declined.has("authorized_to_work_us")) {
      authorizedToWork = confirmedBoolean(
        questionnaire?.authorized_to_work_us
      );
    }

    if (!declined.has("requires_sponsorship")) {
      requiresSponsorship = confirmedBoolean(
        questionnaire?.requires_sponsorship
      );
    }
  } else if (country) {
    const records = workAuthorizations.filter(
      item =>
        item.country_code.trim().toUpperCase() === country &&
        item.confirmed_at !== null &&
        Number.isFinite(Date.parse(item.confirmed_at))
    );

    if (records.length === 1) {
      authorizedToWork = confirmedBoolean(
        records[0].authorized
      );

      requiresSponsorship = confirmedBoolean(
        records[0].requires_sponsorship
      );
    }
  }

  const hours = questionnaire?.hours_per_week;

  return {
    authorizedToWork,
    requiresSponsorship,

    currentlyEnrolled:
      declined.has("currently_enrolled")
        ? null
        : confirmedBoolean(
            questionnaire?.currently_enrolled
          ),

    availableFullTerm:
      declined.has("available_full_term")
        ? null
        : confirmedBoolean(
            questionnaire?.available_full_term
          ),

    graduationYear:
      graduationYear !== null &&
      Number.isInteger(graduationYear)
        ? graduationYear
        : null,

    hoursPerWeek:
      !declined.has("hours_per_week") &&
      typeof hours === "number" &&
      Number.isFinite(hours) &&
      hours >= 1 &&
      hours <= 80
        ? hours
        : null,
  };
}

export type ExtractedRequirements = {
  requirements: EmployerRequirements;
  evidence: Record<string, string>;
};

export function extractEmployerRequirements(
  description: string
): ExtractedRequirements {
  const requirements: EmployerRequirements = {
    workAuthorizationRequired: null,
    sponsorshipAvailable: null,
    enrollmentRequired: null,
    fullTermRequired: null,
    minimumGraduationYear: null,
    maximumGraduationYear: null,
    minimumHoursPerWeek: null,
  };

  const evidence: Record<string, string> = {};

  const statements = description
    .split(/\n+|(?<=[.!?])\s+/)
    .map(line =>
      line.trim().replace(/^[-•*]\s*/, "")
    )
    .filter(Boolean);

  // Ambiguous or conflicting statements are not
  // treated as confirmed requirements.
  function findUnique(pattern: RegExp): string | null {
    const matches = statements.filter(line =>
      pattern.test(line)
    );

    return matches.length === 1
      ? matches[0]
      : null;
  }

  const noSponsorship = findUnique(
    /^(?:visa |employment visa )?sponsorship is not available[.!]?$/i
  );

  const offersSponsorship = findUnique(
    /^(?:visa |employment visa )?sponsorship is available[.!]?$/i
  );

  const sponsorshipStatements = statements.filter(
    line => /\bsponsor(?:ship|ed|ing)?\b/i.test(line)
  );

  if (sponsorshipStatements.length === 1) {
    if (noSponsorship) {
      requirements.sponsorshipAvailable = false;
      evidence.sponsorship = noSponsorship;
    } else if (offersSponsorship) {
      requirements.sponsorshipAvailable = true;
      evidence.sponsorship = offersSponsorship;
    }
  }

  const authorization = findUnique(
    /^(?:applicants |candidates )?must be (?:legally )?authorized to work in (?:the )?(?:united states|u\.?s\.?a?\.?|canada|united kingdom)[.!]?$/i
  );

  if (authorization) {
    requirements.workAuthorizationRequired = true;
    evidence.work_authorization = authorization;
  }

  const enrollment = findUnique(
    /^(?:applicants |candidates )?must be currently enrolled[.!]?$/i
  );

  if (enrollment) {
    requirements.enrollmentRequired = true;
    evidence.enrollment = enrollment;
  }

  const fullTerm = findUnique(
    /^(?:applicants |candidates )?must be available for the full internship (?:term|duration)[.!]?$/i
  );

  if (fullTerm) {
    requirements.fullTermRequired = true;
    evidence.full_term = fullTerm;
  }

  const graduation = findUnique(
    /^(?:applicants |candidates )?must graduate between 20\d{2} and 20\d{2}[.!]?$/i
  );

  if (graduation) {
    const years = graduation.match(/20\d{2}/g);

    if (years && years.length === 2) {
      const minimum = Number(years[0]);
      const maximum = Number(years[1]);

      if (minimum <= maximum) {
        requirements.minimumGraduationYear = minimum;
        requirements.maximumGraduationYear = maximum;
        evidence.graduation = graduation;
      }
    }
  }

  const hours = findUnique(
    /^(?:applicants |candidates )?must (?:work|commit to) (?:at least )?\d{1,2} hours per week[.!]?$/i
  );

  if (hours) {
    const amount = hours.match(/\d+/);

    if (amount) {
      const value = Number(amount[0]);

      if (value >= 1 && value <= 80) {
        requirements.minimumHoursPerWeek = value;
        evidence.working_hours = hours;
      }
    }
  }

  return {
    requirements,
    evidence,
  };
}

export type MatchingProfile = {
  graduation_year: number | null;
  target_roles: string | null;
  fields_of_interest: string[] | null;
  fields_of_interest_other: string | null;
  work_modes: string[] | null;
  preferred_locations: string | null;
  opportunity_types: string[] | null;
  availability: string[] | null;
};

export type MatchingPreferences = {
  target_terms: string[] | null;
  declined_fields: string[] | null;
};

export type MatchingJob = {
  title: string;
  description: string;
  countryCode: string | null;
  location: string | null;
  workMode: string | null;
  opportunityType: string | null;
  term: string | null;
  categories: string[];
  skills: string[];
};

export type MatchingSkills = {
  technical_skills: string | null;
  programming_languages: string | null;
  software_tools: string | null;
};

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitMatchValues(
  value: string | null | undefined
): string[] {
  return (value ?? "")
    .split(/[,;\n]+/)
    .map(normalizeMatchText)
    .filter(Boolean);
}

function containsPhrase(
  text: string,
  phrase: string
): boolean {
  const normalized = normalizeMatchText(phrase);

  if (!normalized) return false;

  const escaped = normalized.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );

  return new RegExp(
    `(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`,
    "i"
  ).test(normalizeMatchText(text));
}

function preferenceCheck(
  id: string,
  weight: number,
  preferred: string[],
  actual: string[],
  label: string,
  exact = true
): PreferenceCheck | null {
  const wanted = preferred
    .map(normalizeMatchText)
    .filter(Boolean);

  const observed = actual
    .map(normalizeMatchText)
    .filter(Boolean);

  // An unconfigured preference does not affect scoring.
  if (wanted.length === 0) return null;

  if (observed.length === 0) {
    return {
      id,
      weight,
      status: "unknown",
      reason: `${label}: job information unavailable.`,
    };
  }

  const matches = wanted.some(want =>
    observed.some(value =>
      exact
        ? value === want
        : containsPhrase(value, want)
    )
  );

  return {
    id,
    weight,
    status: matches ? "match" : "mismatch",
    reason: matches
      ? `${label} matches your preferences.`
      : `${label} does not match your saved preferences.`,
    evidence: actual.join(", "),
  };
}

export function buildPreferenceChecks(
  profile: MatchingProfile | null,
  preferences: MatchingPreferences | null,
  questionnaire: (
    MatchingQuestionnaire & MatchingSkills
  ) | null,
  job: MatchingJob
): PreferenceCheck[] {
  const checks: PreferenceCheck[] = [];

  function add(check: PreferenceCheck | null) {
    if (check) checks.push(check);
  }

  add(preferenceCheck(
    "target_role",
    30,
    splitMatchValues(profile?.target_roles),
    [job.title],
    "Target role",
    false
  ));

  add(preferenceCheck(
    "field_of_interest",
    25,
    (profile?.fields_of_interest ?? [])
      .filter(field => field !== "other"),
    job.categories,
    "Career field"
  ));

  const declined = new Set(
    questionnaire?.declined_questions ?? []
  );

  const skills = [
    ...splitMatchValues(
      declined.has("technical_skills")
        ? null
        : questionnaire?.technical_skills
    ),
    ...splitMatchValues(
      declined.has("programming_languages")
        ? null
        : questionnaire?.programming_languages
    ),
    ...splitMatchValues(
      declined.has("software_tools")
        ? null
        : questionnaire?.software_tools
    ),
  ];

  add(preferenceCheck(
    "skills",
    15,
    skills,
    job.skills,
    "Technical skills"
  ));

  add(preferenceCheck(
    "work_mode",
    10,
    profile?.work_modes ?? [],
    job.workMode ? [job.workMode] : [],
    "Work arrangement"
  ));

  add(preferenceCheck(
    "location",
    10,
    splitMatchValues(profile?.preferred_locations),
    job.location ? [job.location] : [],
    "Location",
    false
  ));

  add(preferenceCheck(
    "opportunity_type",
    5,
    (profile?.opportunity_types ?? [])
      .filter(type => type !== "other"),
    job.opportunityType
      ? [job.opportunityType]
      : [],
    "Opportunity type"
  ));

  const targetTerms =
    preferences?.declined_fields?.includes("target_terms")
      ? []
      : preferences?.target_terms ?? [];

  const availability = profile?.availability ?? [];

  if (targetTerms.length > 0) {
    add(preferenceCheck(
      "internship_term",
      5,
      targetTerms,
      job.term ? [job.term] : [],
      "Internship term"
    ));
  } else if (
    availability.length > 0 &&
    !availability.includes("year_round")
  ) {
    add(preferenceCheck(
      "internship_term",
      5,
      availability,
      job.term ? [job.term.split("_")[0]] : [],
      "Internship season"
    ));
  }

  return checks;
}

export type InternshipMatchingInput = {
  profile: MatchingProfile | null;
  preferences: MatchingPreferences | null;
  questionnaire: (
    MatchingQuestionnaire & MatchingSkills
  ) | null;
  workAuthorizations: MatchingWorkAuthorization[];
  job: MatchingJob;
};

export function evaluateInternship(
  input: InternshipMatchingInput
): MatchResult {
  const {
    profile,
    preferences,
    questionnaire,
    workAuthorizations,
    job,
  } = input;

  const student = buildStudentEligibility(
    questionnaire,
    workAuthorizations,
    job.countryCode,
    profile?.graduation_year ?? null
  );

  const extracted = extractEmployerRequirements(
    job.description
  );

  const hardChecks: HardCheck[] = buildEligibilityChecks(
    student,
    extracted.requirements
  ).map(check => ({
    ...check,
    evidence: extracted.evidence[check.id],
  }));

  const country = job.countryCode?.trim().toUpperCase();

  if (!country || !/^[A-Z]{2}$/.test(country)) {
    hardChecks.push({
      id: "job_country",
      status: "unknown",
      reason: "Employment country needs confirmation.",
    });
  }

  const authorizationEvidence =
    extracted.evidence.work_authorization;

  if (authorizationEvidence) {
    let requiredCountry: string | null = null;

    if (/united states|\bu\.?s\.?a?\.?\b/i.test(
      authorizationEvidence
    )) {
      requiredCountry = "US";
    } else if (/\bcanada\b/i.test(
      authorizationEvidence
    )) {
      requiredCountry = "CA";
    } else if (/\bunited kingdom\b/i.test(
      authorizationEvidence
    )) {
      requiredCountry = "GB";
    }

    if (!requiredCountry || requiredCountry !== country) {
      const check = hardChecks.find(
        item => item.id === "work_authorization"
      );

      if (check) {
        check.status = "unknown";
        check.reason =
          "Employer authorization country conflicts with or cannot be matched to the job location.";
      }
    }
  }

  const preferenceChecks = buildPreferenceChecks(
    profile,
    preferences,
    questionnaire,
    job
  );

  return evaluateMatch(
    hardChecks,
    preferenceChecks
  );
}
