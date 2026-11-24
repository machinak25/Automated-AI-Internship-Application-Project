import { jobCountryOf, termFromTitle } from '../../../scripts/browser-use-test/real-forms/question-matcher.mjs';
// One-click apply worker. Each call does a bounded slice of work on one run, then saves where it is:
//   preparing/ready_to_resume -> applying (open form, fill, attach résumé) -> submit -> confirm -> submitted
//   applying -> needs_attention (a required question has no truthful saved answer: asked in the In Progress tab)
//   applying -> captcha_required (a person must complete a challenge in Live Browser) -> applying -> ...
// The cloud browser keeps the half-filled form between calls; if it is gone, the next call re-opens the form and
// refills it from saved data. Submission is never retried blindly: the click is recorded first, and an unknown
// outcome becomes "submission_uncertain", never "submitted".
// deno-lint-ignore-file no-explicit-any
import { inventoryInPage, autofillPage, readComboboxOptions, verifyInPage, fillAnswer, polarity } from '../../../scripts/browser-use-test/real-forms/engine.mjs';
import { decide, optionsOf, questionKind, conditionalTrigger, STANDING_VERSION, type Decision, type MissingQuestion, type Standing } from './policy.ts';
import { questionIdentity } from './identity.ts';
import { matchRejectedFields, preserveCompletedFields } from './recovery.ts';
import { detectBlocker, tagSubmitInPage, submitGuardScript, allowSubmit, waitForOutcome, challengeInPage, type Outcome } from './page-ops.ts';
import { hostAllowed, inScope, afterSubmitAllowed, PARSE_OR_AUTOFILL, type RunTarget, type HostPolicy } from './targets.ts';
import type { Cloud } from './cloud.ts';
import type { EligibilityDecision } from './eligibility-policy.ts';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import type { Field, StudentAnswer } from './policy.ts';
import { findLibraryAnswer, libraryAllowed, type LibraryEntry } from '../../../src/lib/answer-matching.ts';

export const ACTIVE = ['preparing', 'applying', 'captcha_required', 'needs_attention', 'ready_to_resume'];
export const FINAL = new Set(['submitted', 'failed', 'submission_uncertain', 'cancelled']);

export type Run = {
  application_mode?: 'manual' | 'batch' | 'automatic';
  batch_id?: string | null;
  id: string; user_id: string; internship_id: string | null; target_key: string; kind: 'employer' | 'controlled_test';
  provider: string; company: string; title: string; location: string | null; application_url: string; status: string; stage: string;
  progress: { steps?: number; retries?: number; doneIds?: string[]; [key: string]: unknown }; missing_questions: MissingQuestion[]; answers: Record<string, StudentAnswer>;
  resume_id: string | null; resume_name: string | null; resume_sha256: string | null; submit_attempted_at: string | null;
  submit_clicks: number; browser_sessions: number; browser_cost_usd: number; created_at: string; updated_at?: string; error_code?: string | null;
};
export type WorkerRow = { run_id: string; user_id: string; cloud_id: string | null; cloud_expires_at: string | null; next_wake_at: string | null };
export type ResumeFile = { buffer: Uint8Array & { fill: (n: number) => unknown }; name: string; mimeType: string; sha256: string };
export type Db = {
  claim(runId: string, token: string, seconds: number): Promise<boolean>;
  release(runId: string, token: string, nextWake: string | null): Promise<void>;
  getRun(runId: string): Promise<Run | null>;
  /** Conditional update: only while the run is not cancelled/finished. Returns the new row or null. */
  updateRun(runId: string, patch: Partial<Run> & Record<string, unknown>): Promise<Run | null>;
  /** Records the submit attempt BEFORE the click. False if another click is not allowed. */
  markSubmitAttempt(runId: string): Promise<boolean>;
  worker(runId: string): Promise<WorkerRow>;
  setWorker(runId: string, patch: Partial<WorkerRow>): Promise<void>;
  clearBrowser(runId: string, expectedCloudId: string): Promise<boolean>;
  claimBrowser(runId: string, token: string, global: number, minutes: number): Promise<boolean>;
  reserveBudget(keys: string[], amount: number, limits: number[], seconds: number): Promise<boolean>;
  refundBudget(keys: string[], amount: number): Promise<void>;
  access(userId: string): Promise<string>;
  standing(userId: string): Promise<Standing | null>;
  target(run: Run): Promise<RunTarget>;
  checkEligibility(run: Run): Promise<EligibilityDecision>;
  applicant(userId: string, standing: Standing): Promise<unknown>;
  answerLibrary(userId: string): Promise<LibraryEntry[]>;
  resume(userId: string, resumeId: string): Promise<ResumeFile>;
  testReceipt(id: string): Promise<{ id: string; resume_sha256: string | null; created_at: string; variant: string } | null>;
  /** Private, backend-only cost/timing telemetry for one run (read-modify-write under the run lease). */
  updateTelemetry?(runId: string, fn: (t: Telemetry) => Telemetry): Promise<void>;
  /** The student's OTHER paused (needs_attention) applications that still hold a cloud browser. */
  idleBrowsers(userId: string, exceptRunId: string): Promise<{ run: Run; worker: WorkerRow }[]>;
};
export type Config = {
  budgetMs: number; browserMinutes: number; globalBrowsers: number; maxBrowsersPerRun: number; maxSteps: number;
  minutesPerUserDay: number; minutesGlobalDay: number; idleBrowserMs: number;
  employerSubmission: 'held' | 'enabled'; hosts: HostPolicy;
  /** Real postings the owner approved for submission one by one (internship ids). Everything else stays held. */
  approvedSubmissions?: ReadonlySet<string>;
  /** Accounts whose own Apply click authorizes submitting that one real posting (owner-only). Empty = held. */
  employerSubmitUsers?: ReadonlySet<string>;
  /** Exact extra upload hosts per ATS (e.g. an observed Ashby storage bucket). */
  extraUploadHosts?: Record<string, string[]>;
  /** Server switch for AI-written answers (each student must also opt in). Off unless explicitly enabled. */
  aiAnswers?: boolean;
  /** Automatic applications require explicit server enablement. */
  automaticApplyEnabled?: boolean;

};
export type Deps = { db: Db; cloud: Cloud; connect: (cdpUrl: string) => Promise<Browser>; config: Config; log?: (event: string, fields?: Record<string, unknown>) => void   /** Grounded answer writer (OpenAI), present only when the server enables it. */
  ai?: { draft(args: { question: string; maxWords: number; target: RunTarget; data: unknown }): Promise<{ text: string | null; missing: string[] }> };
  /** Accumulates stage durations into the run's private telemetry. */
  timer?: <T>(stage: string, fn: () => Promise<T>) => Promise<T>;
};

