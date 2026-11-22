
import type { ApplyRun } from './one-click-apply';

export type HistoryRun = Pick<
  ApplyRun,
  | 'id'
  | 'company'
  | 'title'
  | 'status'
  | 'confirmation'
  | 'submitted_at'
  | 'created_at'
  | 'internship_id'
  | 'kind'
>;

export type Category =
  | 'verified'
  | 'unverified'
  | 'attention'
  | 'progress'
  | 'failed'
  | 'cancelled';

export type Filter = 'all' | Category;

function validTimestamp(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function validConfirmationUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;

  try {
    const url = new URL(value);

    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function hasVerifiedEvidence(run: HistoryRun): boolean {
  if (run.kind !== 'employer') return false;
  if (run.status !== 'submitted') return false;

  const evidence = run.confirmation;

  if (!evidence) return false;

  if (evidence.verificationVersion !== 2) return false;

  if (
    evidence.kind !== 'confirmation_page' &&
    evidence.kind !== 'confirmation_message'
  ) {
    return false;
  }

  if (
    typeof evidence.text !== 'string' ||
    evidence.text.trim().length === 0
  ) {
    return false;
  }

  if (!validConfirmationUrl(evidence.url)) return false;
  if (!validTimestamp(evidence.verifiedAt)) return false;
  if (!validTimestamp(run.submitted_at)) return false;

  return true;
}

export function categoryOf(run: HistoryRun): Category {
  switch (run.status) {
    case 'submitted':
      return hasVerifiedEvidence(run)
        ? 'verified'
        : 'unverified';

    case 'submission_uncertain':
      return 'unverified';

    case 'needs_attention':
    case 'captcha_required':
      return 'attention';

    case 'failed':
      return 'failed';

    case 'cancelled':
      return 'cancelled';

    default:
      return 'progress';
  }
}
