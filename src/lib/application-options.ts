/**
 * Options for Application Preferences. Dependency-free so the website and the
 * autofill engine (scripts/browser-use-test) share one definition.
 */
export type Choice = { value: string; label: string };

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export function termLabel(term: string) {
  const [season, year] = term.split("_");
  return season && year ? `${season[0].toUpperCase()}${season.slice(1)} ${year}` : term;
}

/** Terms from the current year through `years` more years, e.g. summer_2027. */
export function upcomingTerms(now = new Date(), years = 2): Choice[] {
  const first = now.getFullYear();
  const out: Choice[] = [];
  for (let y = first; y <= first + years; y++) {
    for (const s of SEASONS) out.push({ value: `${s}_${y}`, label: termLabel(`${s}_${y}`) });
  }
  return out;
}

export const EMPLOYMENT_TYPES: Choice[] = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
];

export const PAY_PERIODS: Choice[] = [
  { value: "hour", label: "per hour" },
  { value: "week", label: "per week" },
  { value: "month", label: "per month" },
  { value: "year", label: "per year" },
  { value: "total", label: "for the whole internship" },
];

export const CURRENCIES = ["USD", "CAD", "GBP", "EUR", "INR", "SGD", "AUD", "JPY", "CHF"];

/** How a student found an opportunity. `optionPatterns` match employer dropdown wording. */
export const DISCOVERY_SOURCES: (Choice & { optionPatterns: RegExp[] })[] = [
  { value: "applyra", label: "Aplyvio", optionPatterns: [/\baplyvio\b/i, /\bapplyra\b/i] },
  { value: "linkedin", label: "LinkedIn", optionPatterns: [/linked\s?in/i] },
  { value: "handshake", label: "Handshake", optionPatterns: [/handshake/i] },
  { value: "referral", label: "Referral", optionPatterns: [/referr/i, /referred/i] },
  { value: "university_board", label: "University job board or career center",
    optionPatterns: [/universit(y|ies).{0,20}(job|career|board)/i, /career (center|centre|services|office)/i, /school.{0,10}(job|career) board/i, /campus/i] },
  { value: "company_website", label: "Company website", optionPatterns: [/company (web)?site/i, /careers? (page|site)/i] },
  { value: "job_board", label: "Another job board", optionPatterns: [/job ?board/i, /indeed/i, /glassdoor/i, /ziprecruiter/i] },
  { value: "career_fair", label: "Career fair or event", optionPatterns: [/career fair/i, /\bevent\b/i] },
  { value: "other", label: "Other", optionPatterns: [] },
];

/** U.S. export-control ("U.S. person") status. Asked only when an employer requires it. */
export const US_PERSON_STATUSES: (Choice & { optionPattern: RegExp })[] = [
  { value: "us_citizen", label: "U.S. citizen", optionPattern: /u\.?s\.? citizen/i },
  { value: "us_permanent_resident", label: "U.S. lawful permanent resident (Green Card holder)", optionPattern: /permanent resident|green card/i },
  { value: "refugee", label: "Refugee (8 U.S.C. 1157)", optionPattern: /refugee/i },
  { value: "asylee", label: "Asylee (8 U.S.C. 1158)", optionPattern: /asylee/i },
  { value: "none", label: "None of these", optionPattern: /none of the above|none of these/i },
  { value: "decline", label: "Prefer not to answer", optionPattern: /prefer not|decline|don.?t wish/i },
];

export const WORK_AUTH_COUNTRIES: Choice[] = [
  { value: "CA", label: "Canada" }, { value: "GB", label: "United Kingdom" }, { value: "IE", label: "Ireland" },
  { value: "FR", label: "France" }, { value: "DE", label: "Germany" }, { value: "NL", label: "Netherlands" },
  { value: "ES", label: "Spain" }, { value: "CH", label: "Switzerland" }, { value: "IN", label: "India" },
  { value: "SG", label: "Singapore" }, { value: "JP", label: "Japan" }, { value: "KR", label: "South Korea" },
  { value: "AU", label: "Australia" }, { value: "IL", label: "Israel" }, { value: "MX", label: "Mexico" },
  { value: "BR", label: "Brazil" }, { value: "CN", label: "China" }, { value: "PL", label: "Poland" },
];

/** Shown on the authorization screen when a résumé is selected. */
export function resumeShareText(fileName: string, host: string) {
  return `Your résumé “${fileName}” will be sent, unchanged, to ${host} only, as part of this application. ` +
    "Some sites upload it as soon as it is attached, before you press Submit.";
}

/** Permission text shown before browser autofill; stored as permission_text_version. */
export const AUTOFILL_PERMISSION_VERSION = "autofill-transmit-v1";
export const AUTOFILL_PERMISSION_TEXT =
  "Aplyvio will open this employer's application form and fill it in with your saved answers. " +
  "Some application systems (for example Greenhouse and Ashby) send what is typed or attached to the employer " +
  "as soon as it is entered, before you press Submit. Aplyvio never presses Submit for you.";
