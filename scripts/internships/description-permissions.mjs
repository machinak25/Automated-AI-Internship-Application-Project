// Per-employer permission to store and display FULL job descriptions.
//
// Metadata-only is the default for every board. A board gets full descriptions
// only while it has a current, approved grant here that records who reviewed the
// employer's rights and what the evidence is. Public availability of a posting is
// never evidence. When a grant expires, is revoked or is removed, the next refresh
// stores metadata only, which clears that board's descriptions.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ImporterError, PROVIDERS } from './common.mjs';
import { SLUG } from './source-policy.mjs';

export const DESCRIPTION_PERMISSIONS_FILE = 'config/internship-description-permissions.json';
export const EVIDENCE_TYPES = ['employer_written_permission', 'employer_api_agreement', 'content_license', 'owner_attestation'];
const STATUSES = ['approved', 'pending', 'rejected', 'revoked'];
const key = (provider, boardId) => `${provider}:${String(boardId).toLowerCase()}`;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function validateDescriptionPermissions(file) {
  if (file?.version !== 1 || !Array.isArray(file.grants) || file.grants.length > 2000) {
    throw new ImporterError('Description permissions need version 1 and a grants array.');
  }
  const seen = new Set();
  for (const grant of file.grants) {
    if (!grant || !PROVIDERS.includes(grant.provider) || typeof grant.boardId !== 'string' || !SLUG.test(grant.boardId) ||
        !text(grant.company, 300) || !STATUSES.includes(grant.status) || typeof grant.descriptions !== 'boolean') {
      throw new ImporterError('Each description grant needs provider, boardId, company, status and descriptions (true/false).');
    }
    if (grant.provider === 'greenhouse' && grant.boardId.toLowerCase() === 'stripe') {
      throw new ImporterError('Stripe listings are maintained by the manual importer and cannot be given a pipeline description grant.');
    }
    if (grant.status === 'approved' && (!text(grant.evidence, 4000) || grant.evidence.trim().length < 20 ||
        !EVIDENCE_TYPES.includes(grant.evidenceType) || !text(grant.reviewedBy, 300) ||
        !Number.isFinite(Date.parse(grant.reviewedAt)) || !Number.isFinite(Date.parse(grant.expiresAt)) ||
        Date.parse(grant.expiresAt) <= Date.parse(grant.reviewedAt))) {
      throw new ImporterError(`Approved description grant ${key(grant.provider, grant.boardId)} needs evidence (20+ characters), evidenceType, reviewedBy, reviewedAt and a later expiresAt.`);
    }
    const id = key(grant.provider, grant.boardId);
    if (seen.has(id)) throw new ImporterError(`Duplicate description grant for ${id}.`);
    seen.add(id);
  }
  return file;
}

/** Missing file = no grants (metadata-only everywhere). An invalid file stops the run. */
export async function loadDescriptionPermissions(path = DESCRIPTION_PERMISSIONS_FILE, read = file => readFile(resolve(file), 'utf8')) {
  let raw;
  try { raw = await read(path); } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw new ImporterError('Description permissions could not be read; the run did not start.');
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new ImporterError('Description permissions are not valid JSON; the run did not start.'); }
  return validateDescriptionPermissions(parsed).grants;
}

/** True only for a current, approved grant for this exact board and company. */
export function descriptionsAllowed(grants, board, now = Date.now()) {
  if (!Array.isArray(grants) || !board?.provider || !board?.boardId) return false;
  const grant = grants.find(g => key(g.provider, g.boardId) === key(board.provider, board.boardId));
  return Boolean(grant && grant.status === 'approved' && grant.descriptions === true &&
    typeof grant.evidence === 'string' && grant.evidence.trim().length >= 20 &&
    typeof grant.reviewedBy === 'string' && grant.reviewedBy.trim() &&
    Number.isFinite(Date.parse(grant.expiresAt)) && Date.parse(grant.expiresAt) > now &&
    typeof board.company === 'string' && grant.company.trim().toLowerCase() === board.company.trim().toLowerCase());
}

export function descriptionPermissionSummary(grants, now = Date.now()) {
  return {
    descriptionGrants: grants.length,
    boardsWithFullDescriptions: grants.filter(g => descriptionsAllowed(grants, g, now)).length,
  };
}
