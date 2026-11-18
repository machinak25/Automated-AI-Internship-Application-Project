// Matches employer application questions to the student's saved Applyra data.
// No AI. Ordered, explainable rules; every answer carries a policy:
//   auto     - fill from saved data (or from a decision/confirmation the student made for this application)
//   confirm  - an answer is available but the student must confirm it for THIS application first
//              (legal status, sponsorship, export control, location-specific commitments, stale saved answers)
//   decision - consent / opt-in: only the student's own Yes or No for this employer is ever entered
//   input    - Applyra has no applicable saved answer: the student answers
//   ai_draft - open-ended writing: AI could draft from the student's story material, for the student to approve
//   never    - not answered (e.g. voluntary demographics without permission for this application)
//   skip     - not needed (e.g. a paste-your-résumé box when the PDF is attached)
// The answer library (approved answers) is consulted before anything is left to AI or the student.
import { DEGREE_LEVELS, MONTHS, GENDER_OPTIONS, ETHNICITY_OPTIONS } from '../../../src/lib/options.ts';
import { DISCOVERY_SOURCES, US_PERSON_STATUSES, EMPLOYMENT_TYPES, PAY_PERIODS, termLabel } from '../../../src/lib/application-options.ts';
import { findLibraryAnswer, libraryAllowed, questionKey } from '../../../src/lib/answer-matching.ts';
import { parseIsoDate, humanDate } from './dates.mjs';
import { schoolQueries } from './school-match.mjs';

export const DECLINED = Symbol('declined');
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Read access to all saved data, honouring every "prefer not to answer" list. */
export function applyraSource(student) {
  const { profile = {}, questionnaire = {}, preferences = {}, workAuthorizations = [], exportControl = null,
    entries = [], employerAnswers = [], disclosures = null, answerLibrary = [] } = student;
  const declinedQ = new Set(questionnaire.declined_questions || []);
  const declinedP = new Set(preferences.declined_fields || []);
  return {
    p: key => profile[key] ?? null,
    q: key => (declinedQ.has(key) ? DECLINED : questionnaire[key] ?? null),
    pref: key => (declinedP.has(key) ? DECLINED : preferences[key] ?? null),
    workAuth: cc => workAuthorizations.find(w => w.country_code === cc) ?? null,
    exportControl, entries, disclosures, library: answerLibrary,
    employerAnswer: name => (name ? employerAnswers.find(e => norm(e.employer_name) === norm(name)) ?? null : null),
  };
}

