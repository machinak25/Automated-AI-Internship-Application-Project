// One synthetic test request to OpenAI with GPT-6 Luna, using the same request shape Applyra's
// résumé parser uses (Responses API, store:false, reasoning effort none, strict JSON schema).
//
//   node scripts/ai/luna-check.mjs
//
// Reads OPENAI_MODEL and OPENAI_API_KEY from .env.ai.local only. Refuses any model other than
// gpt-6-luna, never retries with another model, and never prints the API key.
import { readFile } from 'node:fs/promises';
import { estimateLunaCostUsd, isLunaModel, LUNA_PRICE_PER_1M, requireLunaModel } from '../../supabase/functions/_shared/openai-model.ts';

const ENV_FILE = new URL('../../.env.ai.local', import.meta.url);

async function loadEnv() {
  let text;
  try { text = await readFile(ENV_FILE, 'utf8'); } catch { throw new Error('.env.ai.local was not found.'); }
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

let key = '';
const redact = s => (key ? String(s).split(key).join('[redacted]') : String(s));
const stop = message => { console.error(redact(`STOPPED: ${message}`)); process.exit(1); };

const env = await loadEnv().catch(e => stop(e.message));
let model;
try { model = requireLunaModel(env.OPENAI_MODEL); } catch (e) { stop(`${e.message} (from .env.ai.local)`); }
key = env.OPENAI_API_KEY || '';
if (!key) stop('OPENAI_API_KEY is not set in .env.ai.local.');
console.log(`Configured model: ${model} (required: gpt-6-luna) - OK`);

const QUESTION = 'Synthetic test: what is 2 + 2? Reply with the number only.';
let response;
try {
  response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model, store: false, max_output_tokens: 50, reasoning: { effort: 'none' },
      input: [{ role: 'user', content: QUESTION }],
      text: { format: { type: 'json_schema', name: 'luna_check', strict: true,
        schema: { type: 'object', properties: { answer: { type: 'integer' } }, required: ['answer'], additionalProperties: false } } },
    }),
  });
} catch (e) {
  stop(`could not reach the OpenAI API (${e.name}: ${e.message}). No other model was tried.`);
}

const body = await response.json().catch(() => ({}));
if (!response.ok) {
  const err = body?.error ?? {};
  stop(`OpenAI returned HTTP ${response.status}${err.code ? ` (${err.code})` : ''}: ${String(err.message ?? 'no message').slice(0, 300)}\n` +
    `GPT-6 Luna is unavailable or not accessible with this key. No fallback model was used.`);
}

console.log(`Model returned by the API: ${body.model}`);
if (!isLunaModel(body.model)) stop(`the API answered with "${body.model}", not GPT-6 Luna. The answer was discarded.`);
console.log('Returned model is GPT-6 Luna - OK');

const text = (body.output ?? []).flatMap(i => (i.type === 'message' ? i.content ?? [] : [])).filter(c => c.type === 'output_text').map(c => c.text).join('');
console.log(`Status: ${body.status}. Question: "${QUESTION}" Answer: ${text || '(no text output)'}`);

const u = body.usage ?? {};
const cost = estimateLunaCostUsd(u);
console.log(`Tokens: input ${u.input_tokens ?? '?'} (cached ${u.input_tokens_details?.cached_tokens ?? 0}), ` +
  `output ${u.output_tokens ?? '?'} (reasoning ${u.output_tokens_details?.reasoning_tokens ?? 0}), total ${u.total_tokens ?? '?'}`);
console.log(`Estimated cost: $${cost.totalUsd.toFixed(8)} (input $${cost.inputUsd.toFixed(8)} + output $${cost.outputUsd.toFixed(8)}) ` +
  `at $${LUNA_PRICE_PER_1M.input}/$${LUNA_PRICE_PER_1M.cachedInput}/$${LUNA_PRICE_PER_1M.output} per 1M input/cached/output tokens.`);
