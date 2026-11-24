import { unansweredQuestionIds, canRetryApplication } from './recovery.ts';
// "Apply with Aplyvio" backend (Supabase Edge Function `apply`).
//
// Student endpoints (Supabase session JWT, verified e-mail, owner-approved allowlist; every row filtered by owner):
//   GET  /apply/access                     beta access, standing authorization, readiness (résumé, essential profile)
//   POST /apply/apply                      the Apply click: validates, records the authorization, starts the worker
//   POST /apply/runs/:id/answers           Save & Resume: answers for the questions shown in In Progress
//   POST /apply/runs/:id/retry | cancel | kick | live
// Backend-only (shared secret, never sent to browsers):
//   POST /apply/work  {runId}              one bounded worker slice (responds at once, works in the background)
//   POST /apply/tick                       restart stalled runs and close idle browsers (called by pg_cron)
import './polyfill.ts';
import { createClient } from '@supabase/supabase-js';
import { connectCdp } from './pw-native.ts';
import { browserUseCloud, safeLiveUrl } from './cloud.ts';
import { supabaseDb } from './db.ts';
import { checkSavedEligibility } from './matching-db.ts';
import { selectAutomaticInternships } from './automatic-selection.ts';
import { loadApplicant } from '../../../scripts/auto-apply/applicant.mjs';

import { workStep, closeCloud, ACTIVE, FINAL, type Config, type Run, type Telemetry } from './worker.ts';
import { cleanStudentAnswer, STANDING_VERSION, type MissingQuestion } from './policy.ts';
import { employerTarget, testTarget, TEST_VARIANTS, type RunTarget, type TestVariant } from './targets.ts';
import { sha256Hex } from './identity.ts';
import { pilotUsers } from './access.ts';
import { answerWriter, lunaStructured } from './ai.ts';
import { extractResume } from '../resume-prefill/extract.ts';
import { parseUploadHosts } from '../../../scripts/auto-apply/security.mjs';
import { libraryAllowed, questionKey } from '../../../src/lib/answer-matching.ts';
import { verifyResumeBytes } from '../../../scripts/application/resume-store.mjs';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const SUPABASE_URL = env('SUPABASE_URL');
const admin = createClient(SUPABASE_URL, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
const SECRET = env('APPLY_WORKER_SECRET');
const ENABLED = env('APPLY_ENABLED', 'false') === 'true';
const ORIGINS = env('APPLY_ALLOWED_ORIGINS').split(',').map(s => s.trim()).filter(Boolean);
const TEST_FORM = { url: env('APPLY_TEST_FORM_URL', 'https://aplyvio.com/apply-test'), env: (env('APPLY_TEST_RECEIVER_ENV', 'main') === 'test' ? 'test' : 'main') as 'test' | 'main' };
const RECEIVER_HOST = `${TEST_FORM.env === 'test' ? 'fuhcepacsnnqfovlhkof' : 'hkwrkcaktrfwistwdclo'}.supabase.co`;
const num = (k: string, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(env(k, String(d))) || d));
const CONFIG: Config = {
  automaticApplyEnabled:
    env('APPLY_AUTOMATIC_ENABLED') === 'true',

  budgetMs: num('APPLY_STEP_BUDGET_MS', 110_000, 30_000, 130_000), browserMinutes: num('APPLY_BROWSER_MINUTES', 12, 3, 30),
  globalBrowsers: num('APPLY_GLOBAL_BROWSERS', 2, 1, 5), maxBrowsersPerRun: num('APPLY_BROWSERS_PER_RUN', 3, 1, 5), maxSteps: 30,
  minutesPerUserDay: num('APPLY_MINUTES_USER_DAY', 120, 10, 600), minutesGlobalDay: num('APPLY_MINUTES_GLOBAL_DAY', 180, 10, 2000),
  idleBrowserMs: num('APPLY_IDLE_BROWSER_MS', 480_000, 60_000, 1_200_000),
  employerSubmission: env('APPLY_EMPLOYER_SUBMISSION', 'held') === 'enabled' ? 'enabled' : 'held',
  hosts: { testOrigin: new URL(TEST_FORM.url).origin, receiverHosts: [RECEIVER_HOST] },
  // Per-posting submission approval: exact internship ids only. A held run for an approved posting resumes via /tick.
  approvedSubmissions: new Set(env('APPLY_APPROVED_INTERNSHIP_IDS').split(',').map(s => s.trim().toLowerCase()).filter(s => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s))),
  extraUploadHosts: parseUploadHosts(env('APPLY_EXTRA_UPLOAD_HOSTS')),
  employerSubmitUsers: new Set(env('APPLY_EMPLOYER_SUBMISSION_USER_IDS').split(',').map(s => s.trim().toLowerCase()).filter(s => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s))),
  // AI-written answers: off unless explicitly enabled here AND opted into by the student.
  aiAnswers: env('APPLY_AI_ANSWERS') === 'enabled' && Boolean(env('OPENAI_API_KEY')),
};
/** Real-employer submission on the student's own click (verified Supabase user id, never an e-mail from the browser). */
const submitsOnClick = (userId: string) => CONFIG.employerSubmission === 'enabled' || Boolean(CONFIG.employerSubmitUsers?.has(userId));
const AUTOMATIC_APPLY_ENABLED =
  Deno.env.get('APPLY_AUTOMATIC_ENABLED') === 'true';