export type Telemetry = {
  sessions?: { id: string; startedAt: string; endedAt?: string; minutes?: number; usd?: number | null }[];
  stagesMs?: Record<string, number>; humanWaitMs?: number; pausedAt?: string | null; pauses?: number; retries?: number;
  ai?: { calls: number; model?: string; inputTokens: number; outputTokens: number; usd: number };
};
export class ApplyError extends Error {
  code: string; status: 'failed' | 'needs_attention';
  constructor(code: string, status: 'failed' | 'needs_attention', message: string) { super(message); this.code = code; this.status = status; }
}
const stop = (code: string, status: 'failed' | 'needs_attention', message: string) => new ApplyError(code, status, message);
const iso = (ms: number) => new Date(ms).toISOString();

/** Run one bounded slice of work. Returns whether another slice should follow straight away. */
export async function workStep(runId: string, deps: Deps): Promise<{ chain: boolean }> {
  const { db, config } = deps; const log = deps.log ?? (() => {});
  const started = Date.now();
  const left = () => config.budgetMs - (Date.now() - started);
  const token = crypto.randomUUID();
  if (!(await db.claim(runId, token, Math.ceil(config.budgetMs / 1000) + 45))) return { chain: false };
  let browser: Browser | null = null; let nextWake: string | null = null; let chain = false;
  try {
    const run = await db.getRun(runId);
    if (!run) return { chain: false };
    const w = await db.worker(runId);
    if (FINAL.has(run.status)) { await closeCloud(deps, run, w); return { chain: false }; }
    if (run.status === 'needs_attention') {
      // Waiting for the student. An idle browser is closed to stop spending; Save & Resume re-opens and refills.
      if (w.cloud_id && (!w.next_wake_at || Date.parse(w.next_wake_at) <= Date.now())) await closeCloud(deps, run, w);
      else nextWake = w.next_wake_at;
      return { chain: false };
    }
    const steps = Number(run.progress?.steps ?? 0) + 1;
    if (steps > config.maxSteps) throw stop('too_many_attempts', 'failed', 'Aplyvio stopped after too many attempts. Nothing more will be tried for this application.');
    await db.updateRun(run.id, { progress: { ...run.progress, steps } });
    run.progress = { ...run.progress, steps };
    if (deps.db.updateTelemetry && ['ready_to_resume', 'applying'].includes(run.status)) await deps.db.updateTelemetry(run.id, t => t.pausedAt
      ? { ...t, humanWaitMs: (t.humanWaitMs ?? 0) + Math.max(0, Date.now() - Date.parse(t.pausedAt)), pausedAt: null } : t).catch(() => {});
    const result = await advance(run, w, deps, token, left, b => { browser = b; });
    if (deps.db.updateTelemetry && ['needs_attention', 'captcha_required'].includes(String(result.status))) await deps.db.updateTelemetry(run.id, t => t.pausedAt ? t
      : { ...t, pausedAt: new Date().toISOString(), pauses: (t.pauses ?? 0) + 1 }).catch(() => {});
    chain = result.chain; nextWake = result.wake ?? null;
    log('apply_step', { status: result.status ?? run.status, chain });
  } catch (e) {
    const err = e instanceof ApplyError ? e : null;
    log('apply_step_error', { code: err?.code ?? 'automation_error' });
    const run = await db.getRun(runId).catch(() => null);
    if (run && !FINAL.has(run.status)) {
      const retries = Number(run.progress?.retries ?? 0);
      if (!err && !run.submit_attempted_at && retries < 2) {
        // An unexpected browser/network problem before submitting: try again from where the form is.
        await db.updateRun(run.id, { status: 'applying', stage: 'retrying', progress: { ...run.progress, retries: retries + 1 } });
        await db.updateTelemetry?.(run.id, t => ({ ...t, retries: (t.retries ?? 0) + 1 })).catch(() => {});
        chain = true;
      } else if (run.submit_attempted_at && !err) {
        await db.updateRun(run.id, { status: 'submission_uncertain', stage: 'stopped', error_code: 'outcome_unknown', finished_at: iso(Date.now()),
          message: 'Aplyvio pressed Submit but could not confirm whether the employer received the application. It will not be submitted again. Check your email for a confirmation.' });
        await closeCloud(deps, run, await db.worker(run.id)).catch(() => {});
      } else {
        const failure = err ?? stop('automation_error', 'needs_attention', 'Something went wrong while applying. Nothing was submitted. Press Retry to try again.');
        await db.updateRun(run.id, { status: failure.status, stage: 'stopped', error_code: failure.code, message: failure.message,
          ...(failure.status === 'failed' ? { finished_at: iso(Date.now()) } : {}) });
        if (failure.status === 'failed') await closeCloud(deps, run, await db.worker(run.id)).catch(() => {});
      }
    }
  } finally {
    try { await Promise.race([(browser as Browser | null)?.close(), new Promise(r => setTimeout(r, 3000))]); } catch { /* disconnect only; the cloud browser stays */ }
    await db.release(runId, token, nextWake);
  }
  return { chain };
}

type StepResult = { chain: boolean; wake?: string | null; status?: string };

