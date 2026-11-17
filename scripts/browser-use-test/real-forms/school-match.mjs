// School matching for employer dropdowns (native and searchable).
// Deliberately conservative: it never treats re-ordered names as the same school
// ("University of Washington" is not "Washington University"), never guesses from acronyms,
// and refuses to choose between equally good candidates.

export function normSchool(name) {
  return String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\buniv\b\.?/g, 'university').replace(/\binst\b\.?/g, 'institute')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(t => t && t !== 'the').join(' ');
}

// "Example State University - Main Campus", "Example State University (Boston)" -> "Example State University"
const baseName = name => String(name).split(/\s+[-–—|]\s+|\s*\(/)[0];

export function acronymOf(name) {
  return normSchool(name).split(' ').filter(t => !['of', 'and', 'at', 'in', 'for'].includes(t)).map(t => t[0]).join('');
}

const GENERIC = new Set(['university', 'college', 'state', 'institute', 'of', 'and', 'at', 'in', 'for', 'technology', 'school', 'community', 'sciences', 'science', 'campus']);

/** Search terms to type into an async school dropdown, most specific first. */
export function schoolQueries(school) {
  const distinctive = normSchool(school).split(' ').filter(t => !GENERIC.has(t) && t.length > 2).sort((a, b) => b.length - a.length);
  return [...new Set([school, distinctive[0], acronymOf(school).toUpperCase()].filter(q => q && q.length >= 2))];
}

/** 1 = same name, 0.95 = same name plus campus/qualifier, 0.85 = option extends the name; 0 = no match. */
export function scoreSchool(option, school) {
  const o = normSchool(option); const s = normSchool(school);
  if (!o || !s) return 0;
  if (o === s) return 1;
  if (normSchool(baseName(option)) === s) return 0.95;
  if (o.startsWith(`${s} `)) return 0.85;
  return 0;
}

/**
 * Pick the student's school from employer options.
 * Returns { index, option, score, match: 'school' | 'other' } or { index: -1, ambiguous?: [...] }.
 */
export function bestSchool(options, school, { allowOther = true } = {}) {
  const scored = options.map((option, index) => ({ index, option, score: scoreSchool(option, school) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  if (scored.length && (scored.length === 1 || scored[0].score > scored[1].score)) return { ...scored[0], match: 'school' };
  if (scored.length > 1) return { index: -1, ambiguous: scored.slice(0, 4).map(x => x.option) };
  const other = allowOther ? options.findIndex(o => /^\s*other\b/i.test(o)) : -1;
  return other >= 0 ? { index: other, option: options[other], score: 0, match: 'other' } : { index: -1 };
}
