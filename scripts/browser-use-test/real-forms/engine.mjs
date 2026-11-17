// Applyra autofill engine (prototype) for real ATS forms:
//   inventory -> match each question to saved Applyra data -> fill -> verify -> final re-check
//   -> required-question check -> review checklist.
// Never clicks submit-like buttons, never presses Enter, never submits.
import { matchQuestion, displayOf, choicesOf, queriesOf, questionText, patternsOf, chooseHowHeardOption } from './question-matcher.mjs';

/** Thrown when the form's options mean the student must decide (e.g. Applyra isn't listed as a source). */
export class NeedsStudent extends Error {
  constructor(status, reason, proposal = null) { super(reason); this.status = status; this.proposal = proposal; }
}
import { bestSchool } from './school-match.mjs';
import { MONTH_NAMES, isoDate, humanDate, formatDate, patternFromPlaceholder, sameDate } from './dates.mjs';
import { createHash } from 'node:crypto';
import { textPdf } from '../autofill/text-pdf.mjs';
import { attachResume } from './resume-upload.mjs';

// ---------- 1. Inventory (runs inside the page) ----------
export function inventoryInPage() {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const text = el => clean(el?.innerText || el?.textContent);
  const byIds = ids => clean(ids.split(/\s+/).map(id => text(document.getElementById(id))).join(' '));
  const questionLabel = el => {
    const q = el.closest('.application-question, fieldset, [role="group"], [role="radiogroup"], [class*="question" i], [class*="fieldEntry" i], [class*="field-entry" i]');
    if (!q) return '';
    if (q.getAttribute('aria-labelledby')) return byIds(q.getAttribute('aria-labelledby'));
    // Lever wraps its question AND the mutable upload filename/status in a <label>.
    // A combined selector chooses that wrapper first in DOM order, so selecting a
    // file falsely changes the approved question. Prefer the explicit question text.
    const l = q.querySelector(':scope legend, :scope .application-label')
      || q.querySelector(':scope label, :scope [class*="label" i], :scope [class*="title" i]');
    return clean(l ? (l.tagName === 'LABEL' ? labelText(l) : text(l)) : q.getAttribute('aria-label'));
  };
  const ownLabel = el => {
    if (el.getAttribute('aria-labelledby')) return byIds(el.getAttribute('aria-labelledby'));
    const lever = el.closest('.application-question')?.querySelector('.application-label');
    if (lever && !['checkbox', 'radio'].includes(el.type)) return text(lever);
    const labels = [...(el.labels || [])].map(l => labelText(l)).filter(Boolean);
    if (labels.length) return labels.join(' ');
    return clean(el.getAttribute('aria-label') || questionLabel(el) || el.placeholder);
  };
  // A label that wraps its control would otherwise include the control's own text (e.g. every <option>).
  function labelText(label) {
    if (!label.querySelector('input, select, textarea')) return text(label);
    const copy = label.cloneNode(true);
    copy.querySelectorAll('input, select, textarea').forEach(c => c.remove());
    return clean(copy.textContent);
  }
  const nearbyText = el => { let c = el; for (let i = 0; i < 2 && c.parentElement; i++) c = c.parentElement; return text(c).slice(0, 200); };
  const required = (el, label) => el.required || el.getAttribute('aria-required') === 'true' || /[*✱]\s*$/.test(label);
  const skip = el => ['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(el.type) || el.disabled ||
    /captcha/i.test(`${el.name} ${el.id} ${el.className}`) || (el.getAttribute('aria-hidden') === 'true' && el.type !== 'file') ||
    /^search$/i.test(clean(el.getAttribute('aria-label') || [...(el.labels || [])].map(text).join(' '))) ||
    // Controls inside an open popup (calendar, dropdown menu) aren't questions. Match roles only:
    // date inputs themselves often sit inside wrappers named "datepicker" (Ashby).
    Boolean(el.closest('[role="dialog"], [role="listbox"], [role="grid"]'));

  const fields = []; const groups = new Map(); let n = 0;
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (skip(el)) continue;
    const af = String(++n); el.setAttribute('data-applyra-af', af);
    if (el.type === 'checkbox' || el.type === 'radio') {
      const key = `${el.type}:${el.name || questionLabel(el)}`;
      if (!groups.has(key)) {
        const label = questionLabel(el) || ownLabel(el);
        const g = { af: [], kind: `${el.type}-group`, label, name: el.name, required: required(el, label), options: [] };
        groups.set(key, g); fields.push(g);
      }
      const g = groups.get(key); g.af.push(af); g.options.push(clean([...(el.labels || [])].map(labelText).join(' ')) || el.value);
      if (el.required) g.required = true;
      continue;
    }
    const label = ownLabel(el);
    const combobox = el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-autocomplete') || /select__input/.test(el.className);
    const kind = el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : el.type === 'file' ? 'file' : combobox ? 'combobox' : 'text';
    fields.push({ af: [af], kind, label, group: questionLabel(el), name: el.name || el.id || '', required: required(el, label),
      inputType: el.type, placeholder: el.placeholder || '', readOnly: el.readOnly, context: kind === 'file' ? nearbyText(el) : undefined,
      options: kind === 'select' ? [...el.options].map(o => clean(o.text)) : undefined });
  }
  return fields;
}