async function advance(run: Run, w: WorkerRow, deps: Deps, token: string, left: () => number, keep: (b: Browser) => void): Promise<StepResult> {
  const { db, config } = deps;
  const save = async (patch: Record<string, unknown>) => {
    const next = await db.updateRun(run.id, patch);
    if (!next) throw stop('cancelled', 'failed', 'This application was cancelled.');
    Object.assign(run, next); return run;
  };

  // 1. Still allowed? (beta access, standing authorization, the posting itself, the résumé chosen at the click)
  const access = await db.access(run.user_id);
  if (access !== 'allowed') throw stop('beta_access_ended', 'failed', 'Apply with Aplyvio is not available for this account. Nothing was submitted.');
  const standing = await db.standing(run.user_id);
  if (!standing || standing.version !== STANDING_VERSION || !standing.auto_submit)
    throw stop('authorization_missing', 'failed', 'Your one-click apply authorization was turned off, so Aplyvio stopped. Nothing was submitted.');
  const mode = run.application_mode ?? 'manual';

  if (mode === 'automatic' &&
      config.automaticApplyEnabled !== true)
    throw stop('automatic_mode_disabled', 'needs_attention',
      'Automatic applications are disabled by the server.');


  if (!['manual', 'batch', 'automatic'].includes(mode))
    throw stop('invalid_application_mode', 'failed',
      'Invalid application mode.');

  if (mode === 'batch' && standing.batch_apply_enabled !== true)
    throw stop('batch_authorization_missing', 'failed',
      'Batch application authorization is disabled.');

  if (mode === 'automatic' && standing.automatic_apply_enabled !== true)
    throw stop('automatic_authorization_missing', 'failed',
      'Automatic application authorization is disabled.');

  const target = await db.target(run);
  if (!run.resume_id) throw stop('resume_missing', 'failed', 'No résumé was selected for this application.');

  // Recheck eligibility before resuming an employer application.
  // Never restart an application whose submission is uncertain.
  if (run.kind === 'employer' &&
      (!run.submit_attempted_at || run.status === 'captcha_required')) {
    const eligibility = await db.checkEligibility(run);

    if (!eligibility.allowed) {
      if (run.submit_attempted_at ||
          run.stage === 'captcha_after_submit') {
        await save({
          status: 'submission_uncertain',
          stage: 'stopped',
          error_code: eligibility.code,
          finished_at: iso(Date.now()),
          message: 'Eligibility could not be confirmed after a submission attempt. Aplyvio will not submit again. Check the employer for confirmation.',
        });

        await closeCloud(deps, run, w);
        return { chain: false, status: 'submission_uncertain' };
      }

      throw stop(
        eligibility.code,
        'failed',
        `${eligibility.message} Application stopped before submission.`
      );
    }
  }

  // 2. A browser: the one holding this application if it is still alive, otherwise a new one (bounded by limits).
  const timed = deps.timer ?? (async <T>(_s: string, fn: () => Promise<T>) => await fn());
  const session = await timed('browser', () => ensureBrowser(run, w, deps, token));
  if ('wait' in session) {
    // All browsers busy: wait here a little (cheap), then hand over to the next slice / the 30-second tick.
    await save({ stage: 'waiting_for_browser' });
    await new Promise(r => setTimeout(r, Math.min(15_000, Math.max(0, left() - 20_000))));
    return { chain: left() > 30_000, wake: iso(Date.now() + 15_000) };
  }
  if ('gone' in session) {
    if (run.status === 'captcha_required') throw stop('captcha_timeout', 'needs_attention',
      'The verification was not completed before the browser closed. Nothing was submitted. Press Retry and complete the check in Live Browser.');
    // Submit was pressed and the browser that could show the result is gone: never refill and submit again.
    await save({ status: 'submission_uncertain', stage: 'stopped', error_code: 'outcome_unknown', finished_at: iso(Date.now()),
      message: 'Aplyvio pressed Submit but the browser closed before the employer’s answer could be read. It will not be submitted again. Check your email for a confirmation.' });
    return { chain: false, status: 'submission_uncertain' };
  }
  const browser = await deps.connect(session.cdpUrl);
  keep(browser);
  const context = browser.contexts()[0] ?? await browser.newContext();
  const guard = { submitting: Boolean(run.submit_attempted_at), blocked: new Set<string>() };
  await installGuard(context, target, guard, { ...config.hosts, extraHosts: config.extraUploadHosts?.[target.provider] ?? [] });
  await context.addInitScript(submitGuardScript);
  const pages = context.pages();
  const page = pages[0] ?? await context.newPage();
  for (const extra of pages.slice(1)) await extra.close().catch(() => {});
  page.setDefaultTimeout(8000);
  for (const frame of page.frames()) await frame.evaluate(submitGuardScript).catch(() => {});

  // 3. Waiting for the student to complete a CAPTCHA in Live Browser.
  if (run.status === 'captcha_required') {
    const human = await waitForHuman(page, () => left() < 12_000);
    if (human === 'waiting') return { chain: true, status: 'captcha_required' };
    const afterSubmit = run.stage === 'captcha_after_submit';
    await save({ status: 'applying', stage: 'resuming_after_captcha', message: null });
    if (afterSubmit) {
      // The challenge appeared after the submit click: its completion often finishes the submission by itself.
      guard.submitting = true; await allowSubmit(page, true);
      const outcome = await waitForOutcome(page, target.provider, String(run.progress.formUrl ?? page.url()), 12_000, () => left() < 6_000);
      if (outcome.state !== 'pending' || !outcome.formPresent) {
        if (outcome.state !== 'captcha' && outcome.state !== 'errors') { await db.updateRun(run.id, { submit_attempted_at: iso(Date.now()) }); run.submit_attempted_at = iso(Date.now()); }
        return await settle(outcome, run, target, page, deps, save, left);
      }
      guard.submitting = false; await allowSubmit(page, false); // still on the form, unsent: the normal path submits it
    }
  } else if (run.submit_attempted_at) {
    // 4. A previous slice clicked Submit and stopped before seeing the result. Look, never click again blindly.
    const outcome = await waitForOutcome(page, target.provider, String(run.progress.formUrl ?? ''), 8_000, () => left() < 6_000);
    return await settle(outcome, run, target, page, deps, save, left);
  }

  // 5. Open the employer's application page (a fresh browser), or continue on the one already filled.
  if (!inScope(page.url(), target, config.hosts)) {
    await save({ status: 'applying', stage: 'opening' });
    const response = await timed('navigation', () => page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 35_000 }).catch(() => null));
    if (response && response.status() >= 400 && response.status() !== 403) throw stop('posting_unavailable', 'failed', 'The employer’s application page is not available. Nothing was submitted.');
    await page.locator('input, select, textarea').first().waitFor({ timeout: 15_000 }).catch(() => {});
    if (!inScope(page.url(), target, config.hosts)) {
      const blocked = await detectBlocker(page);
      if (blocked?.kind === 'captcha') return await enterCaptcha(run, save, 'captcha_on_open');
      throw stop('employer_redirect', 'needs_attention', 'The employer’s page moved away from the application. Nothing was submitted.');
    }
  }
  const blocker = await detectBlocker(page);
  if (blocker?.kind === 'captcha') return await enterCaptcha(run, save, 'captcha_on_open');
  if (blocker) throw stop(`employer_${blocker.kind}`, blocker.kind === 'closed' ? 'failed' : 'needs_attention', `${blocker.detail}. Nothing was submitted.`);

  // 6. Fill everything that has a truthful answer; collect what does not.
  await save({ status: 'applying', stage: 'filling', message: null, error_code: null });
  const data = await db.applicant(run.user_id, standing);
  const library = await db.answerLibrary(run.user_id);
  const resume = await db.resume(run.user_id, run.resume_id);
  try {
    if (run.resume_sha256 && resume.sha256 !== run.resume_sha256)
      throw stop('resume_changed', 'needs_attention', 'Your résumé file changed after you clicked Apply. Nothing was submitted. Apply again to use the current file.');
    const filled = await fillForm(page, run, target, data, standing, resume, save, left, deps, library);
    if (guard.blocked.size) await save({ progress: { ...run.progress, blockedHosts: [...guard.blocked] } });
    if (filled.yielded) return { chain: true, status: 'applying' };
    if (filled.uploadProblem) throw stop('resume_upload_failed', 'needs_attention', `${filled.uploadProblem} Nothing was submitted.`);
    if (filled.missing.length) {
      await save({ status: 'needs_attention', stage: 'waiting_for_answers', missing_questions: filled.missing, error_code: 'questions_need_answers',
        message: `${filled.missing.length} question${filled.missing.length === 1 ? '' : 's'} need${filled.missing.length === 1 ? 's' : ''} your answer. The form is kept as filled.` });
      return { chain: false, wake: iso(Date.now() + config.idleBrowserMs), status: 'needs_attention' };
    }
  } finally { resume.buffer.fill(0); }

  // 7. Real employers stay held before the final click until the owner enables employer submission.
  const ownerApproved = Boolean(run.internship_id && config.approvedSubmissions?.has(run.internship_id));
  // The student's Apply click authorizes submission only if it was recorded as doing so at the click AND the account
  // is still allowed now (removing it from the list holds every application immediately).
  const clickAuthorized = run.progress?.clickAuthorizedSubmission === true && Boolean(config.employerSubmitUsers?.has(run.user_id));
  if (run.kind === 'employer' && config.employerSubmission !== 'enabled' && !ownerApproved && !clickAuthorized) {
    await save({ status: 'needs_attention', stage: 'held_before_submit', error_code: 'submission_held', missing_questions: [],
      message: 'Filled and checked, but not submitted: during the private beta, submission to real employers needs the owner’s approval for each posting.' });
    await closeCloud(deps, run, await db.worker(run.id));
    return { chain: false, status: 'needs_attention' };
  }

  // 8. A challenge in the form itself (e.g. an "I'm not a robot" box) is completed by the student first.
  const challenge = await page.evaluate(challengeInPage).catch(() => ({ waiting: false }));
  if (challenge.waiting) return await enterCaptcha(run, save, 'captcha_before_submit');
  if (left() < 40_000) return { chain: true, status: 'applying' };

  // Recheck current authorization immediately before submission.
  if (mode === 'automatic' &&
      config.automaticApplyEnabled !== true)
    throw stop('automatic_mode_disabled', 'needs_attention',
      'Automatic applications are disabled by the server.');

  const latestStanding = await db.standing(run.user_id);

  if (!latestStanding || latestStanding.version !== STANDING_VERSION || !latestStanding.auto_submit)
    throw stop('authorization_revoked', 'needs_attention',
      'Application authorization was revoked. Nothing was submitted.');

  if (mode === 'batch' && latestStanding.batch_apply_enabled !== true)
    throw stop('batch_authorization_revoked', 'needs_attention',
      'Batch authorization was revoked. Nothing was submitted.');

  if (mode === 'automatic' && latestStanding.automatic_apply_enabled !== true)
    throw stop('automatic_authorization_revoked', 'needs_attention',
      'Automatic authorization was revoked. Nothing was submitted.');

  // 9. Submit once, then look for the employer's confirmation.
  if (run.kind === 'employer') await save({ progress: { ...run.progress, submissionAuthority: clickAuthorized ? 'student_apply_click' : ownerApproved ? 'owner_posting_approval' : 'employer_submission_enabled' } });
  return await timed('submit', () => submitOnce(page, run, target, guard, deps, save, left));
}