const DAILY_APPLIES = num('APPLY_DAILY_APPLIES_PER_USER', 10, 1, 100);
// No implicit members: both API requests and background worker steps fail closed outside this pilot scope.
const db = supabaseDb(admin, TEST_FORM, pilotUsers(env('APPLY_ALLOWED_USER_IDS')));
const log = (event: string, fields: Record<string, unknown> = {}) => {
  const safe = Object.fromEntries(Object.entries(fields).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [k, typeof v === 'string' ? v.replace(/[^\w:.-]/g, '_').slice(0, 60) : v]));
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...safe }));
};
let cloudInstance: ReturnType<typeof browserUseCloud> | null = null;
const cloud = () => (cloudInstance ??= browserUseCloud(env('BROWSER_USE_API_KEY')));
const deps = (runId?: string) => {
  // One write at a time: concurrent read-modify-write updates (AI tokens vs. stage timers) must not erase each other.
  let queue: Promise<unknown> = Promise.resolve();
  const track = (fn: (t: Telemetry) => Telemetry) => runId ? (queue = queue.then(() => db.updateTelemetry!(runId, fn)).catch(() => {})) : Promise.resolve();
  // Every major stage's duration goes into the run's private telemetry (founder cost/speed reports).
  const timer = async <T>(stage: string, fn: () => Promise<T>) => {
    const t0 = Date.now();
    try { return await fn(); } finally { const ms = Date.now() - t0; await track(t => ({ ...t, stagesMs: { ...(t.stagesMs ?? {}), [stage]: ((t.stagesMs ?? {})[stage] ?? 0) + ms } })); }
  };
  const ai = CONFIG.aiAnswers && runId ? answerWriter(lunaStructured(env('OPENAI_API_KEY'), u => { void track(t => ({ ...t, ai: { calls: (t.ai?.calls ?? 0) + 1, model: u.model,
    inputTokens: (t.ai?.inputTokens ?? 0) + u.inputTokens, outputTokens: (t.ai?.outputTokens ?? 0) + u.outputTokens, usd: (t.ai?.usd ?? 0) + u.usd } })); }),
    async () => { const run = await db.getRun(runId); if (!run?.resume_id) return ''; const f = await db.resume(run.user_id, run.resume_id);
      try { return await extractResume(new Uint8Array(f.buffer), f.mimeType); } finally { f.buffer.fill(0); } }) : undefined;
  return { db, cloud: cloud(), connect: connectCdp, config: CONFIG, log, timer, ai };
};

class HttpError extends Error { status: number; extra?: Record<string, unknown>; constructor(code: string, status = 400, extra?: Record<string, unknown>) { super(code); this.status = status; this.extra = extra; } }
const fail = (code: string, status = 400, extra?: Record<string, unknown>): never => { throw new HttpError(code, status, extra); };
const PUBLIC_COLUMNS = 'id, internship_id, kind, provider, company, title, location, application_url, status, stage, progress, missing_questions, answers, resume_name, error_code, message, confirmation, submit_clicks, submitted_at, created_at, updated_at, finished_at';
const publicRun = (r: Record<string, unknown>) => Object.fromEntries(PUBLIC_COLUMNS.split(', ').map(k => [k, r[k] ?? null]));

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : 'null', 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
}
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors(req) });

/** Kick one worker slice. Runs as its own request so it gets its own time budget. */
function kick(runId: string) {
  const p = fetch(`${SUPABASE_URL}/functions/v1/apply/work`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-apply-worker': SECRET },
    body: JSON.stringify({ runId }), signal: AbortSignal.timeout(20_000) }).then(r => r.body?.cancel()).catch(() => log('kick_failed'));
  // deno-lint-ignore no-explicit-any
  (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil?.(p);
  return p;
}
const secretOk = (req: Request) => Boolean(SECRET) && SECRET.length >= 32 && req.headers.get('x-apply-worker') === SECRET;

