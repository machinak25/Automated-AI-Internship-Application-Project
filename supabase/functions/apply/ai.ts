// Grounded answers for open-ended employer questions ("Why this company?"), written with OpenAI GPT-6 Luna.
// Used only when the server enables it AND the student opted in. Every claim must cite a verified fact from the
// student's résumé or profile (scripts/browser-use-test/real-forms/ai-drafter.mjs); anything unsupported, or any
// outage, sends the question to In Progress instead. Never used for legal, eligibility, consent or demographic questions.
import { draftAnswer } from '../../../scripts/browser-use-test/real-forms/ai-drafter.mjs';
import { estimateLunaCostUsd, isLunaModel, REQUIRED_OPENAI_MODEL, type ResponsesUsage } from '../_shared/openai-model.ts';
import type { RunTarget } from './targets.ts';

export type AiUsage = { model: string; inputTokens: number; outputTokens: number; usd: number };
type Structured = { purpose: string; instructions: string; input: string; schemaName: string; schema: unknown; maxOutputTokens: number };

export function lunaStructured(apiKey: string, onUsage: (u: AiUsage) => void, fetcher: typeof fetch = fetch) {
  return {
    model: REQUIRED_OPENAI_MODEL,
    async structured(a: Structured) {
      const res = await fetcher('https://api.openai.com/v1/responses', { method: 'POST', signal: AbortSignal.timeout(40_000),
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: REQUIRED_OPENAI_MODEL, store: false, max_output_tokens: a.maxOutputTokens, reasoning: { effort: 'none' },
          input: [{ role: 'system', content: a.instructions }, { role: 'user', content: a.input }],
          text: { format: { type: 'json_schema', name: a.schemaName, strict: true, schema: a.schema } } }) });
      if (!res.ok) throw new Error(`ai_unavailable_${res.status}`);
      const result = await res.json();
      const usage = (result.usage ?? {}) as ResponsesUsage;
      const costUsd = estimateLunaCostUsd(usage).totalUsd;
      onUsage({ model: String(result.model ?? REQUIRED_OPENAI_MODEL), inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens ?? 0, usd: costUsd });
      if (!isLunaModel(result.model) || result.status !== 'completed') throw new Error('ai_unexpected_output');
      const text = (result.output ?? []).flatMap((o: { type?: string; content?: { type: string; text?: string }[] }) => o.type === 'message' ? o.content ?? [] : [])
        .filter((c: { type: string }) => c.type === 'output_text').map((c: { text: string }) => c.text).join('');
      return { data: JSON.parse(text), model: String(result.model), usage, costUsd };
    },
  };
}

/** Résumé text → short factual lines, with contact details removed (they are never needed to write an answer). */
export function resumeFacts(text: string): string[] {
  return String(text ?? '').split(/\r?\n|•|▪|●/).map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l.length >= 12 && l.length <= 300 && !/@|https?:|www\.|\+?\d[\d\s().-]{7,}\d|linkedin|github\.com/i.test(l)).slice(0, 40);
}

export function answerWriter(client: ReturnType<typeof lunaStructured>, resumeText: () => Promise<string>) {
  let lines: string[] | null = null;
  return {
    async draft({ question, maxWords, target, data }: { question: string; maxWords: number; target: RunTarget; data: unknown }) {
      lines ??= resumeFacts(await resumeText().catch(() => ''));
      const student = { ...(data as Record<string, unknown>), resumeFacts: lines };
      const d = await draftAnswer(client, { question, kind: 'essay', maxWords, style: 'professional',
        job: { company: target.company, title: target.title, location: target.location, description: target.description } , student });
      return d.status === 'requires_student_approval' && d.draft ? { text: d.draft as string, missing: [] } : { text: null, missing: (d.missingInformation ?? []) as string[] };
    },
  };
}
