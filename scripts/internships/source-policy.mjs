import { ImporterError, PROVIDERS } from './common.mjs';

export const SOURCE_KINDS = ['json_feed', 'csv_feed', 'sitemap', 'employer_page'];
export const SLUG = /^[A-Za-z0-9_-]{1,120}$/;

export function publicSourceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new ImporterError('Invalid source URL.'); }
  // Discovery endpoints must not contain credentials, secret query parameters or IP literals.
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(url.hostname)) {
    throw new ImporterError('Discovery needs a public HTTPS URL without credentials, query or fragment.');
  }
  return url;
}

export function policyAllows(policy, capability, now = Date.now()) {
  return policy?.status === 'approved' && policy[capability] === true &&
    typeof policy.evidence === 'string' && policy.evidence.trim().length > 0 &&
    typeof policy.reviewedBy === 'string' && policy.reviewedBy.trim().length > 0 &&
    Number.isFinite(Date.parse(policy.expiresAt)) && Date.parse(policy.expiresAt) > now;
}

export function validatePolicy(policy) {
  if (!policy || !['pending', 'approved', 'rejected'].includes(policy.status) ||
      !['discovery_only', 'all_records'].includes(policy.scope) ||
      ['discover', 'apiAccess', 'store', 'publish'].some(key => typeof policy[key] !== 'boolean')) {
    throw new ImporterError('Invalid authorization policy.');
  }
  if (policy.status === 'approved' && (!policy.evidence?.trim() || !policy.reviewedBy?.trim() ||
      !Number.isFinite(Date.parse(policy.expiresAt)) || Date.parse(policy.expiresAt) <= Date.now())) {
    throw new ImporterError('Approved policies require current evidence, reviewer and future expiry.');
  }
  if (policy.publish && (!policy.store || !policy.apiAccess)) throw new ImporterError('Publishing requires authorized API access and storage.');
}

/** A directory licence never becomes a job-content grant. A separate, reviewed
 * provider/batch grant can authorize ONLY metadata and links for its allowlist. */
function validateDirectoryGrants(source) {
  const grant = source.listingPolicy;
  if (!grant) {
    if (source.autoOnboard || source.policy?.scope !== 'discovery_only' ||
        ['apiAccess', 'store', 'publish'].some(k => source.policy?.[k] !== false)) {
      throw new ImporterError('Directory metadata alone cannot authorize employer listings.');
    }
    return;
  }
  validatePolicy(grant);
  validatePolicy(source.directoryPolicy);
  if (!PROVIDERS.includes(grant.provider) || grant.contentMode !== 'metadata_only' ||
      grant.coverage !== 'verified_directory' || grant.scope !== 'all_records' || grant.discover !== false ||
      source.directoryPolicy.scope !== 'discovery_only' ||
      ['apiAccess', 'store', 'publish'].some(k => source.directoryPolicy[k] !== false) ||
      source.boardAllowlist.some(b => b.provider !== grant.provider ||
        (b.provider === 'greenhouse' && b.boardId.toLowerCase() === 'stripe'))) {
    throw new ImporterError('Directory batches require separate, provider-scoped metadata-only permission and exclude Stripe.');
  }
  if (source.policy?.scope === 'discovery_only') {
    if (source.autoOnboard || ['apiAccess', 'store', 'publish'].some(k => source.policy[k] !== false)) {
      throw new ImporterError('Discovery-only batches cannot enable listing collection.');
    }
    return;
  }
  if (!policyAllows(source.directoryPolicy, 'discover') || !policyAllows(grant, 'apiAccess') ||
      !policyAllows(grant, 'store') || source.policy?.contentMode !== 'metadata_only' ||
      source.policy?.status !== 'approved' || source.policy.discover !== true ||
      ['apiAccess', 'store', 'publish'].some(k => source.policy[k] !== grant[k]) ||
      source.policy.reviewedBy !== grant.reviewedBy ||
      !source.policy.evidence?.includes(grant.evidence) || !source.policy.evidence?.includes(source.directoryPolicy.evidence) ||
      Date.parse(source.policy.expiresAt) > Math.min(Date.parse(grant.expiresAt), Date.parse(source.directoryPolicy.expiresAt))) {
    throw new ImporterError('Automatic metadata onboarding needs a current directory review and a separate listing-use review.');
  }
}

