// Unit tests for the autofill question matcher, answer library, school matching, dates and checklist (no browser).
//   node --test scripts/browser-use-test/real-forms/tests/
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchQuestion, jobCountryOf, displayOf, chooseHowHeardOption, termFromTitle } from '../question-matcher.mjs';
import { bestSchool, scoreSchool, schoolQueries } from '../school-match.mjs';
import { parseLooseDates, sameDate, formatDate, patternFromPlaceholder } from '../dates.mjs';
import { buildChecklist } from '../checklist.mjs';
import { listOptionMatches } from '../engine.mjs';
import { findLibraryAnswer, questionKey, libraryAllowed } from '../../../../src/lib/answer-matching.ts';
import { SYNTHETIC_APPLYRA_STUDENT as student } from '../../autofill/synthetic-applyra-student.mjs';

const US = { employer: 'Example Co', jobCountry: 'US', jobLocation: 'Boston, MA' };
const ask = (label, { kind = 'text', ctx = US, data = student, options } = {}) => matchQuestion({ kind, label, options }, data, ctx);
const withQ = patch => ({ ...student, questionnaire: { ...student.questionnaire, ...patch } });
const withPref = patch => ({ ...student, preferences: { ...student.preferences, ...patch } });

test('legal status is never guessed: proposed per country, entered only after confirmation for the application', () => {
  const us = ask('Are you legally authorized to work in the United States?', { ctx: {} });
  assert.deepEqual([us.policy, displayOf(us), us.source], ['confirm', 'Yes', 'questionnaire.authorized_to_work_us']);
  // France answer comes from work_authorizations, never from the U.S. answer.
  const fr = ask('Are you legally authorized to work in the country for which you are applying?', { ctx: { jobCountry: 'FR', jobLocation: 'Paris, France' } });
  assert.deepEqual([fr.policy, displayOf(fr), fr.source], ['confirm', 'No', 'work_authorizations[FR].authorized']);
  assert.equal(ask('Are you authorized to work in Canada?').policy, 'input', 'no saved answer for Canada');
  assert.equal(ask('Are you authorized to work in the country for which you are applying?', { ctx: {} }).policy, 'input', 'unknown country');
  const confirmed = ask('Are you authorized to work in the U.S.?', { ctx: { ...US, confirmations: { 'workAuthorization:US': { answer: true } } } });
  assert.deepEqual([confirmed.policy, confirmed.value], ['auto', true]);
  // A confirmation for one country never answers another.
  assert.equal(ask('Are you authorized to work in the country for which you are applying?',
    { ctx: { jobCountry: 'FR', confirmations: { 'workAuthorization:US': { answer: true } } } }).policy, 'confirm');
  // Declined or unsaved answers are never used.
  assert.equal(ask('Are you authorized to work in the U.S.?', { data: withQ({ declined_questions: ['authorized_to_work_us'] }) }).policy, 'input');
  assert.equal(ask('Are you authorized to work in the U.S.?', { data: withQ({ authorized_to_work_us: null }) }).policy, 'input');
});

test('export control: only from the separate saved answer (never from work authorization), always confirmed', () => {
  const q = 'Are you a U.S. citizen or lawful permanent resident?';
  assert.deepEqual([ask(q).policy, displayOf(ask(q))], ['confirm', 'U.S. citizen']);
  const noExport = { ...student, exportControl: null };
  assert.equal(ask(q, { data: noExport, ctx: { ...US, confirmations: { 'workAuthorization:US': { answer: true } } } }).policy, 'input');
  assert.equal(ask('Do you hold an active security clearance?').policy, 'input');
  assert.equal(ask(q, { ctx: { ...US, confirmations: { 'exportControl:US': { answer: 'us_permanent_resident' } } } }).value, 'us_permanent_resident');
});

test('consent and opt-ins: never chosen by Applyra; only the student decision for this employer is entered', () => {
  for (const label of ['Select YES to receive quick text messages from Example Co regarding interview scheduling',
    'As part of our interview process, we may use AI notetakers to transcribe conversations',
    'Example Co has my consent to contact me about future job opportunities.']) {
    const a = ask(label, { kind: 'checkbox-group' });
    assert.equal(a.policy, 'decision', label);
    const decided = ask(label, { kind: 'checkbox-group', ctx: { ...US, consentDecisions: { [questionKey(label, 'Example Co')]: { decision: 'no' } } } });
    assert.deepEqual([decided.policy, decided.value], ['auto', false]);
  }
  // A decision for one employer is not reused for another (the employer name is part of the key).
  const other = 'Other Corp has my consent to contact me about future job opportunities.';
  assert.notEqual(questionKey(other, 'Other Corp'), questionKey('Example Co has my consent to contact me about future job opportunities.', 'Other Corp'));
});

