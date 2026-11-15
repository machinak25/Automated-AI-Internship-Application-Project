export type Option = { value: string; label: string; description?: string };

export const ACADEMIC_YEARS: Option[] = [
  { value: "freshman", label: "Freshman" },
  { value: "sophomore", label: "Sophomore" },
  { value: "junior", label: "Junior" },
  { value: "senior", label: "Senior" },
  { value: "graduate", label: "Graduate student" },
  { value: "other", label: "Other" },
];

export const DEGREE_LEVELS: Option[] = [
  { value: "associate", label: "Associate" },
  { value: "bachelors", label: "Bachelor's" },
  { value: "masters", label: "Master's" },
  { value: "phd", label: "PhD" },
  { value: "other", label: "Other" },
];

export const OPPORTUNITY_TYPES: Option[] = [
  {
    value: "internship",
    label: "Internships",
    description: "Summer or semester roles at companies and organizations.",
  },
  {
    value: "job",
    label: "Full-time jobs",
    description: "Entry-level roles after graduation.",
  },
  {
    value: "part_time",
    label: "Part-time jobs",
    description: "Work alongside your classes.",
  },
  {
    value: "research",
    label: "Undergraduate research",
    description: "Faculty labs, research assistant roles, and summer programs.",
  },
  {
    value: "fellowship",
    label: "Fellowships",
    description: "Funded programs, scholarships, and academic awards.",
  },
  {
    value: "other",
    label: "Other opportunities",
    description: "Anything else that builds your career.",
  },
];

export const FIELDS_OF_INTEREST: Option[] = [
  { value: "software", label: "Computer Science / Software Engineering" },
  { value: "ai_ml", label: "Artificial Intelligence / Machine Learning" },
  { value: "data", label: "Data Science / Analytics" },
  { value: "engineering", label: "Engineering" },
  { value: "business", label: "Business / Management" },
  { value: "finance", label: "Finance / Investment Banking" },
  { value: "consulting", label: "Consulting" },
  { value: "marketing", label: "Marketing" },
  { value: "economics", label: "Economics" },
  { value: "entrepreneurship", label: "Entrepreneurship" },
  { value: "healthcare", label: "Healthcare / Medicine" },
  { value: "biology", label: "Biology / Life Sciences" },
  { value: "law_policy", label: "Law / Public Policy" },
  { value: "other", label: "Other" },
];

export const WORK_MODES: Option[] = [
  { value: "on_site", label: "In-person" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
];

export const AVAILABILITY: Option[] = [
  { value: "summer", label: "Summer" },
  { value: "fall", label: "Fall semester" },
  { value: "spring", label: "Spring semester" },
  { value: "year_round", label: "Year-round" },
];

export const PHONE_TYPES: Option[] = [
  { value: "mobile", label: "Mobile" },
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
];

export const MONTHS: Option[] = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
].map((label, index) => ({ value: String(index + 1), label }));

/* Voluntary self-identification. "decline" is always a valid, saved answer. */

export const DECLINE = "decline";

export const GENDER_OPTIONS: Option[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "non_binary", label: "Non-binary" },
  { value: DECLINE, label: "I don't wish to answer" },
];

export const ETHNICITY_OPTIONS: Option[] = [
  { value: "american_indian_alaska_native", label: "American Indian or Alaska Native" },
  { value: "asian", label: "Asian" },
  { value: "black_african_american", label: "Black or African American" },
  { value: "hispanic_latino", label: "Hispanic or Latino" },
  { value: "native_hawaiian_pacific_islander", label: "Native Hawaiian or Other Pacific Islander" },
  { value: "white", label: "White" },
  { value: "two_or_more", label: "Two or more races" },
  { value: DECLINE, label: "I don't wish to answer" },
];

export const VETERAN_OPTIONS: Option[] = [
  { value: "not_veteran", label: "I am not a protected veteran" },
  { value: "protected_veteran", label: "I identify as one or more of the classifications of protected veteran" },
  { value: DECLINE, label: "I don't wish to answer" },
];

export function labelFor(options: Option[], value: string | null | undefined) {
  if (!value) return "";
  return options.find((option) => option.value === value)?.label ?? value;
}

export function labelsFor(options: Option[], values: string[]) {
  return values.map((value) => labelFor(options, value));
}