async function ensureBrowser(run: Run, w: WorkerRow, deps: Deps, token: string): Promise<{ cdpUrl: string } | { wait: true } | { gone: true }> {
  const { db, cloud, config } = deps;
  if (w.cloud_id && w.cloud_id !== 'pending' && w.cloud_expires_at && Date.parse(w.cloud_expires_at) > Date.now() + 20_000) {
    const s = await cloud.get(w.cloud_id).catch(() => null);
    if (s?.status === 'active' && s.cdpUrl) return { cdpUrl: s.cdpUrl };
  }
  if (w.cloud_id) { await closeCloud(deps, run, w).catch(() => {}); }
  // The browser holding a CAPTCHA (or an unconfirmed submission) is gone: never refill and resubmit silently.
  if (run.status === 'captcha_required' || run.submit_attempted_at) return { gone: true };
  if (run.browser_sessions >= config.maxBrowsersPerRun)
    throw stop('browser_limit_reached', 'failed', 'Aplyvio reached the browser limit for this application. Nothing was submitted.');
  if (!(await db.claimBrowser(run.id, token, config.globalBrowsers, config.browserMinutes))) {
    // A browser kept open for the same student's paused application is released (that application refills
    // automatically when it resumes), so a new Apply click never waits behind it.
    // Only a browser paused for more than 3 minutes: a student answering In Progress right now keeps their filled form.
    const idle = (await db.idleBrowsers(run.user_id, run.id).catch(() => [])).filter(x => Date.now() - Date.parse(x.run.updated_at ?? x.run.created_at) > 180_000);
    for (const x of idle) await closeCloud(deps, x.run, x.worker).catch(() => {});
    if (!idle.length || !(await db.claimBrowser(run.id, token, config.globalBrowsers, config.browserMinutes))) return { wait: true };
  }
  const ok = await db.reserveBudget(['browser_minutes:global', `browser_minutes:user:${run.user_id}`], config.browserMinutes,
    [config.minutesGlobalDay, config.minutesPerUserDay], 86_400);
  if (!ok) {
    await db.setWorker(run.id, { cloud_id: null, cloud_expires_at: null });
    throw stop('spending_limit_reached', 'failed', 'Today’s browser spending limit was reached. Nothing was submitted. Try again tomorrow.');
  }
  let s;
  try { s = await cloud.start(config.browserMinutes, run.id); }
  catch {
    // Creation may have succeeded despite a lost response. Keep the pending slot until the provider timeout.
    throw stop('browser_unavailable', 'needs_attention', 'The browser could not be confirmed. Nothing was submitted. Wait for its timeout before retrying.');
  }
  await db.setWorker(run.id, { cloud_id: s.id, cloud_expires_at: s.timeoutAt ?? iso(Date.now() + config.browserMinutes * 60_000) });
  await db.updateTelemetry?.(run.id, t => ({ ...t, sessions: [...(t.sessions ?? []), { id: s.id, startedAt: iso(Date.now()) }].slice(-10) })).catch(() => {});
  await db.updateRun(run.id, { browser_sessions: run.browser_sessions + 1, progress: { ...run.progress, doneIds: [] } });
  run.browser_sessions += 1; run.progress = { ...run.progress, doneIds: [] };
  if (!s.cdpUrl) throw stop('browser_unavailable', 'needs_attention', 'The application browser could not be reached. Nothing was submitted. Press Retry.');
  return { cdpUrl: s.cdpUrl };
}

