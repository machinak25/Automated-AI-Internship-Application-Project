/**
 * Owner-supplied legal details for the Privacy Policy and Terms. Fill these in, have the text reviewed (ideally by a
 * lawyer), then set `reviewed: true`. Until then both pages show a visible "draft" notice.
 */
export const LEGAL = {
  /** Legal name of the business or person operating Aplyvio, e.g. "Aplyvio LLC". */
  operator: "[Operator legal name]",
  /** A monitored inbox. aplyvio.com currently has no mail server (no MX record), so an @aplyvio.com address needs one. */
  contactEmail: "[contact email]",
  /** State or country whose law governs the Terms, e.g. "the State of California, USA". */
  governingLaw: "[governing law]",
  /** Date these versions take effect, e.g. "December 1, 2026". */
  effectiveDate: "[effective date]",
  reviewed: false,
} as const;
