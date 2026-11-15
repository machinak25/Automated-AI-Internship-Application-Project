// Date helpers for employer date fields (native inputs, typed text inputs and calendar pickers).
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = n => String(n).padStart(2, '0');

export function parseIsoDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const dt = { y: +m[1], m: +m[2], d: +m[3] };
  return dt.m >= 1 && dt.m <= 12 && dt.d >= 1 && dt.d <= 31 ? dt : null;
}

export const isoDate = dt => `${dt.y}-${pad(dt.m)}-${pad(dt.d)}`;
export const humanDate = dt => `${MONTH_NAMES[dt.m - 1]} ${dt.d}, ${dt.y}`;

/** Pattern hinted by a placeholder such as "MM/DD/YYYY", "DD/MM/YYYY" or "YYYY-MM-DD" (default US order). */
export function patternFromPlaceholder(placeholder = '') {
  if (/y{4}\s*-\s*m{2}\s*-\s*d{2}/i.test(placeholder)) return 'YYYY-MM-DD';
  if (/d{1,2}\s*[/.-]\s*m{1,2}/i.test(placeholder)) return 'DD/MM/YYYY';
  return 'MM/DD/YYYY';
}

export function formatDate(dt, pattern = 'MM/DD/YYYY') {
  return pattern.replace('YYYY', dt.y).replace('MM', pad(dt.m)).replace('DD', pad(dt.d));
}

/** Every plausible reading of a date string (numeric dates may be M/D or D/M). */
export function parseLooseDates(text) {
  const s = String(text || ''); const out = [];
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) out.push({ y: +m[1], m: +m[2], d: +m[3] });
  m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
  if (m) out.push({ y: +m[3], m: +m[1], d: +m[2] }, { y: +m[3], m: +m[2], d: +m[1] });
  const monthIndex = word => MONTH_NAMES.findIndex(n => n.toLowerCase().startsWith(word.toLowerCase().slice(0, 3))) + 1;
  m = /([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(s);
  if (m && monthIndex(m[1])) out.push({ y: +m[3], m: monthIndex(m[1]), d: +m[2] });
  m = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/.exec(s);
  if (m && monthIndex(m[2])) out.push({ y: +m[3], m: monthIndex(m[2]), d: +m[1] });
  return out;
}

export const sameDate = (text, dt) => parseLooseDates(text).some(c => c.y === dt.y && c.m === dt.m && c.d === dt.d);
