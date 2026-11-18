/**
 * Owner-approved details for the Privacy Policy and Terms. Fill in every "[...]" value, have the text reviewed, then set
 * `reviewed: true`. Until then the pages carry a visible draft notice, are hidden from search engines and are not
 * linked from the footer or sign-up form. The production build refuses `reviewed: true` while any placeholder remains.
 */
export const LEGAL = {
  /** Legal name of the person or business operating Aplyvio, e.g. "Aplyvio LLC" or your full name. */
  operator: "Karthik Machina and Chinmay Mannikattil",
  /** A monitored inbox for privacy and account requests. aplyvio.com has no mail server yet (no MX record). */
  contactEmail: "aplyvio@gmail.com",
  /** Whose law governs the Terms, e.g. "the State of California, USA". */
  governingLaw: "the State of California, USA",
  /** Date these versions take effect, e.g. "November 20, 2026". */
  effectiveDate: "November 17, 2026",
  /** How many days you commit to for completing account-deletion and data-copy requests, e.g. "30". */
  requestResponseDays: "30",
  /**
   * The longest you keep database backups (dashboard backups and manual dumps such as backups/main-*.dump), e.g. "30".
   * Deleted accounts disappear from backups only when those backups are deleted.
   */
  backupRetentionDays: "30",
  /**
   * Who sends account e-mails. "Supabase" today; switch to "Resend" when custom SMTP is configured.
   * Must match reality when you publish.
   */
  emailProvider: "Supabase" as "Supabase" | "Resend",
  /** Minimum age to use Aplyvio. 13 matches the app today; choose 16 if you will serve students in the EU/UK. */
  minimumAge: "13",
  /** Where the database and résumé files are hosted (checked: Supabase MAIN, AWS us-east-2). */
  hostingRegion: "the United States (Ohio)",
  reviewed: true,
  /** Separate approval for the proposed automated-submission terms. Existing reviewed policies are unchanged. */
  oneClickReviewed: true,
  /** Owner approved the Google-derived profile disclosure clarification on November 17, 2026. */
  oneClickGoogleProfileReviewed: true,
} as const;

/** True when a value still contains a "[...]" placeholder. */
export const isPlaceholder = (value: string) => /\[[^\]]+\]/.test(value);