export function validateSource(source) {
  if (!source || typeof source.id !== 'string' || !SLUG.test(source.id) || !SOURCE_KINDS.includes(source.kind) ||
      typeof source.enabled !== 'boolean' || typeof source.autoOnboard !== 'boolean' ||
      !Number.isInteger(source.intervalHours) || source.intervalHours < 1 || source.intervalHours > 8760 ||
      !Number.isInteger(source.boardIntervalHours) || source.boardIntervalHours < 1 || source.boardIntervalHours > 8760) {
    throw new ImporterError('Invalid discovery source configuration.');
  }
  publicSourceUrl(source.url);
  if(source.adapter!==undefined && source.adapter!=='lastround-ats-directory')throw new ImporterError('Unknown discovery adapter.');
  if(source.adapter==='lastround-ats-directory') {
    const url=publicSourceUrl(source.url);
    if(source.kind!=='csv_feed'||url.hostname!=='raw.githubusercontent.com'||
      !/^\/fyrosofttech\/lastroundai-hiring-data\/[0-9a-f]{40}\/ats-directory\/lastroundai-ats-company-directory-2026-08\.csv$/.test(url.pathname)||
      !Array.isArray(source.boardAllowlist)||!source.boardAllowlist.length||source.boardAllowlist.length>1000||
      source.boardAllowlist.some(b=>!PROVIDERS.includes(b.provider)||typeof b.boardId!=='string'||!SLUG.test(b.boardId)||
        (b.displayName!==undefined&&(typeof b.displayName!=='string'||!b.displayName.trim()||b.displayName.length>300)))) {
      throw new ImporterError('Directory discovery needs the pinned source, an allowlist, and discovery-only rights. Employer publication grants must be reviewed separately.');
    }
    const keys = source.boardAllowlist.map(b => `${b.provider}:${b.boardId.toLowerCase()}`);
    if (new Set(keys).size !== keys.length) throw new ImporterError('Duplicate directory board identity.');
    validateDirectoryGrants(source);
  }
  if(source.bearerEnv !== undefined && (typeof source.bearerEnv !== 'string' || !/^APPLYRA_FEED_[A-Z0-9_]+_TOKEN$/.test(source.bearerEnv))) {
    throw new ImporterError('Feed auth must name a dedicated APPLYRA_FEED_*_TOKEN backend variable.');
  }
  validatePolicy(source.policy);
  if (['sitemap', 'employer_page'].includes(source.kind) &&
      (typeof source.company !== 'string' || !source.company.trim() || source.robotsReviewed !== true)) {
    throw new ImporterError('Sitemaps/employer pages need an explicit company and a recorded robots/terms review.');
  }
}

export function validateConfig(config) {
  if (config?.version !== 1 || !Array.isArray(config.sources) || !Array.isArray(config.boards) || config.sources.length > 1000) {
    throw new ImporterError('Pipeline config needs version 1, sources and boards arrays.');
  }
  const seen = new Set();
  for (const source of config.sources) {
    validateSource(source);
    if (seen.has(source.id)) throw new ImporterError('Duplicate discovery source ID.');
    seen.add(source.id);
  }
  for (const board of config.boards) {
    if (!PROVIDERS.includes(board.provider) || typeof board.boardId !== 'string' || !SLUG.test(board.boardId) ||
        typeof board.enabled !== 'boolean' || typeof board.blocked !== 'boolean') throw new ImporterError('Invalid board policy override.');
    validatePolicy(board.policy);
  }
  return config;
}