test('voluntary demographics: only with permission for this application, never inferred', () => {
  assert.equal(ask('Gender').policy, 'never', 'no permission');
  const share = { ...US, shareDisclosures: true };
  assert.equal(ask('Gender', { ctx: share }).kind, 'pattern', 'saved "decline" picks the decline option');
  assert.equal(ask('Veteran Status', { ctx: share }).value, 'not_veteran');
  assert.equal(ask('Are you Hispanic/Latino?', { ctx: share }).policy, 'never', 'blank ethnicity stays blank');
  const asian = { ...student, disclosures: { ...student.disclosures, ethnicity: 'asian' } };
  assert.equal(ask('Are you Hispanic/Latino?', { ctx: share, data: asian }).policy, 'never', '"Asian" does not imply "not Hispanic"');
  const hispanic = { ...student, disclosures: { ...student.disclosures, ethnicity: 'hispanic_latino' } };
  assert.deepEqual([ask('Are you Hispanic/Latino?', { ctx: share, data: hispanic }).policy, ask('Are you Hispanic/Latino?', { ctx: share, data: hispanic }).value], ['auto', true]);
  assert.equal(ask('Do you have a disability?', { ctx: share }).policy, 'never');
});

test('how did you hear: truthful source only; "Other" only when appropriate; otherwise ask', () => {
  const applyra = { ...US, discoverySource: 'applyra' };
  const a = ask('How did you hear about Example Co?', { ctx: applyra });
  // The product is now called Aplyvio; the stored value stays 'applyra' and the old name still matches older forms.
  assert.equal(displayOf(a), 'Aplyvio');
  assert.deepEqual(chooseHowHeardOption(['LinkedIn', 'Aplyvio', 'Other'], a), { index: 1 });
  assert.deepEqual(chooseHowHeardOption(['LinkedIn', 'Applyra', 'Other'], a), { index: 1 });
  assert.equal(chooseHowHeardOption(['LinkedIn', 'Referral', 'Other'], a).index, 2, 'Other when nothing else could describe it');
  const ambiguous = chooseHowHeardOption(['Job Board (Indeed, Monster, etc.)', 'LinkedIn', 'Other'], a);
  assert.deepEqual([ambiguous.index, ambiguous.proposal], [-1, 'Other']);
  assert.equal(chooseHowHeardOption(['LinkedIn', 'Referral'], a).index, -1, 'no truthful option: ask');
  const linkedin = ask('How did you hear about this role?', { ctx: { ...US, discoverySource: 'linkedin' } });
  assert.equal(chooseHowHeardOption(['Job Board', 'LinkedIn', 'Other'], linkedin).index, 1);
  assert.equal(ask('How did you hear about Example Co?').policy, 'input', 'source unknown: ask');
  const saved = { ...student, employerAnswers: [{ employer_name: 'Example Co', how_heard: 'Career fair' }] };
  assert.equal(ask('How did you hear about Example Co?', { data: saved }).value, 'Career fair', 'per-employer saved answer');
});

test('new preference fields: term, end date, work arrangement, onsite, pay, pronunciation, current role', () => {
  assert.equal(termFromTitle('Antenna Intern (Summer 2027)'), 'summer_2027');
  const term = ask('Please confirm the season you are applying for.', { kind: 'combobox', ctx: { ...US, jobTitle: 'Intern (Summer 2027)' } });
  assert.deepEqual([term.policy, term.choices[0]], ['auto', 'Summer 2027']);
  assert.equal(ask('Please confirm the season you are applying for.', { kind: 'select', options: ['Fall 2027', 'Spring 2028'] }).policy, 'input');
  assert.equal(displayOf(ask('When do you plan on ending your internship?')), 'August 20, 2027');
  assert.equal(ask('Please state part-time, full-time or any other work arrangements.').value, 'Full-time, 40 hours per week; open to on-site, hybrid work');
  assert.equal(ask('Are you comfortable working onsite at our Boston office 5 days a week?', { kind: 'radio-group' }).policy, 'auto', 'Boston is confirmed');
  const sf = ask('Are you comfortable with working onsite at our San Francisco HQ 5 days a week?', { kind: 'radio-group', ctx: { ...US, jobLocation: 'San Francisco' } });
  assert.deepEqual([sf.policy, displayOf(sf)], ['confirm', 'Yes']);
  const pay = ask('What are you expecting for your internship stipend?');
  assert.deepEqual([pay.value, pay.review], ['USD 25 per hour (negotiable)', true]);
  assert.equal(ask('What are you expecting for your internship stipend?', { data: withPref({ expected_pay_amount: null }) }).policy, 'input');
  assert.equal(ask('Name Pronunciation | How do you pronounce your name?').value, 'JOR-dun ree-VAIR-uh');
  assert.equal(ask('Current company').value, 'Example State University Robotics Lab');
  const twoJobs = { ...student, entries: [...student.entries, { entry_type: 'internship', title: 'Intern', organization: 'Acme', is_current: true }] };
  assert.equal(ask('Current company', { data: twoJobs }).policy, 'input', 'two current roles: ask which');
  assert.equal(ask('Are you comfortable working onsite 5 days a week?', { data: withPref({ declined_fields: ['onsite_five_days'] }) }).policy, 'input');
});

