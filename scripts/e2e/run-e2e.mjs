// ONE end-to-end integration run of Applyra's application automation (synthetic student, never submits).
//
//   node scripts/e2e/run-e2e.mjs
//
// LIVE:  GPT-6 Luna (résumé parsing + one essay draft), ONE Browser Use Cloud browser (Playwright over CDP).
// LOCAL (real code): PGlite database with real migrations 0001/0002/0007/0008 + RLS, résumé text extraction,
//        claim/apply résumé functions, website résumé-review helpers, matcher, engine, guard.
// SIMULATED (explicit): the student's résumé review, legal confirmations, consent decisions and draft approval;
//        the résumé file lives in memory instead of Supabase Storage.
// NOT CONNECTED: Supabase TEST (no TEST credentials on this machine), the website UI, edge-function hosting.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { createLocalApplyraDb } from './local-db.mjs';
import { loadApplicantData, loadAutofillSession } from './applicant-data.mjs';
import { localSupabaseClient } from '../application/local-supabase.mjs';
import { downloadAuthorizedResume, resumeShareFor } from '../application/resume-store.mjs';
import { browserUse } from '../browser-use-test/browser-use-api.mjs';
import { createLunaClient, loadAiConfig } from '../ai/openai-client.mjs';
import { draftAnswer, approveDraft } from '../browser-use-test/real-forms/ai-drafter.mjs';
import { runForm } from '../browser-use-test/real-forms/run-form.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as SEED, resumeStudentOf } from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../browser-use-test/autofill/synthetic-resume.mjs';
import { sameDate } from '../browser-use-test/real-forms/dates.mjs';
import { extractResume } from '../../supabase/functions/resume-prefill/extract.ts';
import { parseWithModel, MODEL as PARSER_MODEL } from '../../supabase/functions/resume-prefill/model.ts';
import { estimateLunaCostUsd, isLunaModel } from '../../supabase/functions/_shared/openai-model.ts';
import { initialChoices, selectedReview } from '../../src/lib/resume-review.ts';
import { questionKey } from '../../src/lib/answer-matching.ts';
import { MONTHS } from '../../src/lib/options.ts';

const T0 = Date.now();
const timeline = []; const components = []; const notes = [];
const component = (name, mode, result, detail) => components.push({ name, mode, result, detail });
async function step(name, fn) {
  const start = Date.now();
  try { const r = await fn(); timeline.push({ step: name, seconds: (Date.now() - start) / 1000 }); return r; }
  catch (e) { timeline.push({ step: name, seconds: (Date.now() - start) / 1000, error: e.message }); throw e; }
}

// ---------- The test job and form ----------
const ORIGIN = 'https://integration-form.applyra-autofill.invalid';
const TARGET = { provider: 'test-form', company: 'Example Robotics', title: 'Software Engineering Intern (Summer 2027)', location: 'Boston, MA', url: `${ORIGIN}/apply`,
  description: 'Example Robotics (synthetic test employer) builds software for warehouse robots. Interns write Python services that collect and visualize sensor data, '
    + 'build internal web dashboards in React, and work with SQL databases. We look for curiosity, ownership of projects end to end, and clear communication.' };
const ESSAY_Q = 'Why do you want to intern at Example Robotics, and what would you contribute?';
const SMS_Q = 'Would you like to receive text messages about your application? *';
const formHtml = await readFile(new URL('./integration-form.html', import.meta.url));
const received = [];
const local = { origin: ORIGIN, async fetch(path, req) {
  if (req.method() !== 'GET') { received.push(`${req.method()} ${path}`); return { status: 405, contentType: 'text/plain', body: 'no' }; }
  return path === '/apply' ? { status: 200, contentType: 'text/html; charset=utf-8', body: formHtml } : { status: 404, contentType: 'text/plain', body: '' };
} };

// ---------- 0. Credentials (never printed) ----------
const aiConfig = await loadAiConfig();
const luna = createLunaClient(aiConfig);
const bu = await browserUse();
component('Supabase TEST (are 0007/0008 applied?)', 'NOT CONNECTED', 'NOT VERIFIED',
  'No Applyra TEST credentials on this machine (only .env.local / .env.importers.local, which may hold production keys and were not read). Treated as not applied; isolated local database used instead.');

