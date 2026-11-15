// Backend-only OpenAI client for Applyra (Node). Never import this from src/ (the website):
// the API key must not reach a browser.
//
// GPT-6 Luna only: the configured model must be gpt-6-luna and every response must come from Luna.
// One request per call, no retries, no fallback model. Usage and cost are tracked in memory and
// appended to reports/ai-usage/luna-usage.jsonl (git-ignored) without any prompt or answer content.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimateLunaCostUsd, isLunaModel, requireLunaModel } from '../../supabase/functions/_shared/openai-model.ts';

const ENV_FILE = new URL('../../.env.ai.local', import.meta.url);
const USAGE_LOG = fileURLToPath(new URL('../../reports/ai-usage/luna-usage.jsonl', import.meta.url));

export class LunaError extends Error {
  constructor(code, message, status = null) { super(message); this.code = code; this.status = status; }
}

/** OPENAI_MODEL and OPENAI_API_KEY from .env.ai.local, with the Luna-only check. */
export async function loadAiConfig(file = ENV_FILE) {
  const text = await readFile(file, 'utf8').catch(() => { throw new LunaError('config_missing', '.env.ai.local was not found'); });
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const model = requireLunaModel(env.OPENAI_MODEL);
  if (!env.OPENAI_API_KEY) throw new LunaError('config_missing', 'OPENAI_API_KEY is not set in .env.ai.local');
  return { model, apiKey: env.OPENAI_API_KEY };
}

export function createLunaClient({ model, apiKey, fetcher = fetch, usageLog = USAGE_LOG, reasoningEffort = 'none' }) {
  requireLunaModel(model);
  const redact = s => String(s).split(apiKey).join('[redacted]');
  const totals = { calls: 0, failures: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0 };

  async function log(entry) {
    if (!usageLog) return;
    await mkdir(dirname(usageLog), { recursive: true });
    await appendFile(usageLog, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', { mode: 0o600 });
  }

  /** One structured (strict JSON schema) Responses call. Returns { data, model, usage, costUsd }. */
  async function structured({ purpose, instructions, input, schemaName, schema, maxOutputTokens = 1500 }) {
    totals.calls++;
    const fail = async (code, message, status = null) => {
      totals.failures++;
      await log({ purpose, ok: false, code, status, model });
      throw new LunaError(code, redact(message), status);
    };
    let response;
    try {
      response = await fetcher('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(90_000),
        body: JSON.stringify({ model, store: false, max_output_tokens: maxOutputTokens, reasoning: { effort: reasoningEffort },
          input: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
          text: { format: { type: 'json_schema', name: schemaName, strict: true, schema } } }),
      });
    } catch (e) { return fail('unreachable', `OpenAI API unreachable (${e.name})`); }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return fail('http_error', `OpenAI HTTP ${response.status}: ${String(body?.error?.message ?? '').slice(0, 200)}`, response.status);
    if (!isLunaModel(body.model)) return fail('unexpected_model', `API answered with "${body.model}", not GPT-6 Luna; discarded`);
    const u = body.usage ?? {};
    const costUsd = estimateLunaCostUsd(u).totalUsd;
    totals.inputTokens += u.input_tokens ?? 0; totals.cachedTokens += u.input_tokens_details?.cached_tokens ?? 0;
    totals.outputTokens += u.output_tokens ?? 0; totals.reasoningTokens += u.output_tokens_details?.reasoning_tokens ?? 0;
    totals.costUsd += costUsd;
    if (body.status !== 'completed') return fail('incomplete', `response status ${body.status}`);
    const content = (body.output ?? []).flatMap(i => (i.type === 'message' ? i.content ?? [] : []));
    if (content.some(c => c.type === 'refusal')) return fail('refused', 'model refused');
    let data;
    try { data = JSON.parse(content.filter(c => c.type === 'output_text').map(c => c.text).join('')); } catch { return fail('invalid_json', 'model output was not valid JSON'); }
    await log({ purpose, ok: true, model: body.model, inputTokens: u.input_tokens, cachedTokens: u.input_tokens_details?.cached_tokens ?? 0,
      outputTokens: u.output_tokens, reasoningTokens: u.output_tokens_details?.reasoning_tokens ?? 0, costUsd });
    return { data, model: body.model, usage: u, costUsd };
  }

  return { model, structured, totals };
}