export async function closeCloud(deps: Deps, run: Run, w: WorkerRow) {
  if (!w.cloud_id) return;
  if (w.cloud_id === 'pending' && Date.parse(w.cloud_expires_at ?? '') > Date.now()) throw new Error('browser_cleanup_pending');
  // Preserve the worker ID, concurrency slot and reserved budget when STOP cannot be confirmed.
  const cost = w.cloud_id === 'pending' ? null : await deps.cloud.stop(w.cloud_id);
  // Cancel, the worker and the timer can all confirm STOP concurrently. Only one may refund this reservation.
  if (!(await deps.db.clearBrowser(run.id, w.cloud_id))) return;
  // Minutes reserved for this browser but not used go back to today's budget.
  const reserved = deps.config.browserMinutes, ends = Date.parse(w.cloud_expires_at ?? '');
  if (w.cloud_id !== 'pending' && Number.isFinite(ends)) {
    const used = Math.ceil(Math.max(0, Date.now() - (ends - reserved * 60_000)) / 60_000);
    if (reserved - used > 0) await deps.db.refundBudget(['browser_minutes:global', `browser_minutes:user:${run.user_id}`], reserved - used).catch(() => {});
  }
  if (cost) await deps.db.updateRun(run.id, { browser_cost_usd: Number(run.browser_cost_usd ?? 0) + cost }).catch(() => null);
  await deps.db.updateTelemetry?.(run.id, t => ({ ...t, sessions: (t.sessions ?? []).map(x => x.id === w.cloud_id && !x.endedAt
    ? { ...x, endedAt: iso(Date.now()), minutes: Math.round((Date.now() - Date.parse(x.startedAt)) / 600) / 100, usd: cost } : x) })).catch(() => {});
}

/** Network policy for every tab while connected: the employer's ATS (or the test form), its upload storage and
 * CAPTCHA providers only. Before the submit click the top-level page cannot leave the application itself. */
async function installGuard(context: BrowserContext, target: RunTarget, guard: { submitting: boolean; blocked?: Set<string> }, hosts: HostPolicy) {
  await context.route('**/*', async route => {
    const req = route.request(); let u: URL;
    try { u = new URL(req.url()); } catch { return route.abort(); }
    const local = hosts.testOrigin && u.origin === new URL(hosts.testOrigin).origin;
    if ((u.protocol !== 'https:' && !local) || u.username || u.password || (u.port && !local)) return route.abort();
    // Hostnames only (never paths or queries) of what the policy refused, to diagnose ATS upload/storage hosts.
    if (!hostAllowed(u.hostname, target, hosts)) { if (guard.blocked && guard.blocked.size < 25) guard.blocked.add(`${req.method()} ${u.hostname}`); return route.abort(); }
    let top = false; try { top = req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame(); } catch { return route.abort(); }
    if (top && !(guard.submitting ? afterSubmitAllowed(u.href, target, hosts) : inScope(u.href, target, hosts))) return route.abort();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && PARSE_OR_AUTOFILL.test(u.pathname)) return route.abort();
    return route.continue();
  });
}

async function waitForHuman(page: Page, outOfTime: () => boolean): Promise<'solved' | 'waiting'> {
  while (!outOfTime()) {
    const c = await page.evaluate(challengeInPage);
    if (!c.waiting) { await page.waitForTimeout(1500); if (!(await page.evaluate(challengeInPage)).waiting) return 'solved'; }
    await page.waitForTimeout(2000);
  }
  return 'waiting';
}

async function enterCaptcha(run: Run, save: (p: Record<string, unknown>) => Promise<Run>, stage: string): Promise<StepResult> {
  await save({ status: 'captcha_required', stage, error_code: null,
    message: 'A human-verification check appeared. Open Live Browser and complete it; Aplyvio then continues automatically.' });
  return { chain: true, status: 'captcha_required' };
}

