export type Option = { value: string; label: string; description?: string };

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
    value: "research",
    label: "Research",
    description: "Faculty labs, research assistant roles, and summer programs.",
  },
  {
    value: "fellowship",
    label: "Fellowships",
    description: "Funded programs, scholarships, and academic awards.",
  },
  {
    value: "job",
    label: "Full-time jobs",
    description: "Entry-level roles after graduation.",
  },
];

export const WORK_MODES: Option[] = [
  { value: "on_site", label: "On-site" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
];

export const AVAILABILITY: Option[] = [
  { value: "summer", label: "Summer" },
  { value: "fall", label: "Fall semester" },
  { value: "spring", label: "Spring semester" },
  { value: "year_round", label: "Year-round" },
];

export function labelFor(options: Option[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}
