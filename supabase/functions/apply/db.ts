// Database access for the one-click worker (service role, always filtered by the run's owner).
// deno-lint-ignore-file no-explicit-any
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadApplicant } from '../../../scripts/auto-apply/applicant.mjs';
import { verifyResumeBytes } from '../../../scripts/application/resume-store.mjs';
import { sha256Hex } from './identity.ts';
import { employerTarget, testTarget, type TestVariant } from './targets.ts';
import type { Db, Run, Telemetry } from './worker.ts';
import type { Standing } from './policy.ts';
import { checkSavedEligibility } from './matching-db.ts';
import { eligibilityDecision } from './eligibility-policy.ts';

const FINAL_LIST = '(submitted,failed,submission_uncertain,cancelled)';

export function supabaseDb(admin: SupabaseClient, testForm: { url: string; env: 'test' | 'main' }, allowedUsers: ReadonlySet<string>): Db {
  const must = (r: { error: unknown }, code: string) => { if (r.error) throw Object.assign(new Error(code), { code }); };
  return {
    async claim(runId, token, seconds) {
      const r = await admin.rpc('claim_apply_run', { p_run: runId, p_token: token, p_seconds: Math.min(300, seconds) }); must(r, 'claim_failed'); return r.data === true;
    },
    async release(runId, token, nextWake) { await admin.rpc('release_apply_run', { p_run: runId, p_token: token, p_next_wake: nextWake }); },
    async getRun(runId) {
      const r = await admin.from('application_runs').select('*').eq('id', runId).maybeSingle(); must(r, 'run_read_failed'); return r.data as Run | null;
    },
    async updateRun(runId, patch) {
      const costOnly = Object.keys(patch).every(k => k === 'browser_cost_usd');
      let q = admin.from('application_runs').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', runId);
      if (!costOnly) q = q.not('status', 'in', FINAL_LIST);
      const r = await q.select('*').maybeSingle(); must(r, 'run_update_failed'); return r.data as Run | null;
    },
    async markSubmitAttempt(runId) {
      const cur = await admin.from('application_runs').select('submit_clicks').eq('id', runId).maybeSingle(); must(cur, 'run_read_failed');
      const clicks = Number(cur.data?.submit_clicks ?? 99);
      if (clicks >= 3) return false;
      const r = await admin.from('application_runs').update({ submit_attempted_at: new Date().toISOString(), submit_clicks: clicks + 1, updated_at: new Date().toISOString() })
        .eq('id', runId).eq('submit_clicks', clicks).is('submit_attempted_at', null).not('status', 'in', FINAL_LIST).select('id').maybeSingle();
      must(r, 'run_update_failed'); return Boolean(r.data);
    },
    async worker(runId) {
      const r = await admin.from('application_run_workers').select('*').eq('run_id', runId).maybeSingle(); must(r, 'worker_read_failed');
      if (!r.data) throw Object.assign(new Error('worker_missing'), { code: 'worker_missing' });
      return r.data;
    },
    async setWorker(runId, patch) { const r = await admin.from('application_run_workers').update({ ...patch, updated_at: new Date().toISOString() }).eq('run_id', runId); must(r, 'worker_update_failed'); },
    async clearBrowser(runId, expectedCloudId) {
      const r = await admin.from('application_run_workers').update({cloud_id:null,cloud_expires_at:null,updated_at:new Date().toISOString()})
        .eq('run_id',runId).eq('cloud_id',expectedCloudId).select('run_id').maybeSingle();
      must(r,'worker_update_failed');return Boolean(r.data);
    },
    async claimBrowser(runId, token, global, minutes) {
      const r = await admin.rpc('claim_apply_browser', { p_run: runId, p_token: token, p_global: global, p_minutes: minutes }); must(r, 'browser_claim_failed'); return r.data === true;
    },
    async reserveBudget(keys, amount, limits, seconds) {
      const r = await admin.rpc('reserve_apply_budget', { p_keys: keys, p_amount: amount, p_limits: limits, p_seconds: seconds }); must(r, 'budget_failed'); return r.data === true;
    },
    async refundBudget(keys, amount) { await admin.rpc('refund_apply_budget', { p_keys: keys, p_amount: amount }); },
    async access(userId) {
      if (!allowedUsers.has(userId)) return 'not_approved';
      const r = await admin.rpc('auto_apply_beta_access', { p_user: userId }); must(r, 'access_failed'); return String(r.data);
    },
    async standing(userId) {
      const r = await admin.from('apply_authorizations').select('*').eq('user_id', userId).maybeSingle(); must(r, 'standing_failed'); return r.data as Standing | null;
    },
    async target(run) {
      if (run.kind === 'controlled_test') return testTarget(run.target_key.replace(/^test:/, '') as TestVariant, testForm.url, testForm.env);
      const r = await admin.from('internships').select('*').eq('id', run.internship_id).eq('is_active', true).eq('is_approved', true).maybeSingle();
      if (r.error || !r.data) throw Object.assign(new Error('posting_unavailable'), { code: 'posting_unavailable' });
      return employerTarget(r.data);
    },
    async checkEligibility(run) {
      try {
        if (run.kind !== 'employer' || !run.internship_id) {
          return eligibilityDecision(null);
        }

        const r = await admin.from('internships')
          .select('*')
          .eq('id', run.internship_id)
          .eq('is_active', true)
          .eq('is_approved', true)
          .maybeSingle();

        if (r.error || !r.data) {
          return eligibilityDecision(null);
        }

        return await checkSavedEligibility(
          admin,
          run.user_id,
          r.data,
          run.application_mode === 'automatic'
            ? 'autopilot'
            : 'user_initiated'
        );
      } catch {
        return eligibilityDecision(null);
      }
    },

    async answerLibrary(userId) {
      const r = await admin.from('answer_library')
        .select('id, question_text, question_key, answer_text, answer_kind, scope, scope_value, context, provenance, source_label, last_confirmed_at')
        .eq('user_id', userId)
        .limit(500);
      must(r, 'answer_library_read_failed');
      return (r.data ?? []) as import('../../../src/lib/answer-matching.ts').LibraryEntry[];
    },
    async applicant(userId, standing) {
      const data = await loadApplicant(admin, userId);
      if (standing.demographic_mode === 'use_saved') {
        const r = await admin.from('voluntary_disclosures').select('gender, ethnicity, veteran_status').eq('user_id', userId).maybeSingle();
        return { ...data, disclosures: r.data ?? null };
      }
      return data;
    },
    async resume(userId, resumeId) {
      const r = await admin.from('resumes').select('id, user_id, file_name, storage_path, file_size, mime_type').eq('id', resumeId).eq('user_id', userId).maybeSingle();
      if (r.error || !r.data || !String(r.data.storage_path).startsWith(`${userId}/`)) throw Object.assign(new Error('resume_missing'), { code: 'resume_missing' });
      const file = await admin.storage.from('resumes').download(r.data.storage_path);
      if (file.error || !file.data) throw Object.assign(new Error('resume_download_failed'), { code: 'resume_download_failed' });
      const buffer = Buffer.from(await file.data.arrayBuffer());
      verifyResumeBytes(r.data, buffer);
      return { buffer, name: r.data.file_name, mimeType: r.data.mime_type, sha256: sha256Hex(buffer) };
    },
    async updateTelemetry(runId, fn) {
      const r = await admin.from('application_run_workers').select('telemetry').eq('run_id', runId).maybeSingle();
      if (r.error) return; // column absent before migration 0013: telemetry is best-effort, never blocks an application
      await admin.from('application_run_workers').update({ telemetry: fn((r.data?.telemetry ?? {}) as Telemetry) }).eq('run_id', runId);
    },
    async idleBrowsers(userId, exceptRunId) {
      const r = await admin.from('application_run_workers').select('*, application_runs!inner(*)').eq('user_id', userId).neq('run_id', exceptRunId)
        .not('cloud_id', 'is', null).eq('application_runs.status', 'needs_attention').limit(5);
      return (r.data ?? []).map(x => { const { application_runs: run, ...worker } = x; return { run: run as unknown as Run, worker }; });
    },
    async testReceipt(id) {
      if (!/^[a-f0-9-]{36}$/.test(id)) return null;
      const r = await admin.from('apply_test_receipts').select('id, resume_sha256, created_at, variant').eq('id', id).maybeSingle(); return r.data ?? null;
    },
  };
}
