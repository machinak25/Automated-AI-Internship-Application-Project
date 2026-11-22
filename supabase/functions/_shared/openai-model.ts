// Aplyvio text-reasoning policy: GPT-6 Luna only, with no fallback.
// Voice onboarding uses a separate speech-to-text model solely for transcription; see voice-onboarding/model.ts.
// Plain TypeScript (no Deno APIs) so the edge functions and local Node checks share it.

export const REQUIRED_OPENAI_MODEL = "gpt-6-luna";

/**
 * Standard-tier prices in USD per 1M tokens, from OpenAI's model page
 * (https://developers.openai.com/api/docs/models/gpt-6-luna), checked 2026-11-14.
 * Used only for cost estimates; re-check the page when prices change.
 */
export const LUNA_PRICE_PER_1M = { input: 0.1, cachedInput: 0.01, output: 0.5 } as const;

export class ModelPolicyError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** The configured model must be exactly gpt-6-luna. Anything else (or nothing) is refused. */
export function requireLunaModel(configured: string | null | undefined): string {
  const value = (configured ?? "").trim();
  if (!value) throw new ModelPolicyError("model_not_configured", `OPENAI_MODEL is not set; it must be "${REQUIRED_OPENAI_MODEL}".`);
  if (value !== REQUIRED_OPENAI_MODEL) {
    throw new ModelPolicyError("model_not_allowed", `OPENAI_MODEL is "${value}", but Applyra only allows "${REQUIRED_OPENAI_MODEL}".`);
  }
  return value;
}

/** The model the API says it used must be Luna: the plain ID or a dated Luna snapshot. */
export function isLunaModel(returned: unknown): boolean {
  return typeof returned === "string" &&
    (returned === REQUIRED_OPENAI_MODEL || /^gpt-6-luna-\d{4}-\d{2}-\d{2}$/.test(returned));
}

export type ResponsesUsage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: { cached_tokens?: number };
  output_tokens_details?: { reasoning_tokens?: number };
};

const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

/**
 * A log record for one Responses API call: token counts and estimated cost only.
 * Built from numeric usage fields and the (policy-checked) model ID, so no request/response content,
 * résumé text, names, emails or job IDs can reach the logs. Null when the API returned no usage.
 */
export function usageLogLine(result: unknown) {
  if (!result || typeof result !== "object") return null;
  const raw = (result as { usage?: unknown }).usage;
  if (!raw || typeof raw !== "object") return null;
  const u = raw as ResponsesUsage;
  const usage: ResponsesUsage = { input_tokens: count(u.input_tokens), output_tokens: count(u.output_tokens),
    input_tokens_details: { cached_tokens: count(u.input_tokens_details?.cached_tokens) },
    output_tokens_details: { reasoning_tokens: count(u.output_tokens_details?.reasoning_tokens) } };
  const model = (result as { model?: unknown }).model;
  return {
    event: "openai_usage",
    model: isLunaModel(model) ? model as string : "unexpected",
    input_tokens: usage.input_tokens!, cached_input_tokens: usage.input_tokens_details!.cached_tokens!,
    output_tokens: usage.output_tokens!, reasoning_tokens: usage.output_tokens_details!.reasoning_tokens!,
    estimated_usd: Number(estimateLunaCostUsd(usage).totalUsd.toFixed(6)),
  };
}

/** Estimated USD cost of one Responses API call at Luna's standard prices (reasoning tokens bill as output). */
export function estimateLunaCostUsd(usage: ResponsesUsage) {
  const input = usage.input_tokens ?? 0;
  const cached = Math.min(usage.input_tokens_details?.cached_tokens ?? 0, input);
  const output = usage.output_tokens ?? 0;
  const inputUsd = ((input - cached) * LUNA_PRICE_PER_1M.input + cached * LUNA_PRICE_PER_1M.cachedInput) / 1_000_000;
  const outputUsd = (output * LUNA_PRICE_PER_1M.output) / 1_000_000;
  return { inputUsd, outputUsd, totalUsd: inputUsd + outputUsd };
}