test('answer library: reused before AI only for equivalent questions in an unchanged context', () => {
  const essay = ask('What is the most impressive thing you have ever accomplished? *', { kind: 'textarea' });
  assert.deepEqual([essay.policy, essay.libraryId], ['auto', 'lib-impressive']);
  assert.equal(ask('Why do you want to work here?', { kind: 'textarea' }).policy, 'ai_draft');
  const entry = (patch = {}) => ({ id: 'x', question_text: 'Why do you want to intern at Acme?', question_key: questionKey('Why do you want to intern at Acme?', 'Acme'),
    answer_text: 'Because…', answer_kind: 'text', scope: 'employer', scope_value: 'Acme', context: {}, provenance: 'ai_draft_edited',
    last_confirmed_at: new Date().toISOString(), ...patch });
  assert.equal(findLibraryAnswer([entry()], 'Why do you want to be an intern at Acme?', { employer: 'Acme' }).status, 'reuse', 'same question, filler words differ');
  assert.equal(findLibraryAnswer([entry()], 'What do you hope to learn as an intern at Acme?', { employer: 'Acme' }).status, 'none', 'different question');
  assert.equal(findLibraryAnswer([entry()], "Why don't you want to intern at Acme?", { employer: 'Acme' }).status, 'none', 'negation changes meaning');
  assert.equal(findLibraryAnswer([entry()], 'Why do you want to intern at ACME? *', { employer: 'ACME' }).status, 'reuse');
  assert.equal(findLibraryAnswer([entry()], 'Why do you want to intern at Globex?', { employer: 'Globex' }).status, 'blocked', 'employer-scoped');
  const termBound = entry({ scope: 'any_employer', scope_value: null, context: { term: 'summer_2027' } });
  assert.equal(findLibraryAnswer([termBound], 'Why do you want to intern at Acme?', { employer: 'Acme', facts: { term: 'summer_2027' } }).status, 'reuse');
  assert.equal(findLibraryAnswer([termBound], 'Why do you want to intern at Acme?', { employer: 'Acme', facts: { term: 'summer_2028' } }).status, 'blocked', 'context changed');
  assert.equal(findLibraryAnswer([entry({ last_confirmed_at: '2024-01-01T00:00:00Z' })], 'Why do you want to intern at Acme?', { employer: 'Acme' }).status, 'reconfirm');
  const choice = entry({ scope: 'any_employer', scope_value: null, answer_kind: 'choice', answer_text: 'Summer 2027' });
  assert.equal(findLibraryAnswer([choice], 'Why do you want to intern at Acme?', { employer: 'Acme', options: ['Fall 2027'] }).status, 'blocked', 'not an option on this form');
  for (const q of ['Do you consent to SMS?', 'Are you authorized to work in the US?', 'Gender', 'Are you a U.S. citizen?']) assert.equal(libraryAllowed(q), false, q);
});

test('previously answered questions keep their intents', () => {
  const sf = { jobCountry: 'US', jobLocation: 'San Francisco', employer: 'Astranis' };
  for (const [label, intent] of [['First Name *', 'firstName'], ['Preferred First Name', 'preferredName'], ['Country *', 'country'], ['Location (City) *', 'location'],
    ['LinkedIn Profile', 'linkedin'], ['Website', 'portfolio'], ['When are you able to join Astranis as an intern? (12 week minimum) *', 'startDate'],
    ['Full name ✱', 'fullName'], ['Language Skill(s) (Check all that apply) ✱', 'languages'],
    ['Please include your intended graduation year for the degree or relevant learning program', 'graduationYear'],
    ['Please include your intended graduation month for the degree or relevant learning program', 'graduationMonth'],
    ['Which university are you currently attending or did you last attend?', 'school']]) {
    const a = ask(label, { ctx: sf });
    assert.deepEqual([a.intent, a.policy], [intent, 'auto'], label);
  }
  assert.equal(matchQuestion({ kind: 'file', label: '', context: 'Autofill from resume Upload file' }, student, {}).policy, 'never');
  assert.equal(matchQuestion({ kind: 'file', label: 'Attach', group: 'Resume/CV', name: 'resume' }, student, {}).intent, 'resume');
  assert.equal(matchQuestion({ kind: 'file', label: 'Attach', group: 'Cover Letter', name: 'cover_letter' }, student, {}).policy, 'ai_draft');
});