// ---------- Places: job country and countries named in a question ----------
const US_STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY';
const US_PLACES = /united states|\bUSA\b|\bU\.S\.|remote\s*[-–(]?\s*us\b|san francisco|new york|seattle|boston|austin|los angeles|chicago|washington,? d\.?c|denver|atlanta|san jose|palo alto|mountain view|menlo park|redmond|cambridge, ma|pittsburgh|philadelphia|houston|dallas|miami|san diego|portland|salt lake|raleigh|detroit|minneapolis|nashville/i;
const OTHER_PLACES = { FR: /france|paris/i, GB: /united kingdom|\buk\b|london|england|scotland/i, CA: /canada|toronto|vancouver|montreal/i,
  DE: /germany|berlin|munich/i, SG: /singapore/i, IN: /india|bangalore|bengaluru|hyderabad|mumbai/i, IE: /ireland|dublin/i,
  NL: /netherlands|amsterdam/i, JP: /japan|tokyo/i, AU: /australia|sydney|melbourne/i, CH: /switzerland|zurich/i, IL: /israel|tel aviv/i,
  ES: /spain|madrid|barcelona/i, MX: /mexico/i, BR: /brazil/i, CN: /china|shanghai|beijing/i, KR: /korea|seoul/i, PL: /poland|warsaw/i };

/** 'US', another ISO code, or null when unknown/ambiguous (e.g. several countries listed). */
export function jobCountryOf(location) {
  if (!location) return null;
  const found = new Set();
  if (US_PLACES.test(location) || new RegExp(`,\\s*(${US_STATES})\\b`).test(location)) found.add('US');
  for (const [code, re] of Object.entries(OTHER_PLACES)) if (re.test(location)) found.add(code);
  return found.size === 1 ? [...found][0] : null;
}

/** Country a legal question is about: one the question names, else the job's country. */
function legalCountry(question, ctx) {
  const named = new Set();
  if (/\b(U\.S\.A?\.?|USA|US)\b/.test(question) || /united states|america\b/i.test(question)) named.add('US');
  for (const [code, re] of Object.entries(OTHER_PLACES)) if (re.test(question)) named.add(code);
  if (named.size === 1) return { country: [...named][0], why: 'named in the question' };
  if (named.size > 1) return { country: null, why: 'the question names several countries' };
  if (ctx.jobCountry) return { country: ctx.jobCountry, why: `the job is located in ${ctx.jobLocation || ctx.jobCountry}` };
  return { country: null, why: "the question doesn't name a country and the job's country is unknown" };
}

/** "Antenna Intern (Summer 2027)" -> "summer_2027". */
export function termFromTitle(title) {
  const m = /\b(spring|summer|fall|autumn|winter)\s*(?:term\s*)?(20\d{2})\b/i.exec(title || '');
  return m ? `${m[1].toLowerCase().replace('autumn', 'fall')}_${m[2]}` : null;
}

// ---------- Answer builders ----------
const input = (reason, extra = {}) => ({ policy: 'input', reason, ...extra });
const never = reason => ({ policy: 'never', reason });
const aiDraft = reason => ({ policy: 'ai_draft', reason });

function fromData(value, source, kind, extra = {}) {
  if (value === DECLINED) return input('You chose "Prefer not to answer" for this in Applyra; it is never auto-filled', { source });
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return input(`Not saved in Applyra (${source})`, { source });
  return { policy: 'auto', value, source, kind, ...extra };
}

const splitList = text => String(text || '').split(/\s*(?:,|;|\n|\band\b)\s*/i).map(s => s.trim()).filter(Boolean);
const DEGREE_SYNONYMS = {
  associate: ["Associate's", 'Associate', 'AA', 'AS'],
  bachelors: ["Bachelor's", 'Bachelors', 'Bachelor', 'BS', 'BA', 'B.S.', 'B.A.', 'Undergraduate'],
  masters: ["Master's", 'Masters', 'Master', 'MS', 'MA', 'M.S.', 'Graduate'],
  phd: ['PhD', 'Ph.D.', 'Doctorate', 'Doctoral'],
};
const DECLINE_OPTION = [/decline|don.?t wish|do not wish|prefer not|not to (answer|disclose|self.?identify)/i];
const VETERAN_CHOICES = { protected_veteran: [/identify as (one or more|a protected)/i, /^\s*i am a protected veteran/i], not_veteran: [/\bnot a protected veteran/i, /^\s*i am not a veteran/i] };

/** Legal answers: proposed from saved data for the right country, entered only once confirmed for this application. */
function legal(intent, field) {
  return (d, ctx, _f, question) => {
    const { country, why } = legalCountry(question, ctx);
    if (!country) return input(`Can't tell which country this is about (${why}). You answer it.`);
    const key = `${intent}:${country}`;
    const confirmed = ctx.confirmations?.[key];
    if (confirmed) return { policy: 'auto', kind: 'boolean', value: confirmed.answer, source: `your confirmation for this application (${country})`, confirmKey: key };
    const row = d.workAuth(country);
    let value = row ? row[field] : null; let source = `work_authorizations[${country}].${field}`;
    if (value == null && country === 'US') {
      const usKey = field === 'authorized' ? 'authorized_to_work_us' : 'requires_sponsorship';
      value = d.q(usKey); source = `questionnaire.${usKey}`;
      if (value === DECLINED) return input('You chose "Prefer not to answer"; never auto-filled', { source });
    }
    if (value == null) return input(`No saved answer for ${country} (${why}). You answer it.`, { confirmKey: key });
    return { policy: 'confirm', kind: 'boolean', value, source, confirmKey: key,
      reason: `Legal answer for ${country} (${why}): proposed from your saved answer; used only after you confirm it for this application` };
  };
}

function exportControl(d, ctx, _f, question) {
  const key = 'exportControl:US';
  const confirmed = ctx.confirmations?.[key];
  if (confirmed) return { policy: 'auto', kind: 'usPerson', value: confirmed.answer, source: 'your confirmation for this application', confirmKey: key };
  const status = d.exportControl?.us_person_status;
  if (!/export|itar|u\.?s\.? person|citizen|permanent resident|green card|refugee|asylee|lawful/i.test(question)) {
    return input('Citizenship question: Applyra never infers this. You answer it.');
  }
  if (!status) return input('Export-control status: not saved (optional), and never inferred from work authorization. You answer it.', { confirmKey: key });
  return { policy: 'confirm', kind: 'usPerson', value: status, source: 'export_control_eligibility.us_person_status', confirmKey: key,
    reason: 'Export-control answer: proposed from your saved answer; used only after you confirm it for this application' };
}

function consent(d, ctx, _f, question) {
  const key = questionKey(question, ctx.employer);
  const decided = ctx.consentDecisions?.[key];
  if (!decided) return { policy: 'decision', decisionKey: key, reason: 'Consent / opt-in: you decide Yes or No for this employer. Applyra never chooses.' };
  return { policy: 'auto', kind: 'consent', value: decided.decision === 'yes', source: 'your decision for this application', decisionKey: key };
}

function demographic(d, ctx, _f, question) {
  if (!ctx.shareDisclosures) return never('Voluntary self-identification: shared only if you allow it for this application');
  const which = /gender|\bsex\b/i.test(question) ? 'gender' : /hispanic|latin[oa]/i.test(question) ? 'hispanic'
    : /\brace\b|ethnic/i.test(question) ? 'ethnicity' : /veteran/i.test(question) ? 'veteran_status' : null;
  if (!which) return never('No saved voluntary answer of this type (e.g. disability). You answer it, or leave it blank.');
  const saved = d.disclosures?.[which === 'hispanic' ? 'ethnicity' : which];
  const source = `voluntary_disclosures.${which === 'hispanic' ? 'ethnicity' : which} (shared with your permission)`;
  if (!saved) return never('No saved voluntary answer; left blank');
  if (saved === 'decline') return { policy: 'auto', kind: 'pattern', patterns: DECLINE_OPTION, value: 'Decline to answer', source };
  if (which === 'hispanic') {
    // Only a direct answer: choosing another ethnicity does NOT imply "not Hispanic".
    return saved === 'hispanic_latino' ? { policy: 'auto', kind: 'boolean', value: true, source }
      : never('Your saved answer does not directly answer this question; Applyra does not infer it');
  }
  if (which === 'veteran_status') return { policy: 'auto', kind: 'pattern', patterns: VETERAN_CHOICES[saved] || [], value: saved, source };
  const label = (which === 'gender' ? GENDER_OPTIONS : ETHNICITY_OPTIONS).find(o => o.value === saved)?.label;
  return label ? { policy: 'auto', kind: 'text', value: label, choices: [label], source } : never('Saved answer has no matching label');
}

function howHeard(d, ctx) {
  const confirmed = ctx.confirmations?.howHeard;
  if (confirmed) return { policy: 'auto', kind: 'text', value: confirmed.answer, choices: [confirmed.answer], source: 'your confirmation for this application' };
  const saved = d.employerAnswer(ctx.employer)?.how_heard;
  if (!ctx.discoverySource && saved) return { policy: 'auto', kind: 'text', value: saved, choices: [saved], source: `employer_answers[${ctx.employer}].how_heard` };
  if (!ctx.discoverySource) return input('How you found this job: tell Applyra when you start the application');
  const def = DISCOVERY_SOURCES.find(s => s.value === ctx.discoverySource);
  if (!def) return input('Unknown discovery source');
  const text = ctx.discoverySource === 'referral' && ctx.discoveryDetail ? `Referral (${ctx.discoveryDetail})`
    : ctx.discoverySource === 'other' && ctx.discoveryDetail ? ctx.discoveryDetail : def.label;
  return { policy: 'auto', kind: 'howHeard', value: ctx.discoverySource, display: text, patterns: def.optionPatterns,
    source: 'how you found this job (recorded for this application)' };
}

/** Pick a dropdown option for a discovery source, or explain why the student must confirm. */
export function chooseHowHeardOption(options, answer) {
  const direct = options.findIndex(o => answer.patterns.some(p => p.test(o)));
  if (direct >= 0) return { index: direct };
  const other = options.findIndex(o => /^\s*other\b/i.test(o));
  // A generic option ("Job Board", "Online") might also describe Applyra: don't decide for the student.
  const generic = options.filter(o => /job ?board|online|internet|website|search engine|web search/i.test(o));
  if (other >= 0 && !generic.length) return { index: other, note: `${answer.display} isn't listed; chose "Other"` };
  return { index: -1, proposal: other >= 0 ? options[other] : null,
    reason: `${answer.display} isn't listed${generic.length ? ` and "${generic[0]}" might or might not describe it` : ''}. Confirm which option to use.` };
}

function term(d, ctx, field) {
  const terms = d.pref('target_terms');
  if (terms === DECLINED || !terms?.length) return input('Internship terms: not saved in Application preferences');
  const labels = terms.map(termLabel);
  // Season-only options ("Summer") are acceptable when exactly one saved term has that season.
  const seasonOnly = Object.entries(terms.reduce((n, t) => ({ ...n, [t.split('_')[0]]: (n[t.split('_')[0]] || 0) + 1 }), {}))
    .filter(([, n]) => n === 1).map(([s]) => s[0].toUpperCase() + s.slice(1));
  const jobTerm = termFromTitle(ctx.jobTitle);
  const ordered = jobTerm && terms.includes(jobTerm) ? [termLabel(jobTerm), ...labels.filter(l => l !== termLabel(jobTerm))] : labels;
  if (field.options?.length && !field.options.some(o => [...ordered, ...seasonOnly].some(l => norm(o).startsWith(norm(l))))) {
    return input(`None of this form's terms (${field.options.filter(Boolean).slice(0, 4).join(', ')}) are among your saved terms (${labels.join(', ')})`);
  }
  return { policy: 'auto', kind: 'text', value: ordered.join(', '), choices: [...ordered, ...seasonOnly], source: 'application_preferences.target_terms' };
}

function onsite(d, ctx) {
  const v = d.pref('onsite_five_days');
  if (v === DECLINED) return input('You chose "Prefer not to answer"; never auto-filled');
  if (v == null) return input('On-site five days a week: not saved in Application preferences');
  const key = `onsite:${norm(ctx.jobLocation)}`;
  if (ctx.confirmations?.[key]) return { policy: 'auto', kind: 'boolean', value: ctx.confirmations[key].answer, source: 'your confirmation for this application' };
  // A confirmed "San Francisco, CA" covers a job listed as "San Francisco" or "San Francisco, California".
  const city = l => norm(String(l).split(',')[0]);
  const confirmedHere = Boolean(ctx.jobLocation) &&
    (d.pref('onsite_confirmed_locations') || []).some(l => city(l).length >= 3 && norm(ctx.jobLocation).includes(city(l)));
  if (v === true && confirmedHere) return { policy: 'auto', kind: 'boolean', value: true, source: 'application_preferences.onsite_five_days (confirmed for this location)' };
  return { policy: 'confirm', kind: 'boolean', value: v, source: 'application_preferences.onsite_five_days', confirmKey: key,
    reason: `On-site commitment for ${ctx.jobLocation || 'this job'}: you haven't confirmed this location yet` };
}

function workArrangement(d, ctx, field) {
  const types = d.pref('employment_types'); const hours = d.q('hours_per_week'); const modes = d.p('work_modes') || [];
  if (types === DECLINED || !types?.length) return input('Full-time / part-time preference: not saved in Application preferences');
  const typeLabels = types.map(t => EMPLOYMENT_TYPES.find(e => e.value === t)?.label).filter(Boolean);
  if (field.options?.length || field.kind.endsWith('-group')) {
    return typeLabels.length === 1 ? { policy: 'auto', kind: 'text', value: typeLabels[0], choices: typeLabels, source: 'application_preferences.employment_types' }
      : input('You accept both full-time and part-time: choose one for this application');
  }
  const modeText = { on_site: 'on-site', hybrid: 'hybrid', remote: 'remote' };
  const text = [typeLabels.join(' or '), hours && hours !== DECLINED ? `${hours} hours per week` : null].filter(Boolean).join(', ')
    + (modes.length ? `; open to ${modes.map(m => modeText[m] || m).join(', ')} work` : '');
  return { policy: 'auto', kind: 'text', value: text, source: 'application_preferences.employment_types + questionnaire.hours_per_week + profile.work_modes' };
}

function compensation(d, ctx, field) {
  const amount = d.pref('expected_pay_amount');
  if (amount === DECLINED || amount == null) return input('Expected pay: not saved in Application preferences. Applyra never invents a number.');
  const currency = d.pref('expected_pay_currency'); const period = d.pref('expected_pay_period');
  if (field.inputType === 'number') return { policy: 'auto', kind: 'text', value: String(amount), source: 'application_preferences.expected_pay_amount', review: true };
  const periodLabel = PAY_PERIODS.find(p => p.value === period)?.label || '';
  const negotiable = d.pref('pay_negotiable');
  const text = `${currency} ${Number(amount).toLocaleString('en-US')} ${periodLabel}${negotiable === true ? ' (negotiable)' : negotiable === false ? ' (firm)' : ''}`.trim();
  return { policy: 'auto', kind: 'text', value: text, source: 'application_preferences.expected_pay_*', review: true };
}

function currentRole(part) {
  return (d, ctx, field) => {
    const current = d.entries.filter(e => e.is_current && ['work', 'internship'].includes(e.entry_type));
    if (current.length > 1) return input(`You have ${current.length} current roles in Experience: choose one`);
    if (!current.length) return field.required ? input('No current role in Experience') : { policy: 'skip', reason: 'No current role in Experience; left blank' };
    return fromData(current[0][part], `profile_entries (current role).${part}`, 'text');
  };
}

// Ordered: the first matching rule wins. Safety categories come first.
const RULES = [
  ['eeo', /gender|\bsex\b|\brace\b|ethnic|hispanic|latin[oa]|veteran|disabilit|\bpronouns?\b|sexual orientation|transgender/i, demographic],
  ['consent', /consent|text messages|\bsms\b|notetaker|privacy|acknowledg|i agree|i certify|terms of|opt.?in|contact me about/i, consent],
  ['citizenship', /citizen|permanent resident|green card|export (control|regulation)|\bitar\b|u\.?s\.? person|lawful|asylee|refugee|nationality/i, exportControl],
  ['background', /criminal|convicted|felony|background check|security clearance/i, () => input('Background / clearance: you answer it')],
  ['workAuthorization', /authori[sz]ed to work|work authori[sz]ation|eligible to work|legally (able|permitted|allowed) to work|right to work/i, legal('workAuthorization', 'authorized')],
  ['sponsorship', /sponsor|\bvisa\b|h-?1b/i, legal('sponsorship', 'requires_sponsorship')],
  ['coverLetter', /cover.?letter/i, () => aiDraft('Cover letter: AI could draft one from your story material for you to edit and approve')],
  ['resumeText', /^(resume|résumé|cv)\b|paste.{0,30}(resume|résumé|\bcv\b)|enter manually/i, () => ({ policy: 'skip', reason: 'Paste-résumé box: the PDF résumé is attached instead' })],
  ['namePronunciation', /pronunc/i, d => fromData(d.pref('name_pronunciation'), 'application_preferences.name_pronunciation', 'text')],
  ['preferredName', /preferred (first )?name|nickname|what would you like us to call you/i, d => fromData(d.p('preferred_name'), 'profile.preferred_name', 'text')],
  ['firstName', /first.?name|given name/i, d => fromData(d.p('first_name'), 'profile.first_name', 'text')],
  ['lastName', /last.?name|family name|surname/i, d => fromData(d.p('last_name'), 'profile.last_name', 'text')],
  ['fullName', /^(full |legal )?name\b|\bfull name\b/i, d => fromData(d.p('full_name') || [d.p('first_name'), d.p('last_name')].filter(Boolean).join(' '), 'profile.full_name', 'text')],
  ['email', /e-?mail/i, d => fromData(d.p('contact_email'), 'profile.contact_email', 'text')],
  ['country', /^country\b|country of residence/i, d => fromData(d.p('country'), 'profile.country', 'country',
    { choices: d.p('country') === 'United States' ? ['United States', 'United States of America', 'USA', 'US'] : [d.p('country')] })],
  ['phone', /phone|mobile/i, d => fromData(d.p('phone'), 'profile.phone', 'text')],
  // "Are you able to work onsite at the location specified…" is an on-site commitment for THIS job, not a relocation
  // preference, even when the question mentions a relocation stipend (found on a real Greenhouse form).
  ['onsiteAble', /(able|willing|available) to (work|be) (on.?site|in.?person|in (the )?office)|work (on.?site|in.?person) at/i, onsite],
  ['relocation', /relocat/i, d => fromData(d.q('willing_to_relocate'), 'questionnaire.willing_to_relocate', 'boolean')],
  ['onsite', /(on.?site|in.?person|in the office|in.?office).{0,80}(five|5|every|full)|(five|5) days a week/i, onsite],
  ['term', /\b(season|term|semester|cohort)\b.{0,40}(apply|applying|interested|confirm|which|select)|(which|what|confirm|select).{0,40}\b(season|term|semester|cohort)\b/i, term],
  ['graduationYear', /graduat\w*.{0,60}year|year.{0,30}graduat|class of/i, d => fromData(d.p('graduation_year'), 'profile.graduation_year', 'year')],
  ['graduationMonth', /graduat\w*.{0,60}month|month.{0,30}graduat/i, d => fromData(d.p('graduation_month'), 'profile.graduation_month', 'month')],
  ['graduationDate', /graduat|expected (completion|end) date/i, d => (d.p('graduation_year') && d.p('graduation_month')
    ? { policy: 'auto', kind: 'monthYear', value: { y: d.p('graduation_year'), m: d.p('graduation_month'), d: 1 }, source: 'profile.graduation_month + graduation_year' }
    : input('Graduation date: not saved in Applyra'))],
  ['startDate', /(earliest|available).{0,40}start|start(ing)? date|when (can|could|would) you (start|begin)|able to (join|start|begin)|availability to start/i,
    d => { const v = d.q('earliest_start_date'); return v === DECLINED || v == null ? fromData(v, 'questionnaire.earliest_start_date', 'date')
      : parseIsoDate(v) ? { policy: 'auto', kind: 'date', value: parseIsoDate(v), source: 'questionnaire.earliest_start_date' } : input('Saved start date is not a valid date'); }],
  ['endDate', /end(ing)? date|ending your internship|plan on ending|plan to end|last day|until when|finish (date|your internship)/i,
    d => { const v = d.pref('latest_end_date'); return v === DECLINED || v == null ? fromData(v, 'application_preferences.latest_end_date', 'date')
      : parseIsoDate(v) ? { policy: 'auto', kind: 'date', value: parseIsoDate(v), source: 'application_preferences.latest_end_date' } : input('Saved end date is not a valid date'); }],
  ['hoursPerWeek', /hours (per|a|each) week|weekly hours/i, d => fromData(d.q('hours_per_week'), 'questionnaire.hours_per_week', 'text')],
  ['workArrangement', /part.?time|full.?time|work arrangement|employment type/i, workArrangement],
  ['compensation', /stipend|salary|compensation|pay expectation|expected pay|expecting .{0,20}pay|hourly rate|desired (pay|rate)/i, compensation],
  ['school', /universit|school|college|institution|attending/i, d => fromData(d.p('school'), 'profile.school', 'school')],
  ['degree', /\bdegree\b/i, d => { const v = d.p('degree_level');
    return fromData(v, 'profile.degree_level', 'degree', { choices: DEGREE_SYNONYMS[v] || [DEGREE_LEVELS.find(o => o.value === v)?.label].filter(Boolean) }); }],
  ['major', /\bmajor\b|discipline|field of study|area of study|concentration/i, d => fromData(d.p('major'), 'profile.major', 'text')],
  ['programmingLanguages', /programming languages?|coding languages?/i, d => fromData(splitList(d.q('programming_languages') === DECLINED ? '' : d.q('programming_languages')), 'questionnaire.programming_languages', 'list')],
  ['languages', /\blanguages?\b/i, d => { const v = d.q('languages_spoken'); return fromData(v === DECLINED ? v : splitList(v), 'questionnaire.languages_spoken', 'list'); }],
  ['skills', /skill|technolog|\btools\b/i, d => fromData([d.q('technical_skills'), d.q('programming_languages'), d.q('software_tools')]
    .filter(v => v && v !== DECLINED).flatMap(splitList), 'questionnaire.technical_skills + programming_languages + software_tools', 'list')],
  ['linkedin', /linkedin/i, d => fromData(d.p('linkedin_url'), 'profile.linkedin_url', 'text')],
  ['github', /github/i, d => fromData(d.p('github_url'), 'profile.github_url', 'text')],
  ['portfolio', /portfolio|personal (web)?site|^web ?site\b/i, d => fromData(d.p('portfolio_url'), 'profile.portfolio_url', 'text')],
  ['otherLink', /twitter|\bx\.com\b|other (url|link|website)|\burl\b/i, () => input('Other link: not saved in Applyra')],
  ['location', /^(current )?location\b|\bcity\b|where are you (currently )?(based|located)|current address/i,
    d => fromData(d.p('city'), 'profile.city + state', 'location', { city: d.p('city'), state: d.p('state') })],
  ['currentTitle', /current (job )?(title|role|position)/i, currentRole('title')],
  ['currentCompany', /current (company|employer)|organi[sz]ation|where do you (currently )?work/i, currentRole('organization')],
  ['howHeard', /hear(d)? about|how (did )?you (hear|heard|find|found|learn)|referr|\bsource\b/i, howHeard],
];

/** Question text used for matching, per control type. */
export function questionText(field) {
  if (field.kind === 'file') {
    // Surrounding text is only a fallback for unlabelled uploads (e.g. Ashby's "Autofill from resume").
    const own = [field.label, field.group, field.name].filter(Boolean).join(' ');
    return /resume|résumé|\bcv\b|cover/i.test(own) ? own : [own, field.context].filter(Boolean).join(' ');
  }
  return field.label || field.group || field.placeholder || field.name || '';
}

/** Approved library answers are checked before a question is left to AI or the student. */
function fromLibrary(result, d, ctx, field, question) {
  if (!['input', 'ai_draft'].includes(result.policy) || !libraryAllowed(question) || !d.library.length) return result;
  const m = findLibraryAnswer(d.library, question, { employer: ctx.employer, jobCountry: ctx.jobCountry, facts: ctx.facts, options: field.options?.filter(Boolean) });
  const label = m.entry ? `answer_library: "${m.entry.question_text.slice(0, 50)}" (${m.entry.provenance.replace(/_/g, ' ')})` : undefined;
  if (m.status === 'reuse') return { policy: 'auto', kind: 'text', value: m.answer, choices: [m.answer], source: label, libraryId: m.entry.id };
  if (m.status === 'reconfirm') {
    const key = `library:${m.entry.id}`;
    if (ctx.confirmations?.[key]) return { policy: 'auto', kind: 'text', value: m.answer, choices: [m.answer], source: label, libraryId: m.entry.id };
    return { policy: 'confirm', kind: 'text', value: m.answer, choices: [m.answer], source: label, confirmKey: key, reason: m.reason };
  }
  if (m.status === 'blocked') return { ...result, reason: `${result.reason}. A saved answer exists but wasn't reused: ${m.reason}` };
  return result;
}

/** Decide how to answer one employer question. `ctx` carries the per-application session. */
export function matchQuestion(field, data, ctx = {}) {
  const question = questionText(field);
  const d = typeof data.p === 'function' ? data : applyraSource(data);
  if (field.kind === 'file') {
    if (/autofill/i.test(question)) return { intent: 'resumeAutofill', ...never('Employer "autofill from résumé" widget: not used (it uploads to the employer immediately; Applyra fills the fields itself)') };
    if (/cover/i.test(question)) {
      // An approved cover letter for this employer (saved in the answer library) is attached as a PDF.
      const m = d.library.length ? findLibraryAnswer(d.library, 'Cover letter', { employer: ctx.employer, jobCountry: ctx.jobCountry, facts: ctx.facts }) : { status: 'none' };
      if (m.status === 'reuse') return { intent: 'coverLetter', policy: 'auto', kind: 'coverLetterFile', value: m.answer, source: `answer_library (${m.entry.provenance.replace(/_/g, ' ')})`, libraryId: m.entry.id };
      return { intent: 'coverLetter', draftKind: 'cover_letter', ...aiDraft('Cover letter: AI could draft one from your story material for you to edit and approve') };
    }
    if (/resume|résumé|\bcv\b/i.test(question)) return { intent: 'resume', policy: 'auto', kind: 'file', source: 'resumes (default résumé)' };
    return { intent: 'fileUpload', ...input('Unrecognised file upload') };
  }
  for (const [intent, re, answer] of RULES) {
    if (re.test(question)) {
      const result = { intent, ...fromLibrary(answer(d, ctx, field, question), d, ctx, field, question) };
      if (intent === 'coverLetter' && result.policy === 'ai_draft') result.draftKind = 'cover_letter';
      return result;
    }
  }
  const fallback = field.kind === 'textarea'
    ? { intent: 'essay', ...aiDraft("Open-ended employer question: AI could draft an answer from your story material for you to edit and approve") }
    : { intent: 'custom', ...input('Employer-specific question: no matching Applyra field') };
  const result = { ...fallback, ...fromLibrary(fallback, d, ctx, field, question) };
  if (result.policy === 'ai_draft') result.draftKind = 'essay';
  return result;
}

/** Text shown to the student and typed into plain text fields. */
export function displayOf(answer) {
  const v = answer.value;
  switch (answer.kind) {
    case 'boolean': case 'consent': return v ? 'Yes' : 'No';
    case 'list': return v.join(', ');
    case 'date': return humanDate(v);
    case 'monthYear': return `${MONTHS[v.m - 1].label} ${v.y}`;
    case 'month': return MONTHS[v - 1].label;
    case 'year': return String(v);
    case 'degree': return answer.choices?.[0] ?? String(v);
    case 'location': return [answer.city, answer.state].filter(Boolean).join(', ');
    case 'howHeard': return answer.display;
    case 'usPerson': return US_PERSON_STATUSES.find(s => s.value === v)?.label ?? String(v);
    default: return String(v);
  }
}

/** Candidate option labels for selects/radios/comboboxes, best first. */
export function choicesOf(answer) {
  if (answer.choices) return answer.choices;
  if (answer.kind === 'month') { const label = MONTHS[answer.value - 1].label; return [label, label.slice(0, 3), String(answer.value), String(answer.value).padStart(2, '0')]; }
  if (answer.kind === 'location') return [`${answer.city}, ${answer.state}`, answer.city];
  return [displayOf(answer)];
}

/** Regular expressions that select an option directly (EEO declines, veteran status, U.S.-person status, discovery). */
export function patternsOf(answer) {
  if (answer.patterns) return answer.patterns;
  if (answer.kind === 'usPerson') { const s = US_PERSON_STATUSES.find(x => x.value === answer.value); return s ? [s.optionPattern] : []; }
  return null;
}

/** Search terms to type into a searchable dropdown. */
export function queriesOf(answer) {
  if (answer.kind === 'school') return schoolQueries(answer.value);
  if (answer.kind === 'location') return [answer.city];
  if (answer.kind === 'howHeard') return [answer.display, 'Other'];
  if (answer.kind === 'usPerson') return [displayOf(answer).split(' (')[0], ''];
  if (answer.kind === 'pattern') return [''];
  return [choicesOf(answer)[0]];
}
