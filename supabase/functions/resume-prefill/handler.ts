import { createClient } from "@supabase/supabase-js";
import { CONSENT_VERSION, MAX_FILE_BYTES, record } from "../_shared/resume-contract.ts";
import { extractResume } from "./extract.ts";
import { MODEL, parseWithModel, ParseError } from "./model.ts";

type Config = { url: string; anonKey: string; serviceKey: string; aiKey: string; origins: string[]; enabled: boolean };
type Dependencies = { client: typeof createClient; extract: typeof extractResume; parse: typeof parseWithModel };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_ERRORS = new Set(["resume_unavailable", "request_conflict", "already_processing", "parse_limit",
  "invalid_file_size", "invalid_file_type", "invalid_pdf", "invalid_docx", "document_too_complex",
  "document_too_long", "no_readable_text", "provider_unavailable", "provider_busy", "incomplete_model_output",
  "model_refused", "invalid_model_output", "processing_timeout"]);

export function createResumeHandler(config: Config, dependencies: Partial<Dependencies> = {}) {
  const deps = { client: createClient, extract: extractResume, parse: parseWithModel, ...dependencies };
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin");
    const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin",
      ...(origin && config.origins.includes(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS" };
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !config.origins.includes(origin)) return reply({ error: "origin_not_allowed" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
    if (!config.enabled || !config.url || !config.anonKey || !config.serviceKey || !config.aiKey) return reply({ error: "not_configured" }, 503);
    const authorization = request.headers.get("Authorization") ?? "";
    if (!/^Bearer\s+\S+$/i.test(authorization)) return reply({ error: "authentication_required" }, 401);
    const userClient = deps.client(config.url, config.anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const admin = deps.client(config.url, config.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    let jobId: string | null = null, userId: string | null = null;
    try {
      const { data: auth, error: authError } = await userClient.auth.getUser(authorization.replace(/^Bearer\s+/i, ""));
      if (authError || !auth.user) return reply({ error: "authentication_required" }, 401);
      userId = auth.user.id;
      // Read a bounded stream, not request.json() on an unbounded body.
      const reader = request.body?.getReader();
      if (!reader) return reply({ error: "invalid_request" }, 400);
      const chunks: Uint8Array[] = []; let length = 0;
      for (;;) { const { value, done } = await reader.read(); if (done) break;
        length += value.length; if (length > 4096) { await reader.cancel(); return reply({ error: "invalid_request" }, 413); } chunks.push(value); }
      const bytes = new Uint8Array(length); let offset = 0;
      for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
      let body: unknown;
      try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: "invalid_request" }, 400); }
      if (!record(body) || !UUID.test(String(body.requestId)) || !UUID.test(String(body.resumeId))) return reply({ error: "invalid_request" }, 400);
      const { data: resume, error: resumeError } = await userClient.from("resumes").select("id,storage_path,mime_type,file_size").eq("id", body.resumeId).eq("user_id", userId).maybeSingle();
      if (resumeError || !resume || resume.storage_path.split("/")[0] !== userId) return reply({ error: "resume_unavailable" }, 404);
      function safeJob(job: Record<string, unknown>) {
        return { jobId: job.id, status: job.status, draft: job.draft, error: job.error_code };
      }
      if (body.action === "status") {
        const { data: job, error } = await userClient.from("resume_parse_jobs").select("id,status,draft,error_code,storage_path,expires_at").eq("id", body.requestId).eq("user_id", userId).eq("resume_id", resume.id).maybeSingle();
        if (error) return reply({ error: "not_configured" }, 503);
        if (!job || job.storage_path !== resume.storage_path || new Date(job.expires_at).getTime() <= Date.now()) return reply({ error: "suggestions_unavailable" }, 404);
        return reply(safeJob(job));
      }
      if (body.action !== "parse" || body.consent !== CONSENT_VERSION) return reply({ error: "consent_required" }, 400);
      if (resume.file_size <= 0 || resume.file_size > MAX_FILE_BYTES) return reply({ error: "invalid_file_size" }, 400);
      const { data: blob, error: downloadError } = await userClient.storage.from("resumes").download(resume.storage_path);
      if (downloadError || !blob) return reply({ error: "resume_unavailable" }, 404);
      if (blob.size !== resume.file_size || blob.size > MAX_FILE_BYTES) return reply({ error: "invalid_file_size" }, 400);
      const file = new Uint8Array(await blob.arrayBuffer());
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", file))).map(b => b.toString(16).padStart(2, "0")).join("");
      const { data: claim, error: claimError } = await admin.rpc("claim_resume_parse", { p_id: body.requestId, p_user: userId, p_resume: resume.id,
        p_path: resume.storage_path, p_hash: hash, p_model: MODEL });
      if (claimError) throw new ParseError(SAFE_ERRORS.has(claimError.message) ? claimError.message : "not_configured");
      if (!claim.claimed) return reply(safeJob(claim.job));
      jobId = claim.job.id;
      let text: string;
      try { text = await deps.extract(file, resume.mime_type); } catch (e) {
        throw new ParseError(e instanceof Error && SAFE_ERRORS.has(e.message) ? e.message : "unreadable_document");
      }
      const draft = await deps.parse(text, config.aiKey);
      const { data: saved, error: saveError } = await admin.from("resume_parse_jobs").update({ draft, status: "ready" }).eq("id", jobId)
        .eq("user_id", userId).eq("status", "processing").select("id").maybeSingle();
      if (saveError || !saved) return reply({ error: "save_failed", jobId }, 503);
      return reply({ jobId, status: "ready", draft });
    } catch (error) {
      const code = error instanceof ParseError ? error.code : "processing_failed";
      if (jobId && userId) {
        // Never store or log raw errors, document text, provider responses or credentials.
        try { await admin.from("resume_parse_jobs").update({ status: "failed", error_code: code }).eq("id", jobId).eq("user_id", userId).eq("status", "processing"); } catch { /* no raw errors in platform logs */ }
      }
      return reply({ error: code, jobId }, code === "parse_limit" || code === "already_processing" ? 429 : 422);
    }
  };
}