// ---------- 2. Reading values back (run inside the page) ----------
export async function verifyInPage({ af, kind }) {
  const el = document.querySelector(`[data-applyra-af="${af[0]}"]`);
  if (!el) return { actual: '(control disappeared)' };
  if (kind === 'file') {
    const f = el.files?.[0];
    if (!f) return { actual: '(no file)' };
    const buf = await f.arrayBuffer();
    const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
    return { actual: f.name, size: f.size, sha };
  }
  if (kind === 'select') return { actual: el.options[el.selectedIndex]?.text.trim() ?? '' };
  if (kind === 'combobox') {
    let c = el; for (let i = 0; i < 4 && c.parentElement; i++) c = c.parentElement;
    return { actual: `${el.value} ${(c.innerText || '')}`.replace(/\s+/g, ' ').trim() };
  }
  if (kind.endsWith('-group')) {
    return { actual: af.map(id => document.querySelector(`[data-applyra-af="${id}"]`)).filter(b => b?.checked)
      .map(b => [...(b.labels || [])].map(l => l.innerText).join(' ').replace(/\s+/g, ' ').trim() || b.value).join(', ') };
  }
  return { actual: el.value };
}

/** Whether a question currently has any answer on the page (for the required-question check). */
export function valueStateInPage({ af, kind }) {
  const els = af.map(id => document.querySelector(`[data-applyra-af="${id}"]`)).filter(Boolean);
  const el = els[0];
  if (!el) return false;
  if (kind.endsWith('-group')) return els.some(b => b.checked);
  if (kind === 'file') return (el.files?.length || 0) > 0;
  if (kind === 'select') return el.value !== '' && !/^(select|choose|please select|--)/i.test(el.options[el.selectedIndex]?.text.trim() || '');
  if (kind === 'combobox') {
    let c = el; for (let i = 0; i < 4 && c.parentElement; i++) c = c.parentElement;
    return el.value.trim() !== '' || Boolean(c.querySelector('[class*="single-value" i], [class*="singleValue"], [class*="multi-value" i]'));
  }
  return el.value.trim() !== '';
}

// ---------- 3. Option matching ----------
const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
export function bestOption(options, target) {
  const t = norm(target); const opts = options.map((o, i) => ({ i, n: norm(o) })).filter(x => x.n);
  if (!t) return -1;
  return (opts.find(x => x.n === t) || opts.find(x => x.n.startsWith(t)) || opts.find(x => t.length >= 3 && x.n.includes(t)) ||
    opts.find(x => x.n.length >= 4 && t.includes(x.n)))?.i ?? -1;
}
const firstMatch = (options, choices) => { for (const c of choices) { const i = bestOption(options, c); if (i >= 0) return i; } return -1; };
/**
 * Whole-word match for checkbox lists: "English (ENG)" matches "English", but "Java" never matches
 * "JavaScript" (found in the end-to-end test) and "C" never matches "C++".
 */