async function limit(keys: [string, number, number][]) {
  const r = await admin.rpc('reserve_auto_apply_limits', { p_keys: keys.map(k => k[0]), p_limits: keys.map(k => k[1]), p_seconds: keys.map(k => k[2]) });
  if (r.error || r.data !== true) fail('rate_limit_exceeded', 429);
}
async function student(req: Request) {
  if (!ENABLED) fail('apply_unavailable', 503);
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || jwt.length > 10_000) fail('sign_in_required', 401);
  const { data, error } = await admin.auth.getUser(jwt);
  const user = data?.user;
  if (error || !user || user.is_anonymous) fail('sign_in_required', 401);
  if (!user!.email_confirmed_at) fail('email_verification_required', 403);
  const access = await db.access(user!.id);
  if (access !== 'allowed') fail(access === 'expired' ? 'beta_access_expired' : 'beta_not_approved', 403);
  await limit([[`apply_api:${user!.id}`, 90, 60]]);
  return user!;
}
async function ownedRun(userId: string, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) fail('application_not_found', 404);
  const r = await admin.from('application_runs').select('*').eq('id', id).eq('user_id', userId).maybeSingle();
  if (r.error || !r.data) fail('application_not_found', 404);
  return r.data as Run;
}
async function consent(userId: string, runId: string, event: string, target: { company: string; application_url: string; internship_id: string | null }, scope: Record<string, unknown>) {
  let origin: string | null = null; try { origin = new URL(target.application_url).origin; } catch { /* stays null */ }
  const r = await admin.from('auto_apply_consent_records').insert({ user_id: userId, attempt_id: runId, event, consent_version: STANDING_VERSION,
    employer_name: target.company.slice(0, 200), application_url: target.application_url, authorized_origin: origin, internship_id: target.internship_id, scope });
  if (r.error) fail('consent_record_failed', 503);
}

const ESSENTIAL = ['first_name', 'last_name', 'contact_email', 'phone', 'school', 'degree_level', 'major', 'graduation_year'] as const;
async function readiness(userId: string) {
  const [profile, resumes, standing] = await Promise.all([
    admin.from('profiles').select('*').eq('user_id', userId).maybeSingle(),
    admin.from('resumes').select('id, file_name, is_default, created_at').eq('user_id', userId).order('created_at', { ascending: false }),
    db.standing(userId)]);
  const p = (profile.data ?? {}) as Record<string, unknown>;
  const missing = ESSENTIAL.filter(k => p[k] === null || p[k] === undefined || String(p[k]).trim() === '');
  if (!p.onboarding_completed_at) missing.push('onboarding' as never);
  const list = (resumes.data ?? []).map(r => ({ id: r.id, name: r.file_name, isDefault: r.is_default }));
  const ok = standing && standing.version === STANDING_VERSION && standing.auto_submit;
  return { profile: { complete: missing.length === 0, missing }, resumes: list, primaryResumeId: (list.find(r => r.isDefault) ?? list[0])?.id ?? null,
    standing: ok ? standing : null, ready: missing.length === 0 && list.length > 0 && Boolean(ok) };
}

