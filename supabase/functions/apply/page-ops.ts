// Browser-side checks for one-click apply: blockers (CAPTCHA, login, closed postings, automation bans), the submit
// button, and what happened after submitting. Works with any Playwright Page. Never solves or bypasses a challenge.
// deno-lint-ignore-file no-explicit-any
import type { Page } from 'playwright-core';

export type Blocker = { kind: 'captcha' | 'login' | 'closed' | 'automation_prohibited' | 'unavailable'; detail: string };

/** Runs in the page: is a human-verification challenge waiting for a person? */
export function challengeInPage() {
  const visible = (el: Element | null) => {
    if (!el) return false;
    const r = (el as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(el as HTMLElement);
    return r.width >= 40 && r.height >= 40 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const frames = [...document.querySelectorAll('iframe')] as HTMLIFrameElement[];
  const src = (f: HTMLIFrameElement) => `${f.src || ''} ${f.title || ''}`;
  // An open challenge (image grid, hCaptcha puzzle, Turnstile/Cloudflare interstitial).
  const open = frames.find(f => visible(f) && (/recaptcha\/(api2|enterprise)\/bframe/.test(f.src) ||
    (/hcaptcha/.test(f.src) && /challenge/i.test(src(f))) || /challenges\.cloudflare\.com/.test(f.src)));
  if (open) return { waiting: true, kind: 'challenge' };
  // A checkbox widget ("I'm not a robot") that has not been completed. Invisible/score-based widgets never count.
  const response = (name: string) => [...document.querySelectorAll(`[name="${name}"]`)].some(e => ((e as HTMLTextAreaElement).value || '').length > 0);
  const anchor = frames.find(f => visible(f) && /recaptcha\/(api2|enterprise)\/anchor/.test(f.src) && !/size=invisible/.test(f.src));
  if (anchor && !response('g-recaptcha-response')) return { waiting: true, kind: 'recaptcha_checkbox' };
  const hcap = frames.find(f => visible(f) && /hcaptcha/.test(f.src) && /checkbox/i.test(src(f)));
  if (hcap && !response('h-captcha-response')) return { waiting: true, kind: 'hcaptcha_checkbox' };
  const turnstile = document.querySelector('.cf-turnstile, [data-sitekey][class*="turnstile" i]');
  if (turnstile && visible(turnstile) && !response('cf-turnstile-response')) return { waiting: true, kind: 'turnstile' };
  const title = document.title || '';
  if (/just a moment|attention required|verify you are human|are you a robot|security check/i.test(title)) return { waiting: true, kind: 'interstitial' };
  return { waiting: false, kind: null };
}

/** Challenges that sit inside the form itself ("I'm not a robot" boxes): filled around, completed just before submitting. */
export const INLINE_CHALLENGES = ['recaptcha_checkbox', 'hcaptcha_checkbox', 'turnstile'];

/** Anything that stops automation before or while filling. */
export async function detectBlocker(page: Page): Promise<Blocker | null> {
  const challenge = await page.evaluate(challengeInPage).catch(() => ({ waiting: false, kind: null }));
  if (challenge.waiting && !INLINE_CHALLENGES.includes(String(challenge.kind))) return { kind: 'captcha', detail: String(challenge.kind) };
  const info = await page.evaluate(() => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 20000);
    const inputs = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(e => (e as HTMLElement).offsetParent !== null).length;
    const password = [...document.querySelectorAll('input[type=password]')].some(e => (e as HTMLElement).offsetParent !== null);
    return { text, inputs, password, path: location.pathname, title: document.title };
  }).catch(() => ({ text: '', inputs: 0, password: false, path: '', title: '' }));
  if (/(automated|automation|bots?|scripts?|auto-?apply)\b.{0,80}(prohibited|not (allowed|permitted)|forbidden|banned)|do not use (any )?(bots|automation|automated (tools|software))/i.test(info.text))
    return { kind: 'automation_prohibited', detail: 'The employer says automated applications are not allowed' };
  if (info.password || /\/(login|signin|sign_in|sign-in)\b/i.test(info.path)) return { kind: 'login', detail: 'The employer requires signing in to an account' };
  if (info.inputs === 0 && /no longer (accepting applications|available|open|active)|position (has been )?(filled|closed)|job (is )?(closed|not found|no longer)|page (was )?not found|\b404\b/i.test(info.text + ' ' + info.title))
    return { kind: 'closed', detail: 'This posting is closed or no longer available' };
  return null;
}