export function listOptionMatches(option, wanted) {
  const words = s => String(s).toLowerCase().replace(/c\+\+/g, 'cplusplus').replace(/c#/g, 'csharp').split(/[^a-z0-9]+/).filter(Boolean);
  const o = words(option); const w = words(wanted);
  return w.length > 0 && w.length <= o.length && w.every((t, i) => o[i] === t);
}
export const yesNoIndex = (options, yes) => options.findIndex(o => (yes ? /^\s*yes\b/i : /^\s*no\b/i).test(o));

/** Which option answers the question truthfully; { index: -1 } if none does. */
export function pickIndex(options, answer) {
  if (answer.kind === 'howHeard') {
    const r = chooseHowHeardOption(options, answer);
    if (r.index < 0) throw new NeedsStudent('needs_confirmation', r.reason, r.proposal);
    return r;
  }
  const patterns = patternsOf(answer);
  if (patterns) {
    const i = options.findIndex(o => patterns.some(p => p.test(o)));
    if (i >= 0 || answer.kind !== 'usPerson') return { index: i };
    // A Yes/No version of the U.S.-person question: only citizen / permanent resident / "none" answer it directly.
    const yes = ['us_citizen', 'us_permanent_resident'].includes(answer.value) ? true : answer.value === 'none' ? false : null;
    return { index: yes === null ? -1 : yesNoIndex(options, yes) };
  }
  if (answer.kind === 'boolean' || answer.kind === 'consent') return { index: yesNoIndex(options, answer.value) };
  return { index: firstMatch(options, choicesOf(answer)) };
}

// ---------- 4. Filling ----------
const blur = loc => loc.evaluate(el => el.blur()).catch(() => {});
const SUBMIT_LIKE = /submit|apply|send|finish|continue|next step|review application/i;

async function safeClick(locator) {
  const desc = await locator.evaluate(el => `${el.type || ''} ${el.innerText || ''} ${el.getAttribute('aria-label') || ''}`);
  if (/\bsubmit\b/i.test(desc) || (SUBMIT_LIKE.test(desc) && !/month|year|calendar/i.test(desc))) throw new Error(`refused to click a submit-like control ("${desc.trim().slice(0, 40)}")`);
  await locator.click();
}

async function pickFromCalendar(page, input, dt) {
  await input.click();
  const cal = page.locator('[role="dialog"]:visible, .react-datepicker:visible, .rdp:visible, [class*="calendar" i]:visible, [class*="datepicker" i]:visible').last();
  try { await cal.waitFor({ timeout: 4000 }); } catch { return 'no calendar opened'; }
  const target = dt.y * 12 + dt.m - 1;
  for (let i = 0; i < 60; i++) {
    const caption = await cal.evaluate((el, names) => {
      const m = (el.innerText || '').match(new RegExp(`(${names.join('|')})\\s+(\\d{4})`));
      return m ? [m[1], Number(m[2])] : null;
    }, MONTH_NAMES);
    if (!caption) return 'calendar has no month caption';
    const shown = caption[1] * 12 + MONTH_NAMES.indexOf(caption[0]);
    if (shown === target) break;
    const dir = shown < target ? 'next' : 'prev';
    const btn = cal.locator(`button[aria-label*="${dir}" i], [role="button"][aria-label*="${dir}" i], button[class*="${dir}" i]`).first();
    if (!(await btn.count())) return `no ${dir}-month button`;
    await safeClick(btn); await page.waitForTimeout(120);
    if (i === 59) return 'target month out of range';
  }
  const cells = cal.locator('button, [role="gridcell"], td');
  const idx = await cells.evaluateAll((els, { d, month, y }) => {
    const ok = el => el.offsetParent !== null && (el.innerText || '').trim() === String(d) && el.getAttribute('aria-disabled') !== 'true' &&
      !el.disabled && !/outside|disabled|other-month|muted/i.test(String(el.className));
    const labelled = els.findIndex(el => ok(el) && (el.getAttribute('aria-label') || '').includes(month) && (el.getAttribute('aria-label') || '').includes(String(y)));
    return labelled >= 0 ? labelled : els.findIndex(ok);
  }, { d: dt.d, month: MONTH_NAMES[dt.m - 1], y: dt.y });
  if (idx < 0) return 'day not found in calendar';
  await safeClick(cells.nth(idx));
  return null;
}

async function fillDate(page, field, input, dt) {
  if (field.inputType === 'date') { await input.fill(isoDate(dt)); return { how: 'native date input' }; }
  if (field.inputType === 'month') { await input.fill(isoDate(dt).slice(0, 7)); return { how: 'native month input' }; }
  if (!field.readOnly) {
    try {
      await input.click(); await input.fill('');
      await input.pressSequentially(formatDate(dt, patternFromPlaceholder(field.placeholder)), { delay: 30 });
      await page.keyboard.press('Escape'); await blur(input); await page.waitForTimeout(300);
      if (sameDate(await input.inputValue(), dt)) return { how: 'typed' };
    } catch { /* fall through to the calendar */ }
  }
  const problem = await pickFromCalendar(page, input, dt);
  if (problem) throw new Error(`could not set the date: typing was not accepted and calendar failed (${problem})`);
  return { how: 'picked in calendar' };
}

async function pickFromCombobox(page, input, queries, choose) {
  for (const query of queries) {
    await input.click(); await input.fill(''); await input.pressSequentially(query, { delay: 40 });
    const options = page.locator('[role="option"]:visible');
    try { await options.first().waitFor({ timeout: 6000 }); } catch { continue; }
    await page.waitForTimeout(500); // let async search results settle
    const texts = (await options.allInnerTexts()).map(t => t.trim());
    let pick;
    try { pick = choose(texts); } catch (error) {
      await page.keyboard.press('Escape'); await input.fill('').catch(() => {});
      throw error;
    }
    if (pick.ambiguous) { await page.keyboard.press('Escape'); return pick; }
    if (pick.index >= 0) { await options.nth(pick.index).click(); return { ...pick, chosen: texts[pick.index] }; }
  }
  await page.keyboard.press('Escape'); await input.fill('').catch(() => {});
  return null;
}

/** Fill one control with one answer. Returns { expected, note, review }; throws on failure. */
export async function fillAnswer(page, field, answer, { resume, resumeName, coverLetterName = 'Cover-Letter.pdf' }) {
  const L = af => page.locator(`[data-applyra-af="${af}"]`);
  const choices = answer.kind === 'file' ? [] : choicesOf(answer);
  switch (field.kind) {
    case 'file': {
      if (answer.kind === 'coverLetterFile') {
        // Only reached for a cover letter the student approved (answer library). Attached as a PDF.
        const buffer = textPdf({ title: coverLetterName.replace(/\.pdf$/, ''), text: answer.value });
        await L(field.af[0]).setInputFiles({ name: coverLetterName, mimeType: 'application/pdf', buffer });
        return { expected: coverLetterName, fileSha: createHash('sha256').update(buffer).digest('hex') };
      }
      await L(field.af[0]).setInputFiles({ name: resumeName, mimeType: 'application/pdf', buffer: resume });
      return { expected: resumeName };
    }

    case 'select': {
      let i; let note; let review = false;
      if (answer.kind === 'school') {
        const m = bestSchool(field.options, answer.value);
        if (m.ambiguous) throw new Error(`several possible schools: ${m.ambiguous.join(' | ')}`);
        i = m.index; if (m.match === 'other') { note = 'school not in the employer list: chose "Other"'; review = true; }
      } else ({ index: i, note } = pickIndex(field.options, answer));
      if (i < 0) throw new Error(`no option matches "${displayOf(answer)}"`);
      await L(field.af[0]).selectOption({ index: i });
      return { expected: field.options[i], note, review };
    }

    case 'combobox': {
      const input = L(field.af[0]);
      const choose = answer.kind === 'school' ? texts => bestSchool(texts, answer.value, { allowOther: false })
        : texts => pickIndex(texts, answer);
      let pick = await pickFromCombobox(page, input, queriesOf(answer), choose);
      if (pick?.ambiguous) throw new Error(`several possible schools: ${pick.ambiguous.join(' | ')}`);
      if (!pick && answer.kind === 'school') {
        pick = await pickFromCombobox(page, input, ['Other'], texts => ({ index: texts.findIndex(t => /^\s*other\b/i.test(t)) }));
        if (pick) return { expected: pick.chosen, note: 'school not found in the employer search: chose "Other"', review: true };
      }
      if (!pick) throw new Error(`no dropdown option matches "${displayOf(answer)}"`);
      return { expected: pick.chosen, note: answer.kind === 'school' && pick.score < 1 ? `matched "${pick.chosen}"` : undefined };
    }

    case 'checkbox-group': case 'radio-group': {
      // A single checkbox ("I consent to…", "I'm willing to relocate"): ticked means Yes.
      if (field.kind === 'checkbox-group' && field.options.length === 1 && ['boolean', 'consent'].includes(answer.kind)) {
        const box = L(field.af[0]);
        if (answer.value) await box.check(); else await box.uncheck();
        return { expected: answer.value ? field.options[0] : '' };
      }
      let picks;
      if (['boolean', 'consent', 'howHeard', 'usPerson', 'pattern'].includes(answer.kind) || answer.patterns) {
        const { index, note } = pickIndex(field.options, answer);
        if (index < 0) throw new Error(`no option matches "${displayOf(answer)}"`);
        await L(field.af[index]).check();
        return { expected: field.options[index], note };
      } else {
        const wanted = answer.kind === 'list' ? answer.value : choices;
        picks = field.kind === 'radio-group' ? [firstMatch(field.options, wanted)].filter(i => i >= 0)
          : field.options.map((o, i) => (wanted.some(w => listOptionMatches(o, w)) ? i : -1)).filter(i => i >= 0);
      }
      if (!picks.length) throw new Error(`no option matches "${displayOf(answer)}"`);
      for (const i of picks) await L(field.af[i]).check();
      const unmatched = answer.kind === 'list' && field.kind === 'checkbox-group'
        ? answer.value.filter(w => !picks.some(i => listOptionMatches(field.options[i], w))) : [];
      return { expected: picks.map(i => field.options[i]).join(', '), note: unmatched.length ? `no option for: ${unmatched.join(', ')}` : undefined };
    }

    case 'text': case 'textarea': {
      const input = L(field.af[0]);
      if (answer.kind === 'date' || (answer.kind === 'monthYear' && ['date', 'month'].includes(field.inputType))) {
        const { how } = await fillDate(page, field, input, answer.value);
        return { expected: humanDate(answer.value), date: answer.value, note: how,
          review: answer.kind === 'monthYear' ? true : undefined };
      }
      if (answer.kind === 'location') {
        // Location boxes often keep only a picked suggestion (Lever clears free text on blur).
        await input.fill(''); await input.pressSequentially(answer.city, { delay: 60 });
        const suggestions = page.locator('[role="option"]:visible, .dropdown-results > :visible, .pac-item:visible');
        try {
          await suggestions.first().waitFor({ timeout: 6000 }); await page.waitForTimeout(400);
          const i = firstMatch((await suggestions.allInnerTexts()).map(t => t.trim()), choices);
          if (i >= 0) { await suggestions.nth(i).click(); return { expected: await input.inputValue(), note: 'picked from suggestions' }; }
        } catch { /* no suggestion list */ }
        await input.fill(displayOf(answer));
        return { expected: displayOf(answer), note: 'typed; no suggestion list appeared' };
      }
      if (answer.kind === 'monthYear' && field.readOnly) {
        const { how } = await fillDate(page, field, input, answer.value);
        return { expected: humanDate(answer.value), date: answer.value, note: `${how}; day not saved in Applyra, used the 1st`, review: true };
      }
      await input.fill(displayOf(answer));
      return { expected: displayOf(answer) };
    }
    default: throw new Error(`unsupported control type ${field.kind}`);
  }
}

// ---------- 5. Whole-form autofill ----------
const valueMatches = (field, actual, expected, date) => {
  if (date) return sameDate(actual, date);
  if (field.kind === 'combobox') return actual.includes(expected) || (!/select\.\.\./i.test(actual) && expected.split(/\s+/).some(t => t.length >= 2 && actual.includes(t)));
  return actual === expected;
};

/**
 * Autofill every recognised question on the current page from saved Applyra data.
 * `confirmations` lists legal intents the student has explicitly confirmed for THIS application,
 * e.g. { workAuthorization: true }. Without it, legal answers are proposed but never entered.
 */
const UPLOAD_ROW_STATUS = { uploaded_confirmed: 'filled', attached_pending_submit: 'filled', rejected_type: 'needs_input',
  not_authorized: 'needs_authorization', upload_failed: 'failed', attach_failed: 'failed' };

export const STATUS_BY_POLICY = { confirm: 'needs_confirmation', input: 'needs_input', never: 'not_auto_answered', skip: 'skipped',
  decision: 'needs_decision', ai_draft: 'needs_ai_draft' };

/**
 * Autofill every recognised question on the current page from saved Applyra data.
 * `ctx` is the per-application session: employer, job title/location/country, discovery source,
 * `confirmations` (e.g. { "workAuthorization:FR": { answer: true } }), `consentDecisions` and
 * `shareDisclosures`. Without them, legal answers are only proposed and consents are left to the student.
 */
export async function autofillPage(page, { data, ctx = {}, resume, resumeName, resumeSha, resumeMimeType = 'application/pdf', coverLetterName, drafter = null, resolveAnswer = null, beforeField = null }) {
  const inventory = await page.evaluate(inventoryInPage);
  const rows = []; const filled = [];
  for (const field of inventory) {
    // Optional backend policy hook: decisions are bound to this exact inspected
    // question and application. Existing runners keep the original matcher.
    if (beforeField) await beforeField(field);
    const answer = resolveAnswer ? resolveAnswer(field) : matchQuestion(field, data, ctx);
    const row = { question: (questionText(field) || '(unlabelled)').replace(/\s+/g, ' ').slice(0, 140), kind: field.kind, required: field.required,
      intent: answer.intent, policy: answer.policy, source: answer.source, reason: answer.reason };
    if (answer.policy === 'confirm') row.proposedAnswer = displayOf(answer);
    if (answer.policy === 'ai_draft' && drafter) {
      // Draft only. An AI draft is NEVER typed into the form here: it waits for the student's approval
      // (approveDraft -> answer library), because some employer forms autosave what is entered.
      try {
        const draft = await drafter({ question: row.question, kind: answer.draftKind ?? 'essay', field });
        row.aiDraft = draft;
        row.status = draft.status === 'requires_student_approval' ? 'awaiting_approval' : 'needs_input';
        row.reason = draft.status === 'requires_student_approval' ? 'AI draft ready: review, edit and approve it before it is entered'
          : `Not enough saved information for an honest draft: ${draft.missingInformation.join('; ')}`;
      } catch (error) {
        row.status = 'needs_ai_draft'; row.reason = `AI draft unavailable (${error.code ?? 'error'}): ${error.message}`.slice(0, 200);
      }
      rows.push({ row, field }); continue;
    }
    if (answer.policy !== 'auto') {
      row.status = STATUS_BY_POLICY[answer.policy];
      rows.push({ row, field }); continue;
    }
    if (answer.intent === 'resume') {
      // The student's original résumé, only with their authorization for this employer (see resume-upload.mjs).
      const result = await attachResume(page, page.locator(`[data-applyra-af="${field.af[0]}"]`),
        { file: resume ? { buffer: resume, name: resumeName, mimeType: resumeMimeType, sha256: resumeSha } : null, share: ctx.resumeShare });
      row.upload = { status: result.status, transmissions: result.transmissions ?? [] };
      row.status = UPLOAD_ROW_STATUS[result.status];
      if (row.status === 'filled') { row.value = resumeName; row.note = result.detail; } else row.reason = result.detail;
      // An input left holding the file is re-checked at the end; a confirmed server upload is not (sites may move the file).
      if (result.status === 'attached_pending_submit') filled.push({ row, field, expected: resumeName, fileSha: resumeSha });
      rows.push({ row, field }); continue;
    }
    if (answer.confirmKey && ctx.confirmations?.[answer.confirmKey]) row.confirmedForThisApplication = true;
    if (answer.decisionKey) row.decidedByStudent = true;
    try {
      const r = await fillAnswer(page, field, answer, { resume, resumeName, coverLetterName });
      const v = await page.evaluate(verifyInPage, { af: field.af, kind: field.kind });
      const ok = field.kind === 'file' ? v.actual === r.expected && v.sha === (r.fileSha ?? resumeSha) : valueMatches(field, v.actual, r.expected, r.date);
      row.status = ok ? (r.review || answer.review ? 'filled_review' : 'filled') : 'failed';
      row.value = r.expected; row.note = r.note;
      if (!ok) row.reason = `expected "${r.expected}", page shows "${String(v.actual).slice(0, 80)}"`;
      if (ok) filled.push({ row, field, expected: r.expected, date: r.date, fileSha: r.fileSha });
    } catch (error) {
      if (error instanceof NeedsStudent) {
        row.status = error.status; row.reason = error.message;
        if (error.proposal) row.proposedAnswer = error.proposal;
      } else {
        row.status = 'failed'; row.reason = error.message.split('\n')[0].slice(0, 180);
      }
    }
    rows.push({ row, field });
  }

  // Final pass: employer scripts can clear or rewrite values after focus moves on.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.waitForTimeout(1000);
  for (const { row, field, expected, date, fileSha } of filled) {
    const v = await page.evaluate(verifyInPage, { af: field.af, kind: field.kind });
    const ok = field.kind === 'file' ? v.actual === expected && v.sha === (fileSha ?? resumeSha) : valueMatches(field, v.actual, expected, date);
    if (!ok) {
      row.status = 'cleared';
      row.reason = field.kind === 'file' ? `the employer page removed the attached file (${v.actual})`
        : `filled with "${expected}", but the employer page later changed it to "${String(v.actual).slice(0, 80)}"`;
    }
  }
  // Required questions that still have no answer on the page.
  for (const { row, field } of rows) {
    if (field.required && !(await page.evaluate(valueStateInPage, { af: field.af, kind: field.kind }))) row.requiredUnanswered = true;
  }
  return { questions: inventory.length, rows: rows.map(r => r.row) };
}