async function startApply(req: Request, user: { id: string }, batchId: string | null = null) {
  const body = await req.json().catch(() => ({}));
  const r = await readiness(user.id);
  if (!r.standing) fail('authorization_required', 409);

  const mode = body.mode === undefined ? 'manual' : body.mode;

  if (mode !== 'manual' && mode !== 'batch' && mode !== 'automatic')
    fail('invalid_application_mode', 400);

  if (mode === 'batch' && r.standing!.batch_apply_enabled !== true)
    fail('batch_authorization_missing', 403);

  if (mode === 'batch' && !batchId)
    fail('batch_endpoint_required', 400);

  if (mode !== 'batch' && batchId)
    fail('invalid_application_mode', 400);

  if (mode === 'automatic')
    fail('automatic_scheduler_required', 403);

  if (mode !== 'manual' && typeof body.test === 'string')
    fail('invalid_application_mode', 400);
  if (!r.profile.complete) fail('profile_incomplete', 409, { missing: r.profile.missing });
  if (!r.resumes.length) fail('resume_required', 409);
  const resumeId = typeof body.resumeId === 'string' ? body.resumeId : r.primaryResumeId;
  if (!r.resumes.some(x => x.id === resumeId)) fail('resume_not_found', 404);
  let target: RunTarget;
  if (typeof body.test === 'string') {
    if (!(body.test in TEST_VARIANTS)) fail('invalid_test', 400);
    target = testTarget(body.test as TestVariant, TEST_FORM.url, TEST_FORM.env);
  } else {
    if (!/^[a-f0-9-]{36}$/.test(String(body.internshipId ?? ''))) fail('invalid_internship', 400);
    const job = await admin.from('internships').select('*').eq('id', body.internshipId).eq('is_active', true).eq('is_approved', true).maybeSingle();
    if (job.error || !job.data) fail('internship_unavailable', 404);
    try { target = employerTarget(job.data!); } catch { fail('unsupported_application', 422); }

    // Recalculate eligibility using saved applicant and employer data.
    const eligibility = await checkSavedEligibility(
      admin,
      user.id,
      job.data!,
      'user_initiated'
    );

    if (!eligibility.allowed) {
      fail(
        eligibility.code,
        eligibility.code === 'eligibility_unavailable' ? 503 : 409,
        { message: eligibility.message }
      );
    }
  }
  // Duplicate check first (no quota used for an existing application).
  const existing = await admin.from('application_runs').select('id, status').eq('user_id', user.id).eq('target_key', target!.targetKey)
    .in('status', target!.kind === 'employer' ? [...ACTIVE, 'submitted', 'submission_uncertain'] : ACTIVE).limit(1).maybeSingle();
  if (existing.data) fail(['submitted', 'submission_uncertain'].includes(existing.data.status) ? 'already_applied' : 'already_in_progress', 409, { runId: existing.data.id });
  await limit([[`apply_click:${user.id}`, DAILY_APPLIES, 86_400], ['apply_click:global', 100, 86_400]]);
  // The résumé chosen now is the one sent; its fingerprint is fixed at the click.
  const rec = await admin.from('resumes').select('id, file_name, storage_path, file_size, mime_type').eq('id', resumeId).eq('user_id', user.id).maybeSingle();
  if (rec.error || !rec.data || !String(rec.data.storage_path).startsWith(`${user.id}/`)) fail('resume_not_found', 404);
  const file = await admin.storage.from('resumes').download(rec.data!.storage_path);
  if (file.error || !file.data) fail('resume_download_failed', 503);
  const bytes = Buffer.from(await file.data!.arrayBuffer());
  try { verifyResumeBytes(rec.data, bytes); } catch { fail('resume_invalid', 422); }
  const resumeSha = sha256Hex(bytes); bytes.fill(0);
  const t = target!;
  const ins = await admin.from('application_runs').insert({ user_id: user.id, internship_id: t.internshipId, target_key: t.targetKey, kind: t.kind,
    provider: t.provider, company: t.company.slice(0, 300), title: t.title.slice(0, 500), location: t.location?.slice(0, 500) ?? null, application_url: t.url,
    application_mode: mode,
    batch_id: batchId,
    status: 'preparing', stage: 'queued', resume_id: rec.data!.id, resume_name: rec.data!.file_name, resume_sha256: resumeSha,
    // This click is the authorization to submit THIS posting, for accounts allowed to submit to real employers.
    progress: t.kind === 'employer' && submitsOnClick(user.id) ? { clickAuthorizedSubmission: true } : {} }).select('*').single();
  if (ins.error || !ins.data) {
    if (/duplicate key/.test(ins.error?.message ?? '')) fail('already_in_progress', 409);
    fail('application_not_started', 503);
  }
  const run = ins.data as Run;
  const w = await admin.from('application_run_workers').insert({ run_id: run.id, user_id: user.id });
  try {
    if (w.error) fail('application_not_started', 503);
    // Durable record of the click's authorization before anything is sent anywhere.
    await consent(user.id, run.id, 'apply_authorization', run, { authorizedBy: mode === 'batch' ? 'batch_approval' : 'apply_button_click', autoSubmit: true, kind: t.kind,
      resume: { id: rec.data!.id, sha256: resumeSha }, standing: { version: r.standing!.version, certifyAccuracy: r.standing!.certify_accuracy,
        acknowledgePrivacy: r.standing!.acknowledge_privacy, useSavedLegalAnswers: r.standing!.use_saved_legal_answers, demographicMode: r.standing!.demographic_mode,
        approvedAt: r.standing!.approved_at }, employerSubmission: t.kind === 'employer' ? (submitsOnClick(user.id) ? 'authorized_by_this_click' : CONFIG.employerSubmission) : 'test_form' });
  } catch (e) { await admin.from('application_runs').delete().eq('id', run.id); throw e; }
  kick(run.id);
  log('apply_started', { kind: t.kind, provider: t.provider });
  return publicRun(run);
}

