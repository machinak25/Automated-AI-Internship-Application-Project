// Runs the autofill engine on ONE application form in an existing browser context and returns its
// review checklist. Shared by the Browser Use runner and the local fixture test.
import { createHash } from 'node:crypto';
import { autofillPage } from './engine.mjs';
import { buildChecklist } from './checklist.mjs';
import { installGuard } from './guard.mjs';
import { jobCountryOf, termFromTitle } from './question-matcher.mjs';
import { syntheticResumePdf } from '../autofill/synthetic-resume.mjs';
import { resumeStudentOf } from '../autofill/synthetic-applyra-student.mjs';

/** Anti-bot / CAPTCHA / login pages are recorded and never bypassed. */
async function protectionShown(page) {
  const title = await page.title();
  if (/just a moment|attention required|access denied|verify you are human|captcha/i.test(title)) return `anti-bot page: "${title}"`;
  const challenge = page.locator('iframe[title*="challenge" i]:visible, iframe[src*="recaptcha/api2/bframe"]:visible, iframe[src*="hcaptcha"][src*="challenge"]:visible');
  if (await challenge.count()) return 'visible CAPTCHA challenge';
  if (/\/(login|signin|sign_in)\b/i.test(new URL(page.url()).pathname)) return 'login required';
  return null;
}

export function syntheticResume(student) {
  if (!student?.synthetic) throw new Error('Refusing to run with a non-synthetic profile.');
  const resume = syntheticResumePdf(resumeStudentOf(student));
  return { resume, resumeSha: createHash('sha256').update(resume).digest('hex'),
    resumeName: `${student.profile.first_name}-${student.profile.last_name}-Resume.pdf` };
}

/**
 * `session` mirrors one row of application_autofill_sessions: the student's permission to autofill
 * (required: some forms transmit data before submission), how they found the job, confirmations of
 * legal/commitment answers, consent decisions and whether voluntary disclosures may be shared.
 */
/** Matcher context for one application: the job plus the student's per-application session. */
export function ctxFor(target, session = {}) {
  return {
    employer: target.company, jobTitle: target.title, jobLocation: target.location, jobDescription: target.description ?? '',
    jobCountry: target.jobCountry ?? jobCountryOf(target.location),
    facts: { term: termFromTitle(target.title) },
    discoverySource: session.discoverySource ?? null, discoveryDetail: session.discoveryDetail ?? null,
    confirmations: session.confirmations ?? {}, consentDecisions: session.consentDecisions ?? {},
    shareDisclosures: session.shareDisclosures === true,
  };
}

export async function runForm(context, target, { student, session = {}, local = null, screenshot = null, drafter = null, onPage = null, beforeClose = null, resumeFile = null, resumeShare = null, extraUploadOrigins = [] }) {
  if (!student?.synthetic) throw new Error('Refusing to run with a non-synthetic profile.');
  // resumeShare: the student's authorization to send THIS résumé file to THIS employer origin (resume-store.mjs).
  const ctx = { ...ctxFor(target, session), resumeShare };
  const form = { provider: target.provider, company: target.company, title: target.title, url: target.url, jobLocation: target.location, jobCountry: ctx.jobCountry };
  const blocked = []; const notes = [];
  if (!session.autofillPermissionAt) {
    return { ...buildChecklist({ form, rows: [], blockedTraffic: blocked }), stoppedBecause: 'The student has not given permission to autofill this application', notes, rows: [] };
  }
  const page = await context.newPage();
  try {
    const allowed = [];
    await installGuard(page, blocked, local, { allowed,
      share: resumeShare && resumeFile ? { origin: resumeShare.origin, provider: target.provider, bytes: resumeFile.buffer, extraUploadOrigins } : null });
    if (onPage) await onPage(page); // e.g. record every request the page makes
    const res = await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    form.httpStatus = res?.status();
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await page.locator('input, select, textarea').first().waitFor({ timeout: 20_000 }).catch(() => {});
    const before = await protectionShown(page);
    if (before) return { ...buildChecklist({ form, rows: [], blockedTraffic: blocked }), stoppedBecause: `${before} (not bypassed)` };
    const landedOn = page.url();

    const coverLetterName = `${student.profile.first_name}-${student.profile.last_name}-Cover-Letter.pdf`;
    // resumeFile: the student's stored résumé ({ buffer, name }); otherwise a synthetic one is generated.
    const resumeInfo = resumeFile
      ? { resume: resumeFile.buffer, resumeName: resumeFile.name, resumeMimeType: resumeFile.mimeType ?? 'application/pdf', resumeSha: createHash('sha256').update(resumeFile.buffer).digest('hex') }
      : syntheticResume(student);
    const { rows } = await autofillPage(page, { data: student, ctx, coverLetterName, ...resumeInfo,
      // drafter({ question, kind }) -> structured draft for the student to approve (never entered automatically).
      drafter: drafter ? ({ question, kind }) => drafter({ question, kind, job: { company: target.company, title: target.title, location: target.location, description: target.description ?? '' } }) : null });

    const after = await protectionShown(page);
    if (after) notes.push(`after filling: ${after} (not bypassed)`);
    if (beforeClose) notes.push(...((await beforeClose(page)) ?? [])); // independent checks while the page is still open
    if (screenshot) await page.screenshot({ path: screenshot, fullPage: true }).catch(e => notes.push(`screenshot failed: ${e.message.split('\n')[0]}`));
    const checklist = buildChecklist({ form, rows, blockedTraffic: blocked, submitted: false });
    return { ...checklist, stillOnForm: page.url() === landedOn, notes, rows, allowedTransmissions: allowed };
  } catch (error) {
    return { ...buildChecklist({ form, rows: [], blockedTraffic: blocked }), stoppedBecause: error.message.split('\n')[0].slice(0, 200), notes };
  } finally {
    await page.close().catch(() => {});
  }
}