type Filled = { missing: MissingQuestion[]; uploadProblem: string | null; yielded: boolean };
const norm = (t: string) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const WORD_LIMIT = /(\d{2,4})\s*(?:-|\s)?\s*(?:word|words)\b|max(?:imum)?\.?\s*(\d{2,4})\s*words/i;
const CHAR_LIMIT = /(\d{2,5})\s*(?:characters|chars)\b/i;
/** Word budget for a written answer: the employer's stated limit, else the field's character limit, else 150. */
export function wordBudget(wording: string, maxLength?: number) {
  const w = WORD_LIMIT.exec(wording); const c = CHAR_LIMIT.exec(wording);
  const fromWords = w ? Number(w[1] ?? w[2]) : Infinity;
  const fromChars = Math.min(c ? Number(c[1]) : Infinity, maxLength ?? Infinity);
  return Math.max(25, Math.min(fromWords * 0.9, Number.isFinite(fromChars) ? Math.floor(fromChars / 7) : Infinity, 150));
}
async function fillForm(page: Page, run: Run, target: RunTarget, data: unknown, standing: Standing, resume: ResumeFile,
  save: (p: Record<string, unknown>) => Promise<Run>, left: () => number, deps: Deps, library: LibraryEntry[]): Promise<Filled> {
  const done = new Set<string>(run.progress?.doneIds ?? []);
  const seen = new Set<string>(); const missing = new Map<string, MissingQuestion>();
  const failures: Record<string, number> = { ...(run.progress?.fillFailures as Record<string, number> ?? {}) };
  let uploadProblem: string | null = null; let yielded = false; let total = 0;
  const share = { origin: new URL(page.url()).origin, fileName: resume.name, sha256: resume.sha256 };
  const timed = deps.timer ?? (async <T>(_s: string, fn: () => Promise<T>) => await fn());
  const aiOn = Boolean(deps.ai) && deps.config.aiAnswers === true && (standing as Standing & { ai_written_answers?: boolean }).ai_written_answers === true;
  const answers = { ...(run.answers ?? {}) } as Record<string, StudentAnswer & { source?: string }>;
  for (let pass = 0; pass < 3 && !yielded; pass++) {
    const fields: Field[] = await timed('discovery', () => page.evaluate(inventoryInPage));
    if (!fields.length) throw stop('no_supported_form', 'needs_attention', 'Aplyvio could not find the application form on the employer’s page. Nothing was submitted.');
    if (fields.length > 150) throw stop('form_too_large', 'needs_attention', 'This application form is too large for automatic filling. Nothing was submitted.');
    total = Math.max(total, fields.length);
    const decisions = new Map<string, Decision>();
    const decideAll = () => { for (const f of fields) { const d = decide(f, data, target, standing, answers); decisions.set(d.id, d); } };
    decideAll();

    // Reuse only current, approved, context-matching answers for ordinary questions.
    // Never override an explicit run answer or any protected policy category.
    let reused = false;
    for (const d of decisions.values()) {
      if (answers[d.id] || done.has(d.id) || d.action !== 'missing') continue;
      if (!['input', 'essay'].includes(d.category)) continue;
      if (!['text', 'textarea', 'select', 'radio-group', 'button-group'].includes(d.field.kind)) continue;
      if (!libraryAllowed(d.wording)) continue;

      const match = findLibraryAnswer(library, d.wording, {
        employer: target.company,
        jobCountry: jobCountryOf(target.location ?? ''),
        facts: { term: termFromTitle(target.title) },
        options: optionsOf(d.field),
      });

      if (match.status !== 'reuse') continue;
      answers[d.id] = {
        value: match.answer,
        at: new Date().toISOString(),
        source: 'approved_library',
      };
      reused = true;
    }
    if (reused) { await save({ answers }); decideAll(); }

    // Searchable dropdowns show no options until opened: read them only where an answer depends on them.
    const needChoices = fields.filter(f => f.kind === 'combobox' && !f.choices && (() => { const d = decisions.get(questionIdentity(f));
      return d && !seen.has(d.id) && !done.has(d.id) && (d.action === 'missing' || d.category === 'consent'
        || (d.category === 'demographic' && standing.demographic_mode === 'decline')); })());
    if (needChoices.length) {
      await timed('discovery', async () => { for (const f of needChoices) {
        const choices = await readComboboxOptions(page, page.locator(`[data-applyra-af="${f.af[0]}"]`));
        if (choices && choices.length <= 300) f.choices = choices;
      } });
      decideAll();
    }
    // Open-ended questions: an AI draft grounded in the résumé and profile, only with the student's opt-in.
    if (aiOn) {
      const essays = [...decisions.values()].filter(d => d.action === 'missing' && d.category === 'essay' && !answers[d.id] && !seen.has(d.id)).slice(0, 8);
      for (const d of essays) {
        if (left() < 50_000) { yielded = true; break; }
        const drafted = await timed('ai', () => deps.ai!.draft({ question: d.wording, maxWords: wordBudget(d.wording, d.field.maxLength), target, data })).catch(() => null);
        if (drafted?.text) { answers[d.id] = { value: drafted.text, at: new Date().toISOString(), source: 'ai' }; }
        else if (d.missing) d.missing.reason = drafted?.missing?.length ? `Not enough saved information to write this truthfully: ${drafted.missing.join('; ').slice(0, 240)}`
          : 'Aplyvio’s writing assistant was unavailable; please answer this one.';
      }
      if (essays.some(d => answers[d.id])) { await save({ answers }); decideAll(); }
    }
    const fresh = [...decisions.values()].filter(d => !seen.has(d.id));
    if (!fresh.length) break;
    // A question already completed in this browser (e.g. before a pause) is never asked again.
    for (const d of fresh) { seen.add(d.id); if (d.action === 'missing' && d.missing && !done.has(d.id)) missing.set(d.id, d.missing); }
    const order: string[] = [];
    const result = await timed('fill', () => (autofillPage as unknown as (page: unknown, options: Record<string, unknown>) => Promise<{ rows: { status: string; reason?: string; requiredUnanswered?: boolean; upload?: {status: string} }[] }>)(page, { data, ctx: { resumeShare: share }, resume: resume.buffer, resumeName: resume.name,
      resumeSha: resume.sha256, resumeMimeType: resume.mimeType, coverLetterName: 'Cover-Letter.pdf',
      resolveAnswer: (field: Field) => {
        const id = questionIdentity(field); order.push(id);
        const d = decisions.get(id);
        if (!d || d.action !== 'fill' || done.has(id) || !fresh.includes(d)) return { intent: d?.category ?? 'other', policy: 'skip', reason: d?.reason ?? 'not in this pass' };
        if (left() < 45_000) { yielded = true; return { intent: d.category, policy: 'skip', reason: 'continued in the next slice' }; }
        return d.answer;
      } }));
    for (const [i, row] of result.rows.entries()) {
      const id = order[i]; const d = id ? decisions.get(id) : null; if (!d) continue;
      const ok = ['filled', 'filled_review'].includes(row.status) || (row.upload && ['uploaded_confirmed', 'attached_pending_submit'].includes(row.upload.status));
      if (ok) { done.add(id); missing.delete(id); continue; }
      if (d.category === 'resume' && d.action === 'fill' && !done.has(id)) {
        uploadProblem = row.reason ? `Résumé upload problem: ${String(row.reason).slice(0, 200)}` : 'The résumé could not be attached.';
        continue;
      }
      if (d.action === 'fill' && answers[id] && row.status === 'failed') {
        // A student's (or approved AI) answer that the page refused: never loop on it. Second failure = clear diagnostic and stop.
        failures[id] = (failures[id] ?? 0) + 1;
        if (failures[id] >= 2) {
          await save({ progress: { ...run.progress, fillFailures: failures } });
          throw stop('field_fill_failed', 'needs_attention', `Aplyvio could not enter your answer “${String(answers[id].value).slice(0, 80)}” for “${d.wording.slice(0, 140)}”${row.reason ? ` (${String(row.reason).slice(0, 200)})` : ''}. Nothing was submitted. Please report this question.`);
        }
      }
      if (row.requiredUnanswered && !missing.has(id) && !done.has(id) && !yielded && d.category !== 'conditional') {
        const kind = d.field.kind === 'checkbox-group' && (d.field.options?.length ?? 0) === 1 ? 'consent' : d.field.kind === 'checkbox-group' ? 'checkboxes'
          : (d.field.kind === 'radio-group' || d.field.kind === 'button-group') ? 'radio' : d.field.kind;
        if (d.field.kind === 'combobox' && !d.field.choices) {
          const choices = await readComboboxOptions(page, page.locator(`[data-applyra-af="${d.field.af[0]}"]`));
          if (choices && choices.length <= 300) d.field.choices = choices;
        }
        missing.set(id, { id, wording: d.wording, kind, required: true, options: kind === 'consent' ? [] : optionsOf(d.field),
          category: d.category === 'saved' ? 'input' : d.category,
          reason: d.action === 'fill' ? `Aplyvio’s saved answer did not fit this question${row.reason ? ` (${String(row.reason).slice(0, 160)})` : ''}. Choose the employer’s option below.` : 'The employer requires an answer here',
          proposed: null, reusable: !['consent', 'legal', 'demographic', 'file'].includes(d.category) && kind !== 'consent' });
      }
    }
    // Follow-up questions, decided from what the parent question now actually holds.
    if (!yielded) await timed('fill', async () => {
      const list = [...decisions.values()];
      for (const d of list.filter(x => x.category === 'conditional' && !done.has(x.id))) {
        const trigger = conditionalTrigger(d.wording)!;
        const idx = fields.findIndex(f => questionIdentity(f) === d.id);
        const parent = [...fields.slice(0, idx)].reverse().find(f => !conditionalTrigger(String(f.label ?? '')) && ['select', 'combobox', 'radio-group', 'checkbox-group', 'button-group'].includes(f.kind));
        const value = parent ? String((await page.evaluate(verifyInPage, { af: parent.af, kind: parent.kind })).actual ?? '') : '';
        const applies = trigger === 'other' ? /\bother\b/i.test(value) : polarity(value) === trigger;
        if (applies) {
          const real = decide({ ...d.field, label: `${d.field.label ?? ''}` }, data, target, standing, answers);
          const given = answers[d.id];
          if (given) { const r = await fillAnswer(page, d.field, { intent: 'conditional', policy: 'auto', kind: 'text', value: String(given.value) }, { resume: null, resumeName: null }).catch(() => null); if (r) done.add(d.id); }
          else if (d.field.required) missing.set(d.id, { id: d.id, wording: d.wording, kind: d.field.kind === 'textarea' ? 'textarea' : 'text', required: true, options: [],
            category: 'input', reason: `Follow-up to “${String(parent?.label ?? 'the previous question').slice(0, 80)}”, which is “${value.slice(0, 60)}”`, proposed: null, reusable: real.missing?.reusable ?? false });
        } else if (d.field.required && parent && value) {
          // The employer marks it required although it does not apply: state that truthfully instead of inventing an answer.
          const r = await fillAnswer(page, d.field, { intent: 'conditional', policy: 'auto', kind: 'text', value: 'N/A' }, { resume: null, resumeName: null }).catch(() => null);
          if (r) done.add(d.id);
        } else done.add(d.id);
      }
    });
    await save({ progress: { ...run.progress, doneIds: [...done], filled: done.size, total, missing: missing.size, fillFailures: failures } });
  }
  // One entry per question even if the page repeats a label (e.g. Lever's duplicated upload labels).
  const unique = new Map<string, MissingQuestion>();
  for (const q of missing.values()) { const key = `${norm(q.wording)}|${q.kind}|${q.options.join('|')}`; if (!unique.has(key)) unique.set(key, q); }
  return { missing: [...unique.values()], uploadProblem, yielded };
}

