// SYNTHETIC test student in Applyra's real storage shape (fictional person: reserved example.edu
// email, 555-01xx phone, fictional school and links). Each key mirrors a Supabase table:
//   profile -> profiles, questionnaire -> questionnaire_responses, preferences -> application_preferences,
//   workAuthorizations -> work_authorizations, exportControl -> export_control_eligibility,
//   entries -> profile_entries, employerAnswers -> employer_answers, disclosures -> voluntary_disclosures,
//   answerLibrary -> answer_library.
import { questionKey } from '../../../src/lib/answer-matching.ts';

const IMPRESSIVE = 'What is the most impressive thing you have ever accomplished?';

export const SYNTHETIC_APPLYRA_STUDENT = Object.freeze({
  synthetic: true,
  profile: Object.freeze({
    full_name: 'Jordan Rivera', first_name: 'Jordan', last_name: 'Rivera', preferred_name: 'Jo',
    contact_email: 'jordan.rivera@example.edu', phone_type: 'mobile', phone_country_code: '+1', phone: '(617) 555-0142',
    city: 'Boston', state: 'MA', country: 'United States',
    school: 'Example State University', degree_level: 'bachelors', academic_year: 'sophomore', major: 'Computer Science',
    graduation_month: 5, graduation_year: 2028,
    linkedin_url: 'https://www.linkedin.com/in/example-synthetic-student',
    github_url: 'https://github.com/example-synthetic-student',
    portfolio_url: 'https://example.com/jordan-rivera',
    availability: ['summer'], work_modes: ['on_site', 'hybrid'],
  }),
  questionnaire: Object.freeze({
    authorized_to_work_us: true, requires_sponsorship: false, work_authorization_notes: null,
    earliest_start_date: '2027-06-01', willing_to_relocate: true, hours_per_week: 40,
    currently_enrolled: true, available_full_term: true,
    technical_skills: 'Data analysis, Tableau', programming_languages: 'Python, SQL, JavaScript', software_tools: 'React, Git',
    languages_spoken: 'English, Spanish',
    declined_questions: [],
  }),
  preferences: Object.freeze({
    target_terms: ['summer_2027'], latest_end_date: '2027-08-20', employment_types: ['full_time'],
    onsite_five_days: true, onsite_confirmed_locations: ['Boston, MA'],
    expected_pay_amount: 25, expected_pay_currency: 'USD', expected_pay_period: 'hour', pay_negotiable: true,
    name_pronunciation: 'JOR-dun ree-VAIR-uh',
    career_goals: 'Build reliable software for space and climate hardware.',
    motivations: 'Seeing my code run on real devices.',
    challenges: 'Rebuilt a failing class project in two weeks after a teammate left.',
    declined_fields: [],
  }),
  // Fictional answers for France so the per-country flow can be exercised (still needs confirmation).
  workAuthorizations: Object.freeze([{ country_code: 'FR', authorized: false, requires_sponsorship: true, confirmed_at: '2026-11-01T00:00:00Z' }]),
  exportControl: Object.freeze({ us_person_status: 'us_citizen', citizenship_countries: ['US'], confirmed_at: '2026-11-01T00:00:00Z' }),
  // Fictional experience. AI drafts may only use what is written here.
  entries: Object.freeze([
    { entry_type: 'work', title: 'Robotics Lab Assistant', organization: 'Example State University Robotics Lab', is_current: true,
      start_month: 9, start_year: 2025, description: 'Write Python scripts that log and plot sensor data from lab robots; maintain the lab\'s Git repository.' },
    { entry_type: 'project', title: 'Campus Events Finder', organization: null, is_current: false, start_month: 1, start_year: 2026, end_month: 5, end_year: 2026,
      description: 'React web app with a Python and SQL backend that lists campus events; about 300 students used it in its first semester.' },
    { entry_type: 'leadership', title: 'Treasurer, Coding Club', organization: 'Example State University', is_current: false,
      start_month: 9, start_year: 2025, end_month: 5, end_year: 2026, description: 'Managed the club budget in a shared spreadsheet and organized two hackathon workshops.' },
    { entry_type: 'accomplishment', title: 'Class demo day winner', organization: 'Example State University', is_current: false,
      start_month: 5, start_year: 2026, description: 'Our team project won first place at the introductory software engineering demo day.' },
  ]),
  employerAnswers: Object.freeze([]),
  disclosures: Object.freeze({ gender: 'decline', ethnicity: null, veteran_status: 'not_veteran' }),
  answerLibrary: Object.freeze([
    { id: 'lib-impressive', question_text: IMPRESSIVE, question_key: questionKey(IMPRESSIVE), answer_text: 'Rebuilt our team project in two weeks after a teammate left, and it won the class demo day. (Synthetic test answer.)',
      answer_kind: 'text', scope: 'any_employer', scope_value: null, context: {}, provenance: 'student_written', last_confirmed_at: '2026-10-01T00:00:00Z' },
  ]),
});

/** A per-application session (application_autofill_sessions) for synthetic tests. */
export function syntheticSession(overrides = {}) {
  return { autofillPermissionAt: '2026-11-14T00:00:00Z', discoverySource: 'applyra', confirmations: {}, consentDecisions: {}, shareDisclosures: false, ...overrides };
}

/** Adapter for the synthetic résumé PDF generator. */
export function resumeStudentOf({ profile: p, questionnaire: q }) {
  return { firstName: p.first_name, lastName: p.last_name, email: p.contact_email, phone: p.phone, university: p.school,
    major: p.major, graduationYear: String(p.graduation_year),
    skills: [q.programming_languages, q.software_tools, q.technical_skills].filter(Boolean).join(', ').split(/\s*,\s*/) };
}