async function startAutomatic(userId: string, internshipId: string) {
  if (!ENABLED || !AUTOMATIC_APPLY_ENABLED) return null;

  if (await db.access(userId) !== 'allowed') return null;

  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user?.email_confirmed_at ||
      data.user.is_anonymous) return null;

  const r = await readiness(userId);

  if (!r.ready || !r.primaryResumeId ||
      !r.standing?.automatic_apply_enabled) return null;

  const job = await admin.from('internships')
    .select('*')
    .eq('id', internshipId)
    .eq('is_active', true)
    .eq('is_approved', true)
    .eq('opportunity_type', 'internship')
    .maybeSingle();

  if (job.error || !job.data) return null;

  if (job.data.application_deadline != null) {
    const deadline = Date.parse(job.data.application_deadline);
    if (!Number.isFinite(deadline) || deadline <= Date.now())
      return null;
  }

  const eligibility = await checkSavedEligibility(
    admin, userId, job.data, 'autopilot'
  );

  if (!eligibility.allowed) return null;

  let target: RunTarget;

  try {
    target = employerTarget(job.data);
  } catch {
    return null;
  }

  const rec = await admin.from('resumes')
    .select('id, file_name, storage_path, file_size, mime_type')
    .eq('id', r.primaryResumeId)
    .eq('user_id', userId)
    .maybeSingle();

  if (rec.error || !rec.data ||
      !String(rec.data.storage_path).startsWith(userId + '/'))
    return null;

  const file = await admin.storage.from('resumes')
    .download(rec.data.storage_path);

  if (file.error || !file.data) return null;

  const bytes = Buffer.from(await file.data.arrayBuffer());
  let resumeSha: string;

  try {
    verifyResumeBytes(rec.data, bytes);
    resumeSha = sha256Hex(bytes);
  } catch {
    return null;
  } finally {
    bytes.fill(0);
  }

  const created = await admin.rpc('create_automatic_application', {
    p_user: userId,
    p_job: internshipId,
    p_resume: rec.data.id,
    p_sha: resumeSha,
    p_provider: target.provider,
    p_company: target.company,
    p_title: target.title,
    p_location: target.location ?? null,
    p_url: target.url,
    p_origin: new URL(target.url).origin,
    p_daily_limit: Math.floor(DAILY_APPLIES)
  });

  if (created.error) {
    log('automatic_creation_failed');
    return null;
  }

  if (typeof created.data !== 'string') return null;

  log('automatic_application_created');
  return created.data;
}

async function scheduleAutomatic(): Promise<number> {
  if (!ENABLED || !AUTOMATIC_APPLY_ENABLED) return 0;

  const minute = Math.floor(Date.now() / 60_000);

  const userCount = await admin.from('apply_authorizations')
    .select('user_id', { count: 'exact', head: true })
    .eq('auto_submit', true)
    .eq('automatic_apply_enabled', true)
    .eq('version', STANDING_VERSION);

  if (userCount.error || !userCount.count) return 0;

  const userPageSize = 25;
  const userPage = minute % Math.ceil(userCount.count / userPageSize);
  const userStart = userPage * userPageSize;

  const users = await admin.from('apply_authorizations')
    .select('user_id, automatic_daily_limit')
    .eq('auto_submit', true)
    .eq('automatic_apply_enabled', true)
    .eq('version', STANDING_VERSION)
    .order('user_id')
    .range(userStart, userStart + userPageSize - 1);

  if (users.error || !users.data) return 0;

  const jobCount = await admin.from('internships')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true)
    .eq('is_approved', true)
    .eq('opportunity_type', 'internship');

  if (jobCount.error || !jobCount.count) return 0;

  const jobPageSize = 500;
  const jobPages = Math.ceil(jobCount.count / jobPageSize);
  const jobPage = Math.floor(
    minute / Math.ceil(userCount.count / userPageSize)
  ) % jobPages;
  const jobStart = jobPage * jobPageSize;

  const jobs = await admin.from('internships')
    .select('*')
    .eq('is_active', true)
    .eq('is_approved', true)
    .eq('opportunity_type', 'internship')
    .order('id')
    .range(jobStart, jobStart + jobPageSize - 1);

  if (jobs.error || !jobs.data) return 0;

  let created = 0;

  const offset = minute % Math.max(users.data.length, 1);
  const orderedUsers = [
    ...users.data.slice(offset),
    ...users.data.slice(0, offset)
  ];

  for (const user of orderedUsers) {
    if (created >= 5) break;

    try {
      if (await db.access(user.user_id) !== 'allowed')
        continue;

      const applicant = await loadApplicant(admin, user.user_id);

      const applied = new Set<string>();
      const candidateIds = jobs.data.map(job => job.id);
      let historyFailed = false;

      for (let i = 0; i < candidateIds.length; i += 50) {
        const ids = candidateIds.slice(i, i + 50);

        const previous = await admin.from('application_runs')
          .select('internship_id')
          .eq('user_id', user.user_id)
          .eq('kind', 'employer')
          .in('internship_id', ids);

        if (previous.error) {
          historyFailed = true;
          break;
        }

        for (const row of previous.data ?? []) {
          if (typeof row.internship_id === 'string')
            applied.add(row.internship_id);
        }
      }

      if (historyFailed) continue;

      const selected = selectAutomaticInternships(
        applicant,
        jobs.data,
        applied,
        Math.min(user.automatic_daily_limit, 5 - created)
      );

      for (const job of selected) {
        if (created >= 5) break;

        const runId = await startAutomatic(user.user_id, job.id);

        if (runId) {
          created++;
          await kick(runId);
        }
      }
    } catch {
      log('automatic_scheduler_user_failed');
    }
  }

  return created;
}

