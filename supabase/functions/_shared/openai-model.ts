// Applyra's OpenAI model policy: GPT-6 Luna only, everywhere, with no fallback.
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

/** Estimated USD cost of one Responses API call at Luna's standard prices (reasoning tokens bill as output). */
export function estimateLunaCostUsd(usage: ResponsesUsage) {
  const input = usage.input_tokens ?? 0;
  const cached = Math.min(usage.input_tokens_details?.cached_tokens ?? 0, input);
  const output = usage.output_tokens ?? 0;
  const inputUsd = ((input - cached) * LUNA_PRICE_PER_1M.input + cached * LUNA_PRICE_PER_1M.cachedInput) / 1_000_000;
  const outputUsd = (output * LUNA_PRICE_PER_1M.output) / 1_000_000;
  return { inputUsd, outputUsd, totalUsd: inputUsd + outputUsd };
}
