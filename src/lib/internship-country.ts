const COUNTRY_NAMES: Record<string, string> = {
  "united states": "US",
  "united states of america": "US",
  "usa": "US",
  "us": "US",
  "canada": "CA",
  "united kingdom": "GB",
  "uk": "GB",
  "germany": "DE",
  "france": "FR",
  "india": "IN",
  "australia": "AU",
  "singapore": "SG",
  "ireland": "IE",
  "netherlands": "NL",
  "switzerland": "CH",
  "japan": "JP",
  "china": "CN",
  "spain": "ES",
  "italy": "IT",
  "sweden": "SE",
  "israel": "IL",
  "united arab emirates": "AE",
};

const LOCATION_HINTS: Record<string, string> = {
  "san francisco bay area": "US",
  "san francisco": "US",
  "new york city": "US",
  "seattle": "US",
  "los angeles": "US",
  "silicon valley": "US",
  "california": "US",
  "toronto": "CA",
  "vancouver": "CA",
  "montreal": "CA",
  "frankfurt": "DE",
  "berlin": "DE",
  "munich": "DE",
  "bengaluru": "IN",
  "bangalore": "IN",
  "hyderabad": "IN",
  "mumbai": "IN",
};

export type CountryDetection = {
  countryCode: string | null;
  confidence: "explicit" | "inferred" | "unknown";
  evidence: string | null;
};

export function detectInternshipCountry(
  location: string | null
): CountryDetection {
  const unknown: CountryDetection = {
    countryCode: null,
    confidence: "unknown",
    evidence: null,
  };

  if (!location?.trim()) return unknown;

  const normalized = location
    .toLowerCase()
    .replace(/\./g, "")
    .trim();

  if (
    /\b(worldwide|global|anywhere|international|multiple locations|emea|apac)\b/.test(normalized) ||
    /[;/|&]|\bor\b/.test(normalized)
  ) {
    return unknown;
  }

  const parts = normalized
    .split(/,|\s+[-–—]\s+|\(|\)/)
    .map(part => part.trim())
    .filter(Boolean);

  const explicit = new Set<string>();
  const inferred = new Set<string>();

  for (const part of parts) {
    if (COUNTRY_NAMES[part]) {
      explicit.add(COUNTRY_NAMES[part]);
    }

    if (LOCATION_HINTS[part]) {
      inferred.add(LOCATION_HINTS[part]);
    }
  }

  const candidates = new Set([
    ...explicit,
    ...inferred,
  ]);

  if (candidates.size !== 1) return unknown;

  const countryCode = [...candidates][0];

  return {
    countryCode,
    confidence: explicit.size > 0
      ? "explicit"
      : "inferred",
    evidence: location,
  };
}