/** Runs in the page: tag the application's single submit control. Returns its label, or why there is none. */
export function tagSubmitInPage() {
  for (const el of document.querySelectorAll('[data-aplyvio-submit]')) el.removeAttribute('data-aplyvio-submit');
  const label = (el: Element) => ((el as HTMLInputElement).value || (el as HTMLElement).innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const shown = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const all = [...document.querySelectorAll('button, input[type=submit], input[type=button], [role=button]')]
    .filter(el => shown(el) && !(el as HTMLButtonElement).disabled && !el.closest('[role=dialog], [role=listbox], [role=menu]'));
  const SUBMIT = /^(submit( your)?( application)?|apply( now)?|send( my)? application|submit (and|&) apply|complete application)$/i;
  const named = all.filter(el => SUBMIT.test(label(el)));
  let pick: Element | undefined;
  if (named.length === 1) pick = named[0];
  else if (named.length > 1) {
    // Prefer the control that submits the form holding the application's fields.
    const forms = named.map(el => (el as HTMLButtonElement).form ?? el.closest('form'));
    const best = named.map((el, i) => ({ el, n: forms[i]?.querySelectorAll('input, select, textarea').length ?? 0 })).sort((a, b) => b.n - a.n);
    if (best[0].n > 0 && (best.length < 2 || best[0].n > best[1].n)) pick = best[0].el;
  } else {
    const typed = all.filter(el => ((el as HTMLButtonElement).type === 'submit') && ((el as HTMLButtonElement).form?.querySelectorAll('input, select, textarea').length ?? 0) > 2);
    if (typed.length === 1 && !/search|filter|subscribe|sign ?in|log ?in/i.test(label(typed[0]))) pick = typed[0];
  }
  if (!pick) return { ok: false, reason: named.length > 1 ? 'several submit buttons' : 'no submit button', candidates: named.length };
  pick.setAttribute('data-aplyvio-submit', '1');
  return { ok: true, label: label(pick).slice(0, 80) };
}

/** Runs in every frame: the submit guard. Form submission stays blocked until Aplyvio deliberately submits. */
export function submitGuardScript() {
  // deno-lint-ignore no-explicit-any
  const w = window as Window & { __aplyvioSubmitAllowed?: boolean; __aplyvioSubmitGuard?: boolean };
  if (w.__aplyvioSubmitAllowed !== true) w.__aplyvioSubmitAllowed = false;
  if (w.__aplyvioSubmitGuard) return; w.__aplyvioSubmitGuard = true;
  document.addEventListener('submit', e => { if (w.__aplyvioSubmitAllowed !== true) e.preventDefault(); }, true);
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { if (w.__aplyvioSubmitAllowed === true) submit.call(this); };
  const request = HTMLFormElement.prototype.requestSubmit;
  HTMLFormElement.prototype.requestSubmit = function (...args: [HTMLElement?]) { if (w.__aplyvioSubmitAllowed === true) request.apply(this, args); };
}
export async function allowSubmit(page: Page, allowed: boolean) {
  for (const frame of page.frames()) await frame.evaluate((v: boolean) => { (window as unknown as { __aplyvioSubmitAllowed: boolean }).__aplyvioSubmitAllowed = v; }, allowed).catch(() => {});
}

const CONFIRM_URL: Record<string, RegExp> = {
  greenhouse: /\/confirmation\b|\/thank[-_]?you\b/i, lever: /\/thanks\/?$/i, ashby: /\/(application\/)?(submitted|thanks|confirmation)\b/i,
  aplyvio_test: /\/apply-test\/thanks\/?$/i,
};
const CONFIRM_TEXT = /(?:^|[.!?]\s+)(thank(?:s| you) for (?:applying|submitting|your application)|(?:your )?application (?:has been |was )?(?:successfully )?(?:received|submitted|sent)|we(?:['’]ve| have) received your application|successfully submitted|your application is complete)(?=$|[.!?])/i;
export type Outcome = { state: 'confirmed'; evidence: { kind: string; url: string; text: string; receipt?: string } }
  | { state: 'errors'; messages: string[]; invalid: string[] } | { state: 'captcha'; detail: string } | { state: 'pending'; formPresent: boolean };

/** What the employer page shows after the submit click. A click alone is never treated as success. */

export async function readOutcome(
  page: Page,
  provider: string,
  formUrl: string
): Promise<Outcome> {
  const url = page.url();

  const snap = await page.evaluate(() => {
    const vis = (e: Element) =>
      (e as HTMLElement).offsetParent !== null;

    const text = (document.body?.innerText || '')
      .replace(/\s+/g, ' ')
      .slice(0, 20000);

    const formPresent = [
      ...document.querySelectorAll(
        'input[type=file], textarea, input[type=text], input[type=email], input[type=tel], select'
      )
    ].filter(vis).length >= 2;

    const errorEls = [
      ...document.querySelectorAll(
        '[role=alert], [aria-live=assertive], .error, .errors, .field-error, .error-message, [class*="error" i]:not(svg):not(path), .invalid-feedback'
      )
    ]
      .filter(e => vis(e))
      .map(e =>
        (e as HTMLElement).innerText
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(t => t.length >= 3 && t.length <= 300);

    const invalid = [
      ...document.querySelectorAll('[aria-invalid="true"]')
    ]
      .filter(vis)
      .map(e => (e as HTMLInputElement).name || e.id || '')
      .filter(Boolean);

    const receipt =
      new URLSearchParams(location.search).get('receipt') ||
      (document.querySelector(
        '[data-aplyvio-receipt]'
      ) as HTMLElement | null)?.dataset.aplyvioReceipt ||
      null;

    return {
      text,
      formPresent,
      errors: [...new Set(errorEls)].slice(0, 6),
      invalid: [...new Set(invalid)].slice(0, 20),
      receipt
    };
  }).catch(() => null);

  // A browser read failure cannot establish submission.
  if (!snap) {
    return { state: 'pending', formPresent: true };
  }

  // Human-verification challenges take priority.
  const challenge = await page
    .evaluate(challengeInPage)
    .catch(() => null);

  if (!challenge) {
    return { state: 'pending', formPresent: snap.formPresent };
  }

  if (challenge.waiting) {
    return {
      state: 'captcha',
      detail: String(challenge.kind)
    };
  }

  // Avoid confirming evidence from a page that changed
  // during verification.
  if (page.url() !== url) {
    return { state: 'pending', formPresent: true };
  }

  // Only explicit invalid-field markers on the original form
  // qualify as a candidate for targeted recovery.
  // Generic alerts alone cannot establish rejection.
  if (
    snap.formPresent &&
    snap.invalid.length > 0 &&
    url === formUrl &&
    !CONFIRM_TEXT.test(snap.text)
  ) {
    return {
      state: 'errors',
      messages: snap.errors,
      invalid: snap.invalid
    };
  }

  // Conflicting evidence without a detectable form
  // should remain uncertain.
  if (snap.errors.length || snap.invalid.length) {
    return {
      state: 'pending',
      formPresent: snap.formPresent
    };
  }

  let cleanUrl: string;
  let urlConfirmed: boolean;

  try {
    const parsed = new URL(url);

    cleanUrl = parsed.origin + parsed.pathname;

    urlConfirmed =
      url !== formUrl &&
      (CONFIRM_URL[provider]?.test(parsed.pathname) ?? false);
  } catch {
    return { state: 'pending', formPresent: snap.formPresent };
  }

  const textMatch = CONFIRM_TEXT.exec(snap.text);

  // A confirmation URL alone is not sufficient.
  // Require explicit confirmation text and no remaining form.
  if (textMatch && !snap.formPresent) {
    return {
      state: 'confirmed',
      evidence: {
        kind: urlConfirmed
          ? 'confirmation_page'
          : 'confirmation_message',
        url: cleanUrl,
        text: textMatch[0].trim().slice(0, 200),
        ...(snap.receipt
          ? { receipt: String(snap.receipt).slice(0, 64) }
          : {})
      }
    };
  }

  return {
    state: 'pending',
    formPresent: snap.formPresent
  };
}


/** Poll the outcome after submitting, up to `ms`. */
export async function waitForOutcome(page: Page, provider: string, formUrl: string, ms: number, isOutOfTime: () => boolean): Promise<Outcome> {
  const start = Date.now(); let last: Outcome = { state: 'pending', formPresent: true };
  while (Date.now() - start < ms && !isOutOfTime()) {
    await page.waitForTimeout(1000);
    last = await readOutcome(page, provider, formUrl);
    if (last.state === 'confirmed' || last.state === 'captcha') return last;
    // Validation errors usually render at once; give the page 3 s so a slow confirmation is not mistaken for an error.
    if (last.state === 'errors' && Date.now() - start > 3000) return last;
  }
  return last;
}