async function startBatch(req: Request, user: { id: string }) {
  const body = await req.json().catch(() => ({}));
  const ids = body.internshipIds;

  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10)
    fail('invalid_batch_size', 400);

  if (!ids.every((id: unknown) => typeof id === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)))
    fail('invalid_internship', 400);

  if (new Set(ids).size !== ids.length)
    fail('duplicate_batch_internships', 400);

  const r = await readiness(user.id);

  if (!r.standing || r.standing.batch_apply_enabled !== true)
    fail('batch_authorization_missing', 403);

  const batchId = crypto.randomUUID();
  const results = [];

  for (const internshipId of ids) {
    try {
      const itemRequest = new Request(req.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          internshipId,
          resumeId: body.resumeId,
          mode: 'batch'
        })
      });

      const run = await startApply(itemRequest, user, batchId);
      results.push({ internshipId, ok: true, run });
    } catch (e) {
      results.push({
        internshipId,
        ok: false,
        error: e instanceof HttpError ? e.message : 'operation_failed'
      });
    }
  }

  return { batchId, results };
}

async function saveAnswers(req: Request, user: { id: string }, run: Run) {
  if (run.status !== 'needs_attention' || !run.missing_questions?.length) fail('nothing_to_answer', 409);
  const body = await req.json().catch(() => ({}));
  const list = Array.isArray(body.answers) ? body.answers.slice(0, 60) : [];
  const byId = new Map<string, MissingQuestion>(run.missing_questions.map(q => [q.id, q]));
  const answers = { ...(run.answers ?? {}) } as Record<string, { value: unknown; at: string }>;
  const at = new Date().toISOString();
  const reuse: { q: MissingQuestion; value: string }[] = [];
  const answeredNow = new Set<string>();
  const recoveryIds = new Set<string>(
    Array.isArray(run.progress?.rejectedIds)
      ? run.progress.rejectedIds as string[]
      : []
  );
  for (const a of list) {
    const q = byId.get(String(a?.questionId ?? ''));
    if (!q) fail('invalid_question', 400);
    let value; try { value = cleanStudentAnswer(q!, a.value); } catch (e) { fail((e as { code?: string }).code ?? 'invalid_answer', 400); }
    if (q!.kind === 'consent' && value === false && q!.required) {
      await consent(user.id, run.id, 'declaration_answer', run, { questionId: q!.id, wording: q!.wording.slice(0, 1000), wordingSha256: sha256Hex(q!.wording), answer: false });
      await admin.from('application_runs').update({ status: 'cancelled', stage: 'stopped', error_code: 'declined_required_declaration', finished_at: at, updated_at: at,
        message: 'You did not accept a required declaration, so Aplyvio did not submit this application.' }).eq('id', run.id).not('status', 'in', '(submitted,failed,submission_uncertain,cancelled)');
      kick(run.id);
      return publicRun(await ownedRun(user.id, run.id));
    }
    if (q!.category === 'consent') await consent(user.id, run.id, 'declaration_answer', run, { questionId: q!.id, wording: q!.wording.slice(0, 1000), wordingSha256: sha256Hex(q!.wording), answer: value });
    answers[q!.id] = { value, at };
    answeredNow.add(q!.id);
    if (a.reuse === true && q!.reusable && typeof value === 'string' && libraryAllowed(q!.wording)) reuse.push({ q: q!, value });
  }
  const unanswered = unansweredQuestionIds(
    run.missing_questions,
    answers,
    answeredNow,
    recoveryIds,
  );
  if (unanswered.length) fail('answer_all_required', 400, { remaining: unanswered });
  for (const { q, value } of reuse) {
    // Saved for future applications only because the student ticked "use this answer again".
    const key = questionKey(q.wording, run.company);
    const prev = await admin.from('answer_library').select('id').eq('user_id', user.id).eq('question_key', key).eq('scope', 'any_employer').maybeSingle();
    const row = { question_text: q.wording.slice(0, 2000), answer_text: value.slice(0, 20000), answer_kind: q.options.length ? 'choice' : 'text',
      provenance: 'student_written', source_label: `Answered for ${run.company}`.slice(0, 300), last_confirmed_at: at, updated_at: at };
    if (prev.data) await admin.from('answer_library').update(row).eq('id', prev.data.id).eq('user_id', user.id);
    else await admin.from('answer_library').insert({ ...row, user_id: user.id, question_key: key, scope: 'any_employer' });
  }
  const fillFailures = { ...((run.progress?.fillFailures ?? {}) as Record<string, number>) };
  for (const id of answeredNow) {
    if (recoveryIds.has(id)) delete fillFailures[id];
  }
  const progress = {
    ...run.progress,
    fillFailures,
    rejectedIds: [...recoveryIds].filter(id => !answeredNow.has(id)),
  };

  const upd = await admin.from('application_runs').update({ answers, progress, status: 'ready_to_resume', stage: 'queued', missing_questions: [], error_code: null,
    message: 'Answers saved. Resuming your application.', updated_at: at }).eq('id', run.id).eq('status', 'needs_attention').select('*').maybeSingle();
  if (upd.error || !upd.data) fail('application_changed', 409);
  kick(run.id);
  return publicRun(upd.data!);
}

