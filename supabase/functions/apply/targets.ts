// Which application pages one-click apply may open, and which hosts the browser may reach while it works.
// Real employers: only the public ATS application page tied to the listing's own board and posting ID
// (scripts/auto-apply/security.mjs targetFromListing). The controlled test form: Aplyvio's own page only.
import { targetFromListing, inApplicationScope } from '../../../scripts/auto-apply/security.mjs';

export type RunTarget = { provider: string; company: string; title: string; location: string | null; description: string;
  url: string; internshipId: string | null; boardId?: string; externalId?: string; targetKey: string; kind: 'employer' | 'controlled_test' };

// Same host lists as scripts/auto-apply/browser.mjs (kept here because that module loads the Node-only driver).
const PROVIDER_SITES: Record<string, RegExp> = { greenhouse: /(^|\.)greenhouse\.io$/, lever: /(^|\.)lever\.co$/, ashby: /(^|\.)ashbyhq\.com$/ };
const PROVIDER_STORAGE: Record<string, RegExp[]> = { greenhouse: [/^grnhse-prod-jben-us-east-1\.s3\.amazonaws\.com$/], lever: [],
  // Ashby's application page cannot render without its script/CDN host (observed 2026-11-18: blocking it = "no form").
  ashby: [/^cdn\.ashbyprd\.com$/] };
// CAPTCHA providers must be reachable so the student can complete a challenge in Live Browser. These providers use
// many (and dynamically named) subdomains — e.g. hCaptcha's per-challenge "<id>.w.hcaptcha.com" and imgs3/imgs4 —
// so whole-domain matches are required; a narrow list silently breaks the CAPTCHA and the submission always fails.
const SUPPORT_HOSTS = [/^fonts\.(googleapis|gstatic)\.com$/, /^(www\.)?(google|gstatic|recaptcha)\.com$/,
  /(^|\.)recaptcha\.net$/, /(^|\.)gstatic\.com$/, /^challenges\.cloudflare\.com$/, /(^|\.)hcaptcha\.com$/];
/** Employer résumé parsing / "autofill from résumé" endpoints: never needed, never allowed. */
export const PARSE_OR_AUTOFILL = /parse[-_]?resume|resume[-_]?pars|\/parse\b|autofill/i;

export const TEST_VARIANTS = { auto: 'automatic submission', captcha: 'with a CAPTCHA', question: 'with an unanswered question' } as const;
export type TestVariant = keyof typeof TEST_VARIANTS;

export function employerTarget(job: Record<string, unknown>): RunTarget {
  const t = targetFromListing(job);
  return { ...t, location: t.location ?? null, description: t.description ?? '', targetKey: `internship:${t.internshipId}`, kind: 'employer' };
}

/** Aplyvio's own controlled application form (public/apply-test). `formUrl` is fixed per environment by the backend. */
export function testTarget(variant: TestVariant, formUrl: string, receiverEnv: 'test' | 'main'): RunTarget {
  const u = new URL(formUrl); u.search = ''; u.hash = '';
  u.searchParams.set('variant', variant); u.searchParams.set('env', receiverEnv);
  return { provider: 'aplyvio_test', company: 'Aplyvio Test Employer', title: `Controlled application test (${TEST_VARIANTS[variant]})`,
    location: 'Remote, United States', description: 'A controlled form run by Aplyvio to verify one-click applications. Nothing is sent to an employer.',
    url: u.href, internshipId: null, targetKey: `test:${variant}`, kind: 'controlled_test' };
}

export type HostPolicy = { testOrigin?: string | null; receiverHosts?: string[]; extraHosts?: string[] };

export function hostAllowed(hostname: string, target: RunTarget, policy: HostPolicy = {}) {
  if (target.provider === 'aplyvio_test') {
    const testHost = policy.testOrigin ? new URL(policy.testOrigin).hostname : null;
    return hostname === testHost || (policy.receiverHosts ?? []).includes(hostname) || SUPPORT_HOSTS.some(re => re.test(hostname));
  }
  return Boolean(PROVIDER_SITES[target.provider]?.test(hostname)) || (PROVIDER_STORAGE[target.provider] ?? []).some(re => re.test(hostname))
    || SUPPORT_HOSTS.some(re => re.test(hostname)) || (policy.extraHosts ?? []).includes(hostname);
}

/** Is this the application page itself (before submitting, the browser never leaves it)? */
export function inScope(value: string, target: RunTarget, policy: HostPolicy = {}) {
  if (target.provider === 'aplyvio_test') {
    try { const u = new URL(value); return u.origin === new URL(policy.testOrigin ?? target.url).origin && /^\/apply-test\/?$/.test(u.pathname); }
    catch { return false; }
  }
  return inApplicationScope(value, { ...target, boardId: target.boardId, externalId: target.externalId });
}

/** After the submit click the page may move to the provider's confirmation page (same ATS site, or the test receiver). */
export function afterSubmitAllowed(value: string, target: RunTarget, policy: HostPolicy = {}) {
  try {
    const u = new URL(value);
    if (target.provider === 'aplyvio_test') return hostAllowed(u.hostname, target, policy) && !SUPPORT_HOSTS.some(re => re.test(u.hostname));
    return Boolean(PROVIDER_SITES[target.provider]?.test(u.hostname));
  } catch { return false; }
}