test('job country comes from the listing location; ambiguous locations stay unknown', () => {
  assert.equal(jobCountryOf('San Francisco'), 'US'); assert.equal(jobCountryOf('Austin, TX'), 'US');
  assert.equal(jobCountryOf('Paris, France'), 'FR'); assert.equal(jobCountryOf('Singapore'), 'SG');
  assert.equal(jobCountryOf('New York; London'), null); assert.equal(jobCountryOf('Remote'), null);
});

test('school matching handles campuses and punctuation, refuses re-ordered names and ties', () => {
  assert.equal(scoreSchool('Example State University - Main Campus', 'Example State University'), 0.95);
  assert.equal(scoreSchool('The Example State Univ.', 'Example State University'), 1);
  assert.equal(scoreSchool('University of Washington', 'Washington University in St. Louis'), 0);
  assert.equal(scoreSchool('Texas A&M University', 'Texas A and M University'), 1);
  const opts = ['Example State College', 'Example State University - Main Campus', 'University of Example', 'Other (School Not Listed)'];
  assert.equal(bestSchool(opts, 'Example State University').option, 'Example State University - Main Campus');
  assert.equal(bestSchool(['University of California - Berkeley', 'University of California - Davis'], 'University of California').ambiguous.length, 2);
  assert.equal(bestSchool(['Harvard University', 'Other - School Not Listed'], 'Example State University').match, 'other');
  assert.deepEqual(schoolQueries('Example State University'), ['Example State University', 'example', 'ESU']);
});

test('dates parse in every common format', () => {
  const june1 = { y: 2027, m: 6, d: 1 };
  for (const s of ['2027-06-01', '06/01/2027', 'June 1, 2027', 'Jun 1st, 2027', '1 June 2027']) assert.ok(sameDate(s, june1), s);
  assert.equal(parseLooseDates('03/04/2027').length, 2);
  assert.equal(formatDate(june1, patternFromPlaceholder('DD/MM/YYYY')), '01/06/2027');
});

test('checklist counts and orders required work first', () => {
  const c = buildChecklist({ form: { provider: 'x' }, blockedTraffic: ['POST a/b', 'POST a/b'], rows: [
    { question: 'First name', required: true, status: 'filled', value: 'Jordan', source: 'profile.first_name' },
    { question: 'SMS opt-in', required: true, status: 'filled', value: 'No', decidedByStudent: true },
    { question: 'Gender', required: false, status: 'not_auto_answered' },
    { question: 'Essay', required: true, status: 'needs_ai_draft', requiredUnanswered: true },
    { question: 'Contact consent', required: false, status: 'needs_decision' },
    { question: 'Work authorization', required: true, status: 'needs_confirmation', proposedAnswer: 'Yes', requiredUnanswered: true },
    { question: 'Portfolio', required: false, status: 'cleared' },
    { question: 'Résumé text', required: false, status: 'skipped' },
  ] });
  assert.deepEqual(c.counts, { questions: 7, answeredFromApplyra: 2, answeredButCheck: 0, answeredWithStudentDecision: 1, awaitingDecision: 1,
    awaitingConfirmation: 1, needsStudentInput: 0, aiDraftCandidates: 1, aiDraftsAwaitingApproval: 0, notAutoAnswered: 1, failedOrCleared: 1, requiredStillUnanswered: 2 });
  assert.deepEqual(c.reviewItems.map(i => i.question), ['Work authorization', 'Essay', 'Portfolio', 'Contact consent']);
  assert.deepEqual(c.blockedTraffic, ['POST a/b']);
});

test('checkbox lists match whole words only (end-to-end finding: "Java" was ticked for "JavaScript")', () => {
  assert.equal(listOptionMatches('Java', 'JavaScript'), false);
  assert.equal(listOptionMatches('JavaScript', 'Java'), false);
  assert.equal(listOptionMatches('C', 'C++'), false); assert.equal(listOptionMatches('C++', 'C++'), true);
  assert.equal(listOptionMatches('English (ENG)', 'English'), true);
  assert.equal(listOptionMatches('Data analysis', 'Data analysis'), true);
  assert.equal(listOptionMatches('Spanish (SPA)', 'English'), false);
});
