/**
 * Presentation helpers for employer descriptions.
 *
 * Descriptions are stored as plain text (the importer strips HTML), so
 * headings and bullet lists arrive as ordinary lines. These helpers only
 * decide how to *style* the employer's own words — nothing is rewritten,
 * summarised, or invented. When a line can't be classified confidently it is
 * shown as a normal paragraph.
 */

export type DescriptionBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] };

export type DescriptionSection = {
  /** Small label above the heading, e.g. "Who we are" before "About Stripe". */
  overline: string | null;
  heading: string | null;
  /** True when the heading names requirements, qualifications or eligibility. */
  requirements: boolean;
  blocks: DescriptionBlock[];
};

const SENTENCE_END = /[.!?:;,]["'”’)]?$/;

/** Openers that employers commonly use for section headings. */
const HEADING_START =
  /^(about|who|what|why|how|where|responsibilit|key responsibilit|requirement|qualification|minimum|preferred|basic|required|desired|bonus|nice[- ]to[- ]have|must[- ]have|benefits|compensation|perks|skills|you(['’]ll| will| are| have| might| may| should)\b|your (role|team|impact|responsibilit|background|experience|profile|qualification|skills)|the (role|team|opportunity|job|position|program|internship)\b|our (team|mission|values|culture|story)\b|overview|summary|job description|role description|application|eligibility|duties|in this role|we(['’]re| are) looking|looking for|a day in|day[- ]to[- ]day|equal opportunity|additional information|more about|ideal candidate|expectations)/i;

/** Headings that plainly name requirements; these sections are highlighted. */
const REQUIREMENTS = /requirement|qualification|eligib|must[- ]have|nice[- ]to[- ]have/i;

/** Looser wording, used only as a fallback when looking for a requirements list. */
const ABOUT_CANDIDATE =
  /what we look for|looking for|who you are|about you|you have|you should|you might|skills|ideal candidate|your (background|experience|profile)/i;

const LIST_ITEM_MAX = 280;

function isHeadingShaped(line: string) {
  return line.length <= 70 && line.split(/\s+/).length <= 9 && !SENTENCE_END.test(line);
}

function isHeading(lines: string[], index: number) {
  const line = lines[index];
  if (index === lines.length - 1 || !isHeadingShaped(line)) return false;
  if (HEADING_START.test(line)) return true;
  // An unfamiliar short line only counts as a heading when it clearly starts
  // something new: after a finished sentence, and before longer text.
  const previous = lines[index - 1];
  const next = lines[index + 1];
  return (
    line.split(/\s+/).length <= 5 &&
    (previous === undefined || /[.!?]["'”’)]?$/.test(previous)) &&
    !isHeadingShaped(next)
  );
}

function toBlocks(lines: string[]): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  let run: string[] = [];

  const flush = () => {
    if (run.length >= 2) blocks.push({ type: "list", items: run });
    else for (const text of run) blocks.push({ type: "paragraph", text });
    run = [];
  };

  for (const line of lines) {
    // Short consecutive lines read as a list; a lead-in ("You may:") or a long
    // paragraph ends it.
    if (line.length <= LIST_ITEM_MAX && !line.endsWith(":")) {
      run.push(line);
    } else {
      flush();
      blocks.push({ type: "paragraph", text: line });
    }
  }
  flush();
  return blocks;
}

export function parseDescription(description: string): DescriptionSection[] {
  const lines = description
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const sections: DescriptionSection[] = [];
  let heading: string | null = null;
  let overline: string | null = null;
  let body: string[] = [];

  const flush = () => {
    if (heading === null && body.length === 0) return;
    sections.push({
      overline,
      heading,
      requirements: heading !== null && REQUIREMENTS.test(heading),
      blocks: toBlocks(body),
    });
    overline = null;
    body = [];
  };

  lines.forEach((line, index) => {
    if (!isHeading(lines, index)) {
      body.push(line);
      return;
    }
    if (heading !== null && body.length === 0 && overline === null) {
      // Two headings in a row: the first becomes a label for the second.
      overline = heading;
    } else {
      flush();
    }
    heading = line;
  });
  flush();

  return sections;
}

export type RequirementsPreview = { heading: string; items: string[] };

/**
 * The employer's own requirements list, when the posting has a clearly
 * labelled one. Returns null rather than guessing.
 */
export function findRequirements(sections: DescriptionSection[]): RequirementsPreview | null {
  const filled = sections.filter((section) => section.heading && section.blocks.length > 0);
  const optional = /preferred|bonus|nice|application|submit/i;
  const pick =
    filled.find((s) => /minimum|basic|required|must[- ]have|eligib/i.test(s.heading!)) ??
    filled.find((s) => s.requirements && !optional.test(s.heading!)) ??
    filled.find(
      (s) => ABOUT_CANDIDATE.test(s.heading!) && s.blocks.some((block) => block.type === "list")
    );
  if (!pick) return null;

  const items = pick.blocks.flatMap((block) => (block.type === "list" ? block.items : [block.text]));
  return items.length > 0 ? { heading: pick.heading!, items } : null;
}

const PAY =
  /\$\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:-|–|—|to)\s?\$\s?\d[\d,]*(?:\.\d{1,2})?)?\s?(?:\/\s?(?:hour|hr|year|yr|month|week)\b|per (?:hour|year|month|week)\b|an hour\b|a year\b|hourly\b|annually\b)/gi;

/**
 * A pay rate quoted in the posting text, verbatim. Only returned when the
 * posting states exactly one rate with an explicit unit; otherwise null.
 * There is no structured salary field in the source feeds.
 */
export function statedPay(description: string): string | null {
  const found = new Set(
    Array.from(description.matchAll(PAY), (match) => match[0].replace(/\s+/g, " ").trim())
  );
  return found.size === 1 ? [...found][0] : null;
}