async function submitOnce(page: Page, run: Run, target: RunTarget, guard: { submitting: boolean }, deps: Deps,
  save: (p: Record<string, unknown>) => Promise<Run>, left: () => number): Promise<StepResult> {
  const tagged = await page.evaluate(tagSubmitInPage);
  if (!tagged.ok) throw stop('submit_button_not_found', 'needs_attention', `Aplyvio could not find a single Submit button (${tagged.reason}). Nothing was submitted.`);
  const formUrl = page.url();
  await save({ stage: 'submitting', progress: { ...run.progress, formUrl } });
  // Recheck saved eligibility immediately before an employer submission.
  if (run.kind === 'employer') {
    const eligibility = await deps.db.checkEligibility(run);

    if (!eligibility.allowed) {
      throw stop(
        eligibility.code,
        'failed',
        `${eligibility.message} Nothing was submitted.`
      );
    }
  }

  // Recheck authorization immediately before submission.
  const latestAccess = await deps.db.access(run.user_id);
  if (latestAccess !== 'allowed')
    throw stop('beta_access_ended', 'failed',
      'Account access was revoked. Nothing was submitted.');

  const latestStanding = await deps.db.standing(run.user_id);

  if (!latestStanding ||
      latestStanding.version !== STANDING_VERSION ||
      !latestStanding.auto_submit)
    throw stop('authorization_missing', 'failed',
      'Application authorization was revoked. Nothing was submitted.');

  const mode = run.application_mode ?? 'manual';

  if (mode === 'automatic' &&
      deps.config.automaticApplyEnabled !== true)
    throw stop('automatic_mode_disabled', 'needs_attention',
      'Automatic applications are disabled by the server.');


  if (!['manual', 'batch', 'automatic'].includes(mode))
    throw stop('invalid_application_mode', 'failed',
      'Invalid application mode. Nothing was submitted.');

  if (mode === 'batch' &&
      latestStanding.batch_apply_enabled !== true)
    throw stop('batch_authorization_missing', 'failed',
      'Batch authorization was revoked. Nothing was submitted.');

  if (mode === 'automatic' &&
      latestStanding.automatic_apply_enabled !== true)
    throw stop('automatic_authorization_missing', 'failed',
      'Automatic authorization was revoked. Nothing was submitted.');

  // Recorded BEFORE the click, so a crash can never lead to a second, blind submission.
  if (!(await deps.db.markSubmitAttempt(run.id))) throw stop('submit_limit', 'needs_attention', 'Aplyvio will not press Submit again for this application.');
  run.submit_attempted_at = iso(Date.now());
  guard.submitting = true;
  await allowSubmit(page, true);
  await page.locator('[data-aplyvio-submit]').first().click({ timeout: 10_000 });
  const outcome = await waitForOutcome(page, target.provider, formUrl, 30_000, () => left() < 6_000);
  return await settle(outcome, run, target, page, deps, save, left);
}

