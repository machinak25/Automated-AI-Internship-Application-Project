// Stable identity of an employer question (same formula as scripts/auto-apply/security.mjs questionIdentity), so an
// answer given in the In Progress tab attaches to exactly the question that was asked.
import { createHash } from 'node:crypto';
import type { Field } from './policy.ts';
// deno-lint-ignore no-explicit-any
export function questionIdentity(field: Partial<Field>): string {
  return createHash('sha256').update(JSON.stringify([field.label, field.group ?? '', field.name, field.kind, field.inputType ?? '',
    field.required, field.options ?? []])).digest('hex');
}
export const sha256Hex = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