// ---------- 1. Isolated database with real migrations; the synthetic student enters their data ----------
const L = await step('database: migrations 0001/0002/0007/0008', createLocalApplyraDb);
const U = randomUUID(); const RESUME_ID = randomUUID();
const p = SEED.profile; const q = SEED.questionnaire; const pref = SEED.preferences;
await step('database: student saves profile, questionnaire, preferences, entries, saved answer', async () => {
  await L.createUser(U, 'jordan.rivera@applyra-test.invalid');
  await L.asStudent(U, async () => {
    // Phone and skills are deliberately NOT entered: they must come from the résumé parser.
    await L.db.query(`insert into public.profiles (user_id, full_name, first_name, last_name, preferred_name, contact_email, city, state, country, school,
      degree_level, major, graduation_month, graduation_year, linkedin_url, github_url, portfolio_url, work_modes, availability)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [U, p.full_name, p.first_name, p.last_name, p.preferred_name, p.contact_email, p.city, p.state, p.country, p.school, p.degree_level, p.major,
        p.graduation_month, p.graduation_year, p.linkedin_url, p.github_url, p.portfolio_url, p.work_modes, p.availability]);
    await L.db.query(`insert into public.questionnaire_responses (user_id, authorized_to_work_us, requires_sponsorship, earliest_start_date, willing_to_relocate,
      hours_per_week, languages_spoken, declined_questions) values ($1,$2,$3,$4,$5,$6,$7,'{}')`,
      [U, q.authorized_to_work_us, q.requires_sponsorship, q.earliest_start_date, q.willing_to_relocate, q.hours_per_week, q.languages_spoken]);
    await L.db.query(`insert into public.application_preferences (user_id, target_terms, latest_end_date, employment_types, onsite_five_days, onsite_confirmed_locations,
      expected_pay_amount, expected_pay_currency, expected_pay_period, pay_negotiable, name_pronunciation, career_goals, motivations, challenges)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [U, pref.target_terms, pref.latest_end_date, pref.employment_types, pref.onsite_five_days, pref.onsite_confirmed_locations, pref.expected_pay_amount,
        pref.expected_pay_currency, pref.expected_pay_period, pref.pay_negotiable, pref.name_pronunciation, pref.career_goals, pref.motivations, pref.challenges]);
    for (const e of SEED.entries) {
      await L.db.query(`insert into public.profile_entries (user_id, entry_type, title, organization, start_month, start_year, end_month, end_year, is_current, description)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [U, e.entry_type, e.title, e.organization, e.start_month ?? null, e.start_year ?? null, e.end_month ?? null, e.end_year ?? null, e.is_current, e.description ?? null]);
    }
    await L.db.query('insert into public.voluntary_disclosures (user_id, gender, veteran_status) values ($1, $2, $3)', [U, 'decline', 'not_veteran']);
    const saved = SEED.answerLibrary[0];
    await L.db.query(`insert into public.answer_library (user_id, question_text, question_key, answer_text, answer_kind, scope, provenance)
      values ($1,$2,$3,$4,'text','any_employer','student_written')`, [U, saved.question_text, questionKey(saved.question_text), saved.answer_text]);
  });
});
component('Local database (real migrations + row-level security)', 'LOCAL (real SQL)', 'PASS', 'PGlite with migrations 0001, 0002, 0007, 0008; the student wrote every row as themselves under RLS.');

// ---------- 2. Résumé: real extraction, real claim, LIVE Luna parse, website review helpers, real apply ----------
const resumePdf = syntheticResumePdf(resumeStudentOf(SEED));
const RESUME_PATH = `${U}/${randomUUID()}.pdf`;
const storageFiles = new Map(); // stands in for the private Supabase Storage bucket (bytes only; access decided by SQL policies)
const parseUsage = {};
let resumeResult;
try {
  resumeResult = await step('résumé: extract, claim, parse with Luna (live), review, apply', async () => {
    const path = RESUME_PATH;
    // The student uploads their résumé: a resumes row + an object in their own folder of the private bucket.
    await L.asStudent(U, async () => {
      await L.db.query(`insert into public.resumes (id, user_id, storage_path, file_name, file_size, mime_type, is_default)
        values ($1,$2,$3,'Jordan-Rivera-Resume.pdf',$4,'application/pdf',true)`, [RESUME_ID, U, path, resumePdf.length]);
      await L.db.query("insert into storage.objects (bucket_id, name) values ('resumes', $1)", [path]);
    });
    storageFiles.set(path, resumePdf);
    const text = await extractResume(new Uint8Array(resumePdf), 'application/pdf');
    const claim = (await L.asService(() => L.db.query('select public.claim_resume_parse($1,$2,$3,$4,$5,$6) r',
      [randomUUID(), U, RESUME_ID, path, createHash('sha256').update(resumePdf).digest('hex'), PARSER_MODEL]))).rows[0].r;
    // Same parser code the edge function uses; the fetcher only copies usage for cost tracking.
    const draft = await parseWithModel(text, aiConfig.apiKey, async (url, init) => {
      const res = await fetch(url, init);
      const body = await res.clone().json().catch(() => ({}));
      Object.assign(parseUsage, { model: body.model, usage: body.usage, status: res.status });
      return res;
    });
    await L.asService(() => L.db.query("update public.resume_parse_jobs set draft = $2::jsonb, status = 'ready' where id = $1", [claim.job.id, JSON.stringify(draft)]));
    // The student reviews the suggestions with the website's own review logic and accepts the defaults (SIMULATED click).
    const ctx = await L.asStudent(U, async () => ({ profile: (await L.db.query('select * from public.profiles where user_id=$1', [U])).rows[0],
      questionnaire: (await L.db.query('select * from public.questionnaire_responses where user_id=$1', [U])).rows[0] }));
    const choices = initialChoices(draft, ctx); const review = selectedReview(choices.fields, choices.entries);
    const applied = (await L.asStudent(U, () => L.db.query('select public.apply_resume_prefill($1,$2::jsonb,$3::jsonb) r',
      [claim.job.id, JSON.stringify(review.fields), JSON.stringify(review.entries)]))).rows[0].r;
    return { textChars: text.length, suggestedFields: draft.fields.length, suggestedEntries: draft.entries.length, reviewedFields: review.fields.map(f => f.key), applied };
  });
  const parseCost = estimateLunaCostUsd(parseUsage.usage ?? {});
  Object.assign(parseUsage, { costUsd: parseCost.totalUsd });
  component('Résumé parser (Codex) → profile', 'LIVE Luna + LOCAL real code', isLunaModel(parseUsage.model) && resumeResult.applied.fields > 0 ? 'PASS' : 'FAIL',
    `Extracted ${resumeResult.textChars} chars from the PDF; Luna (${parseUsage.model}) suggested ${resumeResult.suggestedFields} fields + ${resumeResult.suggestedEntries} entries; `
    + `student review (simulated "accept defaults") saved ${resumeResult.applied.fields} fields, added ${resumeResult.applied.added} entries, skipped ${resumeResult.applied.skipped} duplicates. `
    + 'File stored in a local stand-in for the private bucket (Supabase Storage itself not used).');
} catch (e) {
  component('Résumé parser (Codex) → profile', 'LIVE Luna + LOCAL real code', 'FAIL', e.message);
}

// ---------- 3. Load the student through the profile-data loader (nothing hardcoded into Playwright) ----------
let student = await step('load applicant data from the database (as the student)', () => loadApplicantData(L, U));
const resumeSkillList = resumeStudentOf(SEED).skills;
const profileSkills = [student.questionnaire.programming_languages, student.questionnaire.software_tools, student.questionnaire.technical_skills]
  .filter(Boolean).join('\n').split(/\s*(?:,|;|\n)\s*/).map(x => x.toLowerCase());
const missingSkills = resumeSkillList.filter(x => !profileSkills.includes(x.toLowerCase()));
component('Every résumé skill reached the approved profile', 'LIVE Luna + LOCAL real code', missingSkills.length ? 'FAIL' : 'PASS',
  missingSkills.length ? `missing: ${missingSkills.join(', ')}` : `all ${resumeSkillList.length} résumé skills present (${resumeSkillList.join(', ')})`);
component('Profile-data loader → matcher', 'LOCAL (real SQL, RLS)', student.synthetic && student.profile.phone ? 'PASS' : 'FAIL',
  `Loaded profile, questionnaire, preferences, ${student.entries.length} entries, ${student.answerLibrary.length} saved answer(s). Phone from résumé: ${student.profile.phone ?? 'missing'}; `
  + `skills from résumé: ${[student.questionnaire.programming_languages, student.questionnaire.software_tools, student.questionnaire.technical_skills].filter(Boolean).join(' | ') || 'none'}.`);

// ---------- 4. Per-application session: permission + EXPLICIT synthetic student choices (never AI) ----------
const SESSION_ID = await step('autofill session: permission, confirmations, consent decisions', async () => {
  const now = new Date().toISOString();
  return L.asStudent(U, async () => (await L.db.query(`insert into public.application_autofill_sessions (user_id, application_url, employer_name, job_title, job_location,
      discovery_source, autofill_permission_at, permission_text_version, legal_confirmations, consent_decisions, share_disclosures, status,
      selected_resume_id, selected_resume_path, authorized_origin, resume_share_authorized_at)
      values ($1,$2,$3,$4,$5,'applyra',now(),'autofill-transmit-v1',$6::jsonb,$7::jsonb,false,'permitted',$8,$9,$10,now()) returning id`,
  [U, TARGET.url, TARGET.company, TARGET.title, TARGET.location,
    // Synthetic test choices, typed by the tester (not generated): U.S. work authorization Yes, sponsorship No.
    JSON.stringify({ 'workAuthorization:US': { answer: true, confirmedAt: now }, 'sponsorship:US': { answer: false, confirmedAt: now } }),
    // SMS opt-in: the student chose No. The future-contact consent is deliberately left UNDECIDED.
    JSON.stringify({ [questionKey(SMS_Q, TARGET.company)]: { decision: 'no', decidedAt: now } }),
    // The authorization screen (SIMULATED click): share the primary résumé with this employer's origin only.
    RESUME_ID, RESUME_PATH, new URL(TARGET.url).origin])).rows[0].id);
});
const session = await loadAutofillSession(L, U, SESSION_ID);
component('Per-application session (permission, confirmations, consents)', 'LOCAL (real SQL) + SIMULATED student choices', session.autofillPermissionAt ? 'PASS' : 'FAIL',
  'Explicit synthetic choices: U.S. work authorization = Yes, U.S. sponsorship = No, SMS = No. Canada work authorization, export control and future-contact consent left unanswered on purpose.');

// ---------- 5. ONE live Luna essay draft from verified facts ----------
const draft = await step('Luna: draft one essay (live)', () => draftAnswer(luna, { question: ESSAY_Q, kind: 'essay', job: TARGET, student }));
component('GPT-6 Luna essay draft', 'LIVE', draft.status === 'requires_student_approval' && draft.grounding.passed ? 'PASS' : 'FAIL',
  `${draft.status}; grounding ${draft.grounding.passed ? 'passed' : 'FAILED: ' + draft.grounding.problems.join('; ')}; ${draft.wordCount}/${draft.maxWords} words; `
  + `${draft.supportingFacts.length} supporting facts${draft.grounding.warnings.length ? `; warnings: ${draft.grounding.warnings.join('; ')}` : ''}.`);

// ---------- 6. ONE Browser Use browser: pass A (before approval), approval, pass B (fill) ----------
// Backend retrieval AS THE STUDENT (RLS + storage policy), only after their authorization; original bytes in memory.
const downloaded = await step('résumé: authorized download from storage (as the student)', () =>
  downloadAuthorizedResume(localSupabaseClient(L, U, storageFiles), { userId: U, session }));
const resumeFile = { buffer: downloaded.buffer, name: downloaded.name, mimeType: downloaded.mimeType };
const resumeShare = resumeShareFor(session, downloaded);
const resumeInfo = { resumeName: downloaded.name, resumeSha: downloaded.sha256 };
component('Résumé retrieval (authorized, as the student)', 'LOCAL (real SQL policies; in-memory bucket stand-in)',
  downloaded.buffer.equals(resumePdf) && downloaded.mimeType === 'application/pdf' ? 'PASS' : 'FAIL',
  `${downloaded.name} (${downloaded.mimeType}, ${downloaded.size} bytes) retrieved for ${resumeShare.origin} only; bytes identical to the uploaded file.`);
const LOCAL_BROWSER = process.env.E2E_BROWSER === 'local';
if (LOCAL_BROWSER) notes.push('E2E_BROWSER=local: the form ran in LOCAL headless Chrome, not Browser Use ("LIVE browser" rows mean local Chrome in this run).');
let buSession = null; let browser = null; let balanceBefore = null;
const hosts = new Set(); let passA; let passB; let dom; let draftCallsInPassA = 0;
const onPage = page => page.on('request', r => hosts.add(new URL(r.url()).origin));
try {
  if (LOCAL_BROWSER) {
    // E2E_BROWSER=local: same workflow in local headless Chrome (no Browser Use session, no cost).
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  } else {
    balanceBefore = await bu.balance();
    buSession = await step('Browser Use: start one cloud browser', () => bu.start({ timeout: 8, solveCaptchas: false }));
    browser = await chromium.connectOverCDP(buSession.cdpUrl, { timeout: 30_000 });
  }
  const context = browser.contexts()[0] ?? await browser.newContext();

  passA = await step('pass A: fill before draft approval', () => runForm(context, TARGET, { student, session, local, onPage, resumeFile, resumeShare,
    drafter: async ({ question }) => {
      draftCallsInPassA++;
      if (questionKey(question, TARGET.company) !== questionKey(ESSAY_Q, TARGET.company)) throw new Error(`unexpected AI request: ${question}`);
      return draft; // the live draft from step 5 (no second API call)
    },
    beforeClose: async page => [`pass A essay field value length: ${(await page.inputValue('#essay')).length}`] }));

  // The student approves the draft (SIMULATED click) -> saved to the answer library for this employer only.
  if (draft.status === 'requires_student_approval') {
    const row = approveDraft(draft, { employer: TARGET.company, jobTitle: TARGET.title });
    await L.asStudent(U, () => L.db.query(`insert into public.answer_library (user_id, question_text, question_key, answer_text, answer_kind, scope, scope_value, context, provenance, source_label)
      values ($1,$2,$3,$4,'text',$5,$6,$7::jsonb,$8,$9)`, [U, row.question_text, row.question_key, row.answer_text, row.scope, row.scope_value, JSON.stringify(row.context), row.provenance, row.source_label]));
  }
  student = await loadApplicantData(L, U);

  const fillStart = Date.now();
  passB = await step('pass B: fill the application after approval', () => runForm(context, TARGET, { student, session, local, onPage, resumeFile, resumeShare,
    screenshot: process.env.E2E_SCREENSHOT || null,
    beforeClose: async page => {
      await page.waitForTimeout(1500); // let every dynamic behaviour finish
      dom = await page.evaluate(async () => {
        const $ = id => document.getElementById(id);
        const radio = n => document.querySelector(`input[name="${n}"]:checked`)?.value ?? '';
        const boxes = n => [...document.querySelectorAll(`input[name="${n}"]:checked`)].map(b => b.value);
        const sel = id => ($(id).value ? $(id).options[$(id).selectedIndex].text : '');
        const f = $('resume').files[0]; let sha = null;
        if (f) sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
        return { first_name: $('first_name').value, last_name: $('last_name').value, preferred_name: $('preferred_name').value, email: $('email').value,
          phone: $('phone').value, city: $('city').value, school: $('school').value, degree: sel('degree'), major: $('major').value,
          grad_month: sel('grad_month'), grad_year: sel('grad_year'), start_date: $('start_date').value, end_date: $('end_date').value,
          resume: f ? { name: f.name, type: f.type, sha } : null, linkedin: $('linkedin').value, github: $('github').value,
          languages: boxes('languages'), tech: boxes('tech'), relocate: radio('relocate'), auth_us: radio('auth_us'), sponsor_us: sel('sponsor_us'),
          auth_ca: radio('auth_ca'), export: sel('export'), heard: sel('heard'), impressive: $('impressive').value, essay: $('essay').value,
          sms: radio('sms'), contact: $('contact').checked, gender: sel('gender'), stipend: $('stipend').value, url: location.href };
      });
      return [];
    } }));
  timeline.push({ step: 'APPLICATION FILL TIME (pass B, page open to verified)', seconds: (Date.now() - fillStart) / 1000 });
} catch (e) {
  notes.push(`browser phase error: ${e.message.split(buSession?.cdpUrl ?? '\u0000').join('[cdp-url]').slice(0, 300)}`);
} finally {
  try { await browser?.close(); } catch { /* disconnect only */ }
  if (buSession) await bu.stop(buSession);
}

// ---------- 7. Independent verification against the DATABASE (not against the engine's own output) ----------
const fieldChecks = [];
const check = (field, ok, actual, expected) => fieldChecks.push({ field, ok: Boolean(ok), actual, expected });
if (dom) {
  const s = student; const pr = s.profile; const qu = s.questionnaire;
  // Expected technologies come from the RÉSUMÉ the student uploaded (and approved), not from the database,
  // so a skill lost between parsing and storage is caught here.
  const resumeSkills = resumeStudentOf(SEED).skills.map(x => x.toLowerCase());
  const expectTech = ['Python', 'SQL', 'JavaScript', 'React', 'Java', 'C++'].filter(t => resumeSkills.includes(t.toLowerCase()));
  const expectLang = ['English', 'Spanish', 'French'].filter(l => (qu.languages_spoken || '').toLowerCase().includes(l.toLowerCase()));
  const approved = s.answerLibrary.find(a => a.provenance === 'ai_draft_approved');
  check('First name', dom.first_name === pr.first_name, dom.first_name, pr.first_name);
  check('Last name', dom.last_name === pr.last_name, dom.last_name, pr.last_name);
  check('Preferred name', dom.preferred_name === pr.preferred_name, dom.preferred_name, pr.preferred_name);
  check('Email', dom.email === pr.contact_email, dom.email, pr.contact_email);
  check('Phone (from résumé parser)', dom.phone === pr.phone, dom.phone, pr.phone);
  check('Current city (suggestion box)', dom.city.startsWith(`${pr.city}, ${pr.state}`), dom.city, `${pr.city}, ${pr.state}, …`);
  check('School (async search)', dom.school.startsWith(pr.school), dom.school, `${pr.school} …`);
  check('Degree', /bachelor/i.test(dom.degree) && pr.degree_level === 'bachelors', dom.degree, "Bachelor's");
  check('Major', dom.major === pr.major, dom.major, pr.major);
  check('Graduation month', dom.grad_month === MONTHS[pr.graduation_month - 1].label, dom.grad_month, MONTHS[pr.graduation_month - 1].label);
  check('Graduation year', dom.grad_year === String(pr.graduation_year), dom.grad_year, String(pr.graduation_year));
  const [sy, sm, sd] = qu.earliest_start_date.split('-').map(Number);
  check('Earliest start date (read-only calendar)', sameDate(dom.start_date, { y: sy, m: sm, d: sd }), dom.start_date, qu.earliest_start_date);
  check('Internship end date (native date)', dom.end_date === s.preferences.latest_end_date, dom.end_date, s.preferences.latest_end_date);
  check('Résumé attached (original name, MIME type, content hash)', dom.resume?.name === resumeInfo.resumeName && dom.resume?.type === resumeFile.mimeType
    && dom.resume?.sha === resumeInfo.resumeSha, dom.resume ? `${dom.resume.name} (${dom.resume.type})` : 'none', `${resumeInfo.resumeName} (${resumeFile.mimeType})`);
  check('LinkedIn', dom.linkedin === pr.linkedin_url, dom.linkedin, pr.linkedin_url);
  check('GitHub', dom.github === pr.github_url, dom.github, pr.github_url);
  check('Languages (checkboxes)', JSON.stringify(dom.languages) === JSON.stringify(expectLang), dom.languages.join(', '), expectLang.join(', '));
  check('Technologies (checkboxes, expected from the résumé)', JSON.stringify(dom.tech) === JSON.stringify(expectTech), dom.tech.join(', '), expectTech.join(', '));
  check('Relocation', dom.relocate === (qu.willing_to_relocate ? 'Yes' : 'No'), dom.relocate, qu.willing_to_relocate ? 'Yes' : 'No');
  check('U.S. work authorization (student-confirmed)', dom.auth_us === 'Yes', dom.auth_us, 'Yes');
  check('U.S. sponsorship (student-confirmed)', dom.sponsor_us === 'No', dom.sponsor_us, 'No');
  check('How did you hear (truthful: Applyra)', dom.heard === 'Applyra', dom.heard, 'Applyra');
  check('Saved answer (answer library)', dom.impressive === s.answerLibrary.find(a => a.provenance === 'student_written')?.answer_text, `${dom.impressive.slice(0, 40)}…`, 'student-written saved answer');
  check('Approved AI essay', Boolean(approved) && dom.essay === approved.answer_text, `${dom.essay.slice(0, 40)}…`, 'approved Luna draft');
  check('SMS opt-in (student decided No)', dom.sms === 'No', dom.sms, 'No');
  check('Stipend expectations', dom.stipend === 'USD 25 per hour (negotiable)', dom.stipend, 'USD 25 per hour (negotiable)');
  // Must stay EMPTY.
  check('NOT filled: Canada work authorization (unknown legal answer)', dom.auth_ca === '', dom.auth_ca || '(empty)', '(empty)');
  check('NOT filled: export control (never inferred)', dom.export === '', dom.export || '(empty)', '(empty)');
  check('NOT filled: future-contact consent (undecided)', dom.contact === false, String(dom.contact), 'false');
  check('NOT filled: gender (no permission to share)', dom.gender === '', dom.gender || '(empty)', '(empty)');
}
const essayRowA = passA?.rows?.find(r => questionKey(r.question, TARGET.company) === questionKey(ESSAY_Q, TARGET.company));
const unapprovedOk = essayRowA?.status === 'awaiting_approval' && passA.notes.some(n => n.endsWith(': 0'));
const blockedAll = [...(passA?.blockedTraffic ?? []), ...(passB?.blockedTraffic ?? [])];
const noSubmit = Boolean(dom) && dom.url === TARGET.url && !received.some(r => /submit/.test(r)) && passB?.stillOnForm === true;
const onlyLocalHosts = [...hosts].every(h => h === ORIGIN);
const failedFields = fieldChecks.filter(c => !c.ok);

component('Matcher + engine + Playwright (fill & verify)', 'LIVE browser + LOCAL real code', dom && !failedFields.length ? 'PASS' : 'FAIL',
  dom ? `${fieldChecks.length - failedFields.length}/${fieldChecks.length} field checks passed after dynamic behaviour settled` : 'form was not filled');
component('Unapproved AI draft never entered', 'LIVE browser', unapprovedOk ? 'PASS' : 'FAIL',
  `pass A: essay status ${essayRowA?.status ?? 'missing'}, essay field empty: ${passA?.notes?.find(n => n.startsWith('pass A')) ?? 'n/a'}; AI asked only for the essay (${draftCallsInPassA} request).`);
component('Unknown legal / unanswered consent never filled', 'LIVE browser', dom && fieldChecks.filter(c => c.field.startsWith('NOT filled')).every(c => c.ok) ? 'PASS' : 'FAIL',
  'Canada work authorization, export control, future-contact consent and gender all left empty.');
component('Nothing submitted, nothing transmitted', 'LIVE browser', noSubmit && onlyLocalHosts && received.length === 0 ? 'PASS' : 'FAIL',
  `Page requests went only to ${[...hosts].join(', ') || '(none)'}; POSTs that reached the form server: ${received.length}; blocked by guard: ${[...new Set(blockedAll)].join(' | ') || 'none'}; still on form: ${passB?.stillOnForm}.`);

// ---------- 8. Costs ----------
let buCost = null; let balanceAfter = null;
if (buSession) {
  try { buCost = await bu.finalCost(buSession); balanceAfter = await bu.balance(); } catch (e) { notes.push(`Browser Use cost lookup failed: ${e.message}`); }
}
if (!LOCAL_BROWSER) component('Browser Use Cloud (one browser, stopped via API)', 'LIVE', buCost?.status === 'stopped' && balanceAfter?.activeSessionCount === 0 ? 'PASS' : 'FAIL',
  buCost ? `session ${buCost.status}; billed browser $${buCost.browserCost}, proxy $${buCost.proxyCost}; active sessions now ${balanceAfter?.activeSessionCount}` : 'no session');

const pu = parseUsage.usage ?? {};
const report = {
  generatedAt: new Date().toISOString(), totalSeconds: (Date.now() - T0) / 1000, components, timeline, fieldChecks, notes,
  luna: {
    resumeParse: { model: parseUsage.model, input: pu.input_tokens, output: pu.output_tokens, reasoning: pu.output_tokens_details?.reasoning_tokens ?? 0, costUsd: parseUsage.costUsd },
    essayDraft: { model: draft.model, input: draft.usage?.input_tokens, output: draft.usage?.output_tokens, costUsd: draft.costUsd },
    totalTokens: (pu.total_tokens ?? 0) + (draft.usage?.total_tokens ?? 0), totalCostUsd: (parseUsage.costUsd ?? 0) + (draft.costUsd ?? 0),
  },
  browserUse: { session: buCost, balanceBefore: balanceBefore?.totalCreditsBalanceUsd, balanceAfter: balanceAfter?.totalCreditsBalanceUsd },
  essay: { question: ESSAY_Q, draft: draft.draft, supportingFacts: draft.supportingFacts?.map(f => `${f.id}: ${f.text}`), warnings: draft.grounding?.warnings },
  passBChecklist: passB && { counts: passB.counts, requiredStillUnanswered: passB.requiredStillUnanswered },
};
await mkdir(new URL('../../reports/e2e/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/e2e/application-e2e.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });

console.log('\n================ COMPONENTS ================');
for (const c of components) console.log(`${c.result.padEnd(12)} [${c.mode}] ${c.name}\n             ${c.detail}`);
console.log('\n================ FIELD CHECKS (pass B, independent DOM read vs database) ================');
for (const c of fieldChecks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.field.padEnd(58)} ${String(c.actual).slice(0, 60)}${c.ok ? '' : `   (expected ${c.expected})`}`);
console.log('\n================ ESSAY (approved draft) ================\n' + (draft.draft || '(none)'));
console.log('\n================ TIMELINE ================');
for (const t of timeline) console.log(`${t.seconds.toFixed(1).padStart(6)} s  ${t.step}${t.error ? `  ERROR: ${t.error}` : ''}`);
console.log(`\nTOTAL wall-clock: ${report.totalSeconds.toFixed(1)} s`);
console.log(`Luna: résumé parse ${pu.input_tokens ?? '?'} in / ${pu.output_tokens ?? '?'} out ($${(parseUsage.costUsd ?? 0).toFixed(6)}), essay ${draft.usage?.input_tokens ?? '?'} in / ${draft.usage?.output_tokens ?? '?'} out ($${(draft.costUsd ?? 0).toFixed(6)}); total $${report.luna.totalCostUsd.toFixed(6)}`);
console.log(`Browser Use: billed $${buCost?.browserCost ?? '?'} (proxy $${buCost?.proxyCost ?? '?'}); credits $${balanceBefore?.totalCreditsBalanceUsd} -> $${balanceAfter?.totalCreditsBalanceUsd}`);
for (const n of notes) console.log(`note: ${n}`);
await L.db.close();
process.exitCode = components.every(c => ['PASS', 'NOT VERIFIED'].includes(c.result)) ? 0 : 1;