async function settle(outcome: Outcome, run: Run, target: RunTarget, page: Page, deps: Deps,
  save: (p: Record<string, unknown>) => Promise<Run>, left: () => number): Promise<StepResult> {
  const { db } = deps;
    if (outcome.state === 'confirmed') {
    const evidence: Record<string, unknown> = {
      ...outcome.evidence,
      verifiedAt: iso(Date.now()),
      verificationVersion: 2,
    };
    if (run.kind === 'controlled_test') {
      // The controlled form's server keeps a receipt: the submission counts only if it really arrived with this résumé.
      const receipt = outcome.evidence.receipt ? await db.testReceipt(outcome.evidence.receipt) : null;
      const sameResume = receipt && receipt.resume_sha256 === run.resume_sha256;
      const fresh = receipt && Date.parse(receipt.created_at) >= Date.parse(run.submit_attempted_at ?? run.created_at) - 60_000;
      if (!sameResume || !fresh) {
        await save({ status: 'submission_uncertain', stage: 'stopped', error_code: 'receipt_mismatch', finished_at: iso(Date.now()),
          message: 'A confirmation page appeared, but the test server’s receipt did not match this application.' });
        await closeCloud(deps, run, await db.worker(run.id));
        return { chain: false, status: 'submission_uncertain' };
      }
      evidence.kind = 'server_receipt'; evidence.receiptVerified = true; evidence.resumeVerified = true;
    }
    await save({ status: 'submitted', stage: 'done', submitted_at: iso(Date.now()), confirmation: evidence, error_code: null,
      missing_questions: [], finished_at: iso(Date.now()), message: 'Submitted. The employer confirmed it received your application.' });
    await closeCloud(deps, run, await db.worker(run.id));
    return { chain: false, status: 'submitted' };
  }
  if (outcome.state === 'captcha') {
    // The challenge holds the submission back; it is not sent until the student completes it.
    await db.updateRun(run.id, { submit_attempted_at: null }); run.submit_attempted_at = null;
    await save({ status: 'captcha_required', stage: 'captcha_after_submit',
      message: 'A human-verification check appeared when submitting. Open Live Browser and complete it; Aplyvio then finishes automatically.' });
    return { chain: true, status: 'captcha_required' };
  }
  if (outcome.state === 'errors') {
    await allowSubmit(page, false);

    const fields: Field[] = await page
      .evaluate(inventoryInPage)
      .catch(() => []);

    const match = matchRejectedFields(fields, outcome.invalid);

    const rejected = fields.filter(field =>
      match.matchedIds.includes(questionIdentity(field))
    );

    const recoverable =
      run.kind === 'controlled_test' &&
      outcome.invalid.length > 0 &&
      rejected.length > 0 &&
      match.unmatched.length === 0 &&
      match.ambiguous.length === 0 &&
      rejected.every(field =>
        !field.readOnly &&
        ['text', 'textarea'].includes(field.kind) &&
        ['text', 'email', 'tel', 'url', 'number', ''].includes(
          field.kind === 'textarea' ? '' : field.inputType ?? ''
        )
      );

    if (!recoverable) {
      await save({
        status: 'submission_uncertain',
        stage: 'stopped',
        error_code: 'rejection_unverified',
        finished_at: iso(Date.now()),
        missing_questions: [],
        message: 'The form displayed validation errors, but Aplyvio could not safely establish that another submission is allowed. Check the application manually.',
      });

      await closeCloud(deps, run, await db.worker(run.id));
      return { chain: false, status: 'submission_uncertain' };
    }

    const missing: MissingQuestion[] = rejected.map(field => ({
      id: questionIdentity(field),
      wording: String(field.label || field.name || 'Rejected field').slice(0, 2000),
      kind: questionKind(field),
      required: true,
      options: optionsOf(field),
      category: 'input',
      reason: 'The form rejected this answer. Please review and provide a valid response.',
      proposed: null,
      reusable: false,
    }));

    const doneIds = preserveCompletedFields(
      run.progress?.doneIds ?? [],
      match.matchedIds,
    );

    await save({
      status: 'needs_attention',
      stage: 'waiting_for_answers',
      error_code: 'employer_rejected_form',
      submit_attempted_at: null,
      missing_questions: missing,
      progress: {
        ...run.progress,
        doneIds,
        filled: doneIds.length,
        missing: missing.length,
        rejectedIds: match.matchedIds,
      },
      message: `${missing.length} answer(s) need correction. Other completed fields have been preserved in the current browser session.`,
    });

    return {
      chain: false,
      wake: iso(Date.now() + deps.config.idleBrowserMs),
      status: 'needs_attention',
    };
  }
  // No confirmation, no error. If the form disappeared, the employer may or may not have it: never claim it.
  void left;
  await save({ status: 'submission_uncertain', stage: 'stopped', error_code: 'no_confirmation', finished_at: iso(Date.now()),
    message: outcome.formPresent
      ? 'Aplyvio pressed Submit, but the employer showed no confirmation or error. It will not be submitted again. Check your email or the employer’s site.'
      : 'Aplyvio pressed Submit and the form closed, but no confirmation appeared. It will not be submitted again. Check your email for a confirmation.' });
  await closeCloud(deps, run, await db.worker(run.id));
  return { chain: false, status: 'submission_uncertain' };
}
