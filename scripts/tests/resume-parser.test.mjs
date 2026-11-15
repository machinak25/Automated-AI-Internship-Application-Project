import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8 } from 'fflate';
import { extractResume } from '../../supabase/functions/resume-prefill/extract.ts';
import { parseWithModel, MODEL } from '../../supabase/functions/resume-prefill/model.ts';
import { validateResumeDraft, validateReview } from '../../supabase/functions/_shared/resume-contract.ts';
import { pdf, docx, lines, draft } from './resume-fixtures.mjs';
const PDF = 'application/pdf', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
test('real PDF and DOCX extraction preserves jobs, overlapping dates, links and skills', async () => {
  for (const [file, mime] of [[pdf(), PDF], [docx(), DOCX]]) {
    const text = await extractResume(file, mime);
    for (const value of ['Jordan Example', 'jordan@example.edu', 'January 2025', 'September 2024', 'Python, SQL, JavaScript', 'https://example.org/planner']) assert.ok(text.includes(value), value);
    const result = validateResumeDraft(draft(), text);
    assert.equal(result.entries.length, 5);
    assert.equal(result.entries[0].fields.find(f => f.key === 'is_current').value, 'true');
    assert.equal(result.entries[1].fields.find(f => f.key === 'start_year').value, '2024');
    assert.equal(result.fields.find(f => f.key === 'questionnaire.programming_languages').value, 'Python, SQL, JavaScript');
  }
});
test('missing information stays blank; fabricated facts, unsupported dates and false current flags are discarded', () => {
  const result = validateResumeDraft({ fields: [{ key: 'profile.major', value: 'Physics', evidence: 'Example University' }, { key: 'profile.gpa', value: '4.0', evidence: 'GPA: 3.80' }],
    entries: [{ entry_type: 'work', fields: [{ key: 'title', value: 'Tutor', evidence: 'Tutor' }, { key: 'is_current', value: 'true', evidence: 'Tutor' }, { key: 'end_year', value: '2026', evidence: 'May 2025' }] }] }, lines.join('\n'));
  assert.deepEqual(result.fields, []);
  assert.deepEqual(result.entries[0].fields.map(f => f.key), ['title']);
  assert.throws(() => validateResumeDraft({ fields: [{ key: 'questionnaire.requires_sponsorship', value: 'false', evidence: 'Tutor' }], entries: [] }, lines.join('\n')));
  assert.deepEqual(validateResumeDraft({ fields: [], entries: [] }, 'No facts'), { fields: [], entries: [] });
});
test('structured model request has no tools or retained response, and validates actual returned JSON', async () => {
  let calls = 0;
  const parsed = await parseWithModel(lines.join('\n'), 'synthetic-not-a-key', async (url, options) => {
    calls++; const body = JSON.parse(options.body);
    assert.equal(url, 'https://api.openai.com/v1/responses'); assert.equal(body.store, false); assert.equal(body.model, MODEL);
    assert.equal(MODEL, 'gpt-6-luna', 'GPT-6 Luna only');
    assert.equal(body.text.format.strict, true); assert.equal(body.max_output_tokens, 10000); assert.equal(body.tools, undefined);
    return Response.json({ model: 'gpt-6-luna', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(draft()) }] }] });
  });
  assert.equal(calls, 1); assert.equal(parsed.entries.length, 5);
});
test('API limits, failures, refusal, truncation and malformed output fail safely without hidden paid retries', async () => {
  for (const [response, code] of [[new Response('', { status: 429 }), 'provider_busy'], [new Response('', { status: 500 }), 'provider_unavailable'],
    [Response.json({ model: 'gpt-6-luna', status: 'incomplete' }), 'incomplete_model_output'], [Response.json({ model: 'gpt-6-luna', status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }), 'model_refused'],
    [Response.json({ model: 'gpt-6-luna', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'bad json' }] }] }), 'invalid_model_output'],
    // Luna unavailable/inaccessible, or an answer from any other model: fail, one call, no fallback model.
    [new Response('{"error":{"code":"model_not_found"}}', { status: 404 }), 'provider_unavailable'],
    [Response.json({ model: 'gpt-5.4-mini-2026-03-17', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(draft()) }] }] }), 'provider_unavailable'],
    [Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(draft()) }] }] }), 'provider_unavailable']]) {
    let calls = 0;
    await assert.rejects(parseWithModel('synthetic', 'synthetic', async () => { calls++; return response; }), new RegExp(code));
    assert.equal(calls, 1);
  }
});
test('binary, empty, scanned, excessive text, ZIP bombs and XML entities are rejected', async () => {
  await assert.rejects(extractResume(strToU8('not pdf'), PDF), /invalid_pdf/);
  await assert.rejects(extractResume(new Uint8Array(0), PDF), /invalid_file_size/);
  await assert.rejects(extractResume(new Uint8Array(5242881), PDF), /invalid_file_size/);
  await assert.rejects(extractResume(pdf([]), PDF), /no_readable_text/);
  await assert.rejects(extractResume(docx(['x'.repeat(41000)]), DOCX), /document_too_long/);
  await assert.rejects(extractResume(docx(lines, { 'word/header1.xml': strToU8('x'.repeat(2 * 1024 * 1024)) }), DOCX), /invalid_docx|document_too_complex/);
  await assert.rejects(extractResume(docx(lines, { 'word/header1.xml': strToU8('<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]><foo>&x;</foo>') }), DOCX), /invalid_docx/);
});
test('review accepts only permitted profile/skills/entry fields, never sensitive or arbitrary DB columns', () => {
  assert.throws(() => validateReview([{ key: 'profile.age', value: '21', expected: null, replace: false }], []));
  assert.throws(() => validateReview([{ key: 'profile.github_url', value: 'javascript:alert(1)', expected: null, replace: false }], []));
  assert.throws(() => validateReview([], [{ entry_type: 'work', fields: { title: 'Tutor', user_id: 'another-user' }, source_index: 0 }]));
});
