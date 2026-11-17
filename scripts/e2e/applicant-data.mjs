// Backend profile-data loader for autofill: reads ONE student's saved Applyra data from the database
// as that student (row-level security applies), in the shape the question matcher uses.
// The website's loaders (src/lib/profile.ts, questionnaire.ts, entries.ts, ...) read the same tables
// through supabase-js in the browser; an autofill backend reads them here.
const iso = v => (v instanceof Date ? v.toISOString() : v);
const day = v => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null);
const num = v => (v == null ? null : Number(v));

export async function loadApplicantData({ asStudent, db }, userId) {
  return asStudent(userId, async () => {
    const one = async (sql) => (await db.query(sql, [userId])).rows[0] ?? null;
    const all = async (sql) => (await db.query(sql, [userId])).rows;
    const profile = await one('select * from public.profiles where user_id = $1');
    const questionnaire = await one('select * from public.questionnaire_responses where user_id = $1');
    const preferences = await one('select * from public.application_preferences where user_id = $1');
    if (!profile) throw new Error('No profile for this student');
    return {
      synthetic: /@(example\.edu|applyra-test\.invalid)$/.test(profile.contact_email ?? ''),
      profile: { ...profile, graduation_month: num(profile.graduation_month), graduation_year: num(profile.graduation_year) },
      questionnaire: questionnaire ? { ...questionnaire, earliest_start_date: day(questionnaire.earliest_start_date), hours_per_week: num(questionnaire.hours_per_week) } : { declined_questions: [] },
      preferences: preferences ? { ...preferences, latest_end_date: day(preferences.latest_end_date), expected_pay_amount: num(preferences.expected_pay_amount) } : { declined_fields: [] },
      entries: await all('select * from public.profile_entries where user_id = $1 order by created_at'),
      employerAnswers: await all('select employer_name, previously_worked, how_heard from public.employer_answers where user_id = $1'),
      disclosures: await one('select gender, ethnicity, veteran_status from public.voluntary_disclosures where user_id = $1'),
      workAuthorizations: await all('select country_code, authorized, requires_sponsorship, confirmed_at from public.work_authorizations where user_id = $1'),
      exportControl: await one('select us_person_status, citizenship_countries, confirmed_at from public.export_control_eligibility where user_id = $1'),
      answerLibrary: (await all('select * from public.answer_library where user_id = $1')).map(r => ({ ...r, last_confirmed_at: iso(r.last_confirmed_at) })),
    };
  });
}

/** One application_autofill_sessions row, in the shape runForm expects. */
export async function loadAutofillSession({ asStudent, db }, userId, sessionId) {
  return asStudent(userId, async () => {
    const s = (await db.query('select * from public.application_autofill_sessions where id = $1', [sessionId])).rows[0];
    if (!s) throw new Error('Autofill session not found for this student');
    return { id: s.id, applicationUrl: s.application_url, autofillPermissionAt: iso(s.autofill_permission_at), discoverySource: s.discovery_source, discoveryDetail: s.discovery_detail,
      confirmations: s.legal_confirmations ?? {}, consentDecisions: s.consent_decisions ?? {}, shareDisclosures: s.share_disclosures, status: s.status,
      selectedResumeId: s.selected_resume_id, selectedResumePath: s.selected_resume_path, authorizedOrigin: s.authorized_origin,
      resumeShareAuthorizedAt: iso(s.resume_share_authorized_at) };
  });
}