const RETRYABLE = new Set(['automation_error', 'captcha_timeout', 'browser_unavailable', 'employer_rejected_form', 'resume_upload_failed', 'no_supported_form',
  'employer_redirect', 'submit_button_not_found', 'employer_captcha', 'retrying']);

async function route(req: Request): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/^.*?\/apply(?=\/|$)/, '') || '/';
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });

  if (req.method === 'POST' && path === '/work') {
    if (!secretOk(req)) return new Response('forbidden', { status: 403 });
    const { runId } = await req.json().catch(() => ({}));
    if (!/^[a-f0-9-]{36}$/.test(String(runId ?? ''))) return new Response('bad request', { status: 400 });
    const task = workStep(runId, deps(runId)).then(r => { if (r.chain) return kick(runId); }).catch(() => log('work_failed'));
    // deno-lint-ignore no-explicit-any
    (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil?.(task);
    return new Response(JSON.stringify({ accepted: true }), { status: 202, headers: { 'content-type': 'application/json' } });
  }
  if (req.method === 'POST' && path === '/tick') {
    if (!secretOk(req)) return new Response('forbidden', { status: 403 });
    const now = new Date().toISOString(), stale = new Date(Date.now() - 50_000).toISOString();
    const w = await admin.from('application_run_workers').select('run_id, lease_expires_at, heartbeat_at, cloud_id, next_wake_at, application_runs!inner(status)')
      .or(`lease_expires_at.is.null,lease_expires_at.lt.${now}`).limit(200);
    type TickWorker = { run_id: string; application_runs: { status: string }; heartbeat_at: string | null; cloud_id: string | null; next_wake_at: string | null };
    const due = ((w.data ?? []) as unknown as TickWorker[]).filter(x => {
      const status = x.application_runs?.status;
      if (['preparing', 'applying', 'ready_to_resume', 'captcha_required'].includes(status)) return !x.heartbeat_at || x.heartbeat_at < stale;
      if (status === 'needs_attention') return Boolean(x.cloud_id) && (!x.next_wake_at || x.next_wake_at <= now);
      return FINAL.has(status) && Boolean(x.cloud_id);
    }).slice(0, 10);
    // Owner approved a held posting: continue that application (the student's Apply click already authorized it).
    const approved = [...(CONFIG.approvedSubmissions ?? [])];
    if (approved.length) {
      const held = await admin.from('application_runs').select('id, user_id, company, application_url, internship_id').eq('status', 'needs_attention')
        .eq('error_code', 'submission_held').eq('kind', 'employer').in('internship_id', approved).limit(5);
      for (const r of held.data ?? []) {
        const rec = await admin.from('auto_apply_consent_records').insert({ user_id: r.user_id, attempt_id: r.id, event: 'apply_authorization', consent_version: STANDING_VERSION,
          employer_name: String(r.company).slice(0, 200), application_url: r.application_url, authorized_origin: new URL(r.application_url).origin, internship_id: r.internship_id,
          scope: { authorizedBy: 'owner_per_posting_approval', resumesHeldApplication: true } });
        if (rec.error) continue;
        const u = await admin.from('application_runs').update({ status: 'ready_to_resume', stage: 'queued', error_code: null, updated_at: now,
          message: 'Approved for submission. Resuming to submit.' }).eq('id', r.id).eq('status', 'needs_attention').eq('error_code', 'submission_held').select('id').maybeSingle();
        if (u.data) due.push({ run_id: r.id } as TickWorker);
      }
    }
    await Promise.all(due.map(x => kick(x.run_id)));

    let automaticCreated = 0;

    try {
      automaticCreated = await scheduleAutomatic();
    } catch {
      log('automatic_scheduler_failed');
    }

    return new Response(JSON.stringify({
      kicked: due.length,
      automaticCreated
    }), { headers: { 'content-type': 'application/json' } });
  }

  if (req.method === 'GET' && path === '/access') {
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!ENABLED) return json(req, { allowed: false, reason: 'apply_unavailable' });
    const { data } = await admin.auth.getUser(jwt);
    if (!data?.user) return json(req, { allowed: false, reason: 'sign_in_required' }, 401);
    const access = data.user.email_confirmed_at ? await db.access(data.user.id) : 'email_unverified';
    if (access !== 'allowed') return json(req, { allowed: false, reason: access });
    await limit([[`apply_access:${data.user.id}`, 60, 60]]);
    return json(req, { allowed: true, ...(await readiness(data.user.id)), employerSubmission: submitsOnClick(data.user.id) ? 'enabled' : CONFIG.employerSubmission, aiAnswersAvailable: CONFIG.aiAnswers });
  }
  if (req.method === 'POST' && path === '/apply') { const user = await student(req); return json(req, { run: await startApply(req, user) }); }

  if (req.method === 'POST' && path === '/batch') {
    const user = await student(req);
    return json(req, await startBatch(req, user));
  }

  const m = /^\/runs\/([a-f0-9-]{36})\/(answers|retry|cancel|kick|live)$/.exec(path);
  if (req.method === 'POST' && m) {
    const user = await student(req); const run = await ownedRun(user.id, m[1]);
    if (m[2] === 'answers') { await limit([[`apply_answers:${user.id}`, 60, 3600]]); return json(req, { run: await saveAnswers(req, user, run) }); }
    if (m[2] === 'retry') {
      if (!canRetryApplication(run, RETRYABLE)) fail('not_retryable', 409);
      await limit([[`apply_retry:${run.id}`, 5, 86_400]]);
      const u = await admin.from('application_runs').update({ status: 'ready_to_resume', stage: 'queued', error_code: null, message: 'Retrying…',
        progress: { ...(run.progress ?? {}), retries: 0 }, updated_at: new Date().toISOString() }).eq('id', run.id).eq('status', 'needs_attention').select('*').maybeSingle();
      if (!u.data) fail('application_changed', 409);
      kick(run.id); return json(req, { run: publicRun(u.data!) });
    }
    if (m[2] === 'cancel') {
      if (FINAL.has(run.status)) return json(req, { run: publicRun(run) });
      const now = new Date().toISOString();
      const u = await admin.from('application_runs').update({ status: 'cancelled', stage: 'stopped', finished_at: now, updated_at: now,
        message: run.submit_attempted_at ? 'Cancelled after Submit was pressed; the employer may still have received it.' : 'Cancelled. Nothing was submitted.' })
        .eq('id', run.id).not('status', 'in', '(submitted,failed,submission_uncertain,cancelled)').select('*').maybeSingle();
      // Close its browser now (the worker does the same if it is mid-slice).
      await closeCloud(deps(), run, await db.worker(run.id)).catch(() => kick(run.id));
      return json(req, { run: publicRun(u.data ?? run) });
    }
    if (m[2] === 'kick') {
      await limit([[`apply_kick:${run.id}`, 30, 600]]);
      if (ACTIVE.includes(run.status) && run.status !== 'needs_attention') kick(run.id);
      return json(req, { ok: true });
    }
    // live: the provider's viewer, only while a challenge waits for this student. Never stored or logged.
    if (run.status !== 'captcha_required') fail('live_view_not_needed', 409);
    await limit([[`apply_live:${run.id}`, 30, 600]]);
    if (run.kind === 'employer') {
      const eligibility = await db.checkEligibility(run);

      if (!eligibility.allowed) {
        kick(run.id);

        fail(
          eligibility.code,
          eligibility.code === 'eligibility_unavailable' ? 503 : 409,
          { message: eligibility.message }
        );
      }
    }

    const w = await db.worker(run.id);
    const s = w.cloud_id && w.cloud_id !== 'pending' ? await cloud().get(w.cloud_id).catch(() => null) : null;
    const url = s?.status === 'active' ? safeLiveUrl(s.liveUrl) : null;
    if (!url) fail('live_view_unavailable', 409);
    await consent(user.id, run.id, 'browser_control', run, { purpose: 'complete_human_verification', stage: run.stage });
    return json(req, { url, expiresAt: w.cloud_expires_at });
  }
  return json(req, { error: 'not_found' }, 404);
}

Deno.serve(async req => {
  try { return await route(req); }
  catch (e) {
    if (e instanceof HttpError) return json(req, { error: e.message, ...(e.extra ?? {}) }, e.status);
    log('request_failed');
    return json(req, { error: 'operation_failed' }, 500);
  }
});
