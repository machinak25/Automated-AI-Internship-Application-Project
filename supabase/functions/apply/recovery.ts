import type { Field } from './policy.ts';
import { questionIdentity } from './identity.ts';

export type RecoveryMatch = {
  matchedIds: string[];
  unmatched: string[];
  ambiguous: string[];
};

export function matchRejectedFields(
  fields: Field[],
  invalid: string[],
): RecoveryMatch {
  const matchedIds = new Set<string>();
  const unmatched: string[] = [];
  const ambiguous: string[] = [];

  for (const key of new Set(invalid)) {
    if (!key.trim()) continue;

    const matches = fields.filter(field =>
      field.name === key ||
      (field.htmlIds ?? []).includes(key)
    );

    if (matches.length === 0) {
      unmatched.push(key);
      continue;
    }

    if (matches.length !== 1) {
      ambiguous.push(key);
      continue;
    }

    const id = questionIdentity(matches[0]);

    if (fields.filter(f => questionIdentity(f) === id).length !== 1) {
      ambiguous.push(key);
      continue;
    }

    matchedIds.add(id);
  }

  return {
    matchedIds: [...matchedIds],
    unmatched,
    ambiguous,
  };
}

export function preserveCompletedFields(
  doneIds: string[],
  rejectedIds: string[],
): string[] {
  const rejected = new Set(rejectedIds);
  return doneIds.filter(id => !rejected.has(id));
}

export function unansweredQuestionIds(
  questions: { id: string; required: boolean }[],
  answers: Record<string, unknown>,
  answeredNow: ReadonlySet<string>,
  rejectedIds: ReadonlySet<string>,
): string[] {
  const remaining = new Set<string>();

  for (const q of questions) {
    if (q.required && answers[q.id] === undefined) {
      remaining.add(q.id);
    }
  }

  for (const id of rejectedIds) {
    if (!answeredNow.has(id) || answers[id] === undefined) {
      remaining.add(id);
    }
  }

  return [...remaining];
}

export function canRetryApplication(
  run: {
    status: string;
    missing_questions?: readonly unknown[];
    progress?: { [key: string]: unknown; rejectedIds?: unknown };
    submit_attempted_at?: string | null;
    error_code?: string | null;
  },
  retryable: ReadonlySet<string>,
): boolean {
  return (
    run.status === 'needs_attention' &&
    !run.missing_questions?.length &&
    !(Array.isArray(run.progress?.rejectedIds) &&
      run.progress.rejectedIds.length > 0) &&
    !run.submit_attempted_at &&
    retryable.has(String(run.error_code))
  );
}
