// Education → profile answers, and token/cost logging. Synthetic text only; the model is mocked (no network, no key).
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateResumeDraft } from '../../supabase/functions/_shared/resume-contract.ts';
import { usageLogLine } from '../../supabase/functions/_shared/openai-model.ts';
import { parseWithModel, PROMPT } from '../../supabase/functions/resume-prefill/model.ts';

const f = (key, value, evidence = value) => ({ key, value, evidence });
// The synthetic TEST résumé's education line, exactly as the live TEST extraction returned it (entry only, no profile answers).
const LINE = 'Example State University - B.S. Computer Science, expected 2028';
const TEXT = ['Jordan Rivera', 'jordan.rivera@example.edu  |  (617) 555-0142', 'Education', LINE, 'Skills', 'Python, SQL, JavaScript'].join('\n');
const liveEntry = () => ({ entry_type: 'education', fields: [f('title', 'B.S. Computer Science', LINE), f('organization', 'Example State University', LINE), f('end_year', '2028', LINE)] });
const profile = draft => Object.fromEntries(draft.fields.filter(x => x.key.startsWith('profile.')).map(x => [x.key.slice(8), x.value]));

test('the only school fills school, degree, major and expected graduation year, each quoted from the résumé', () => {
  const out = validateResumeDraft({ fields: [], entries: [liveEntry()] }, TEXT);
  assert.deepEqual(profile(out), { school: 'Example State University', degree_level: 'bachelors', major: 'Computer Science', graduation_year: '2028' });
  assert.ok(out.fields.every(x => x.evidence === LINE), 'evidence is the résumé line itself');
  assert.equal(out.fields.find(x => x.key === 'profile.graduation_month'), undefined, 'no month is stated, so none is invented');
  assert.equal(out.entries.length, 1, 'the education entry is kept as well');
});

test('common degree wordings map to the right degree and major', () => {
  const cases = [
    ['Bachelor of Science in Mechanical Engineering', 'bachelors', 'Mechanical Engineering'],
    ["Bachelor's in Economics, Minor in History", 'bachelors', 'Economics'],
    ['B.A. Psychology', 'bachelors', 'Psychology'],
    ['M.S. in Data Science', 'masters', 'Data Science'],
    ['MBA, Finance', 'masters', 'Finance'],
    ['Associate of Arts in Liberal Studies', 'associate', 'Liberal Studies'],
  ];
  for (const [title, degree, major] of cases) {
    const line = `Example College | ${title} | May 2027`;
    const text = `Education\n${line}`;
    const out = validateResumeDraft({ fields: [], entries: [{ entry_type: 'education', fields: [f('title', title, line), f('organization', 'Example College', line), f('end_month', '5', line), f('end_year', '2027', line)] }] }, text);
    assert.deepEqual(profile(out), { school: 'Example College', degree_level: degree, major, ...(title.includes('Minor in History') ? { minor: 'History' } : {}), graduation_year: '2027', graduation_month: '5' }, title);
  }
});

test('nothing is guessed: ambiguous schools, missing degree words, unquoted values and existing model answers', () => {
  const two = 'Example University | B.S. Biology | 2024\nOther College | B.A. Art | 2020';
  const twoSchools = [{ entry_type: 'education', fields: [f('title', 'B.S. Biology', 'Example University | B.S. Biology | 2024'), f('organization', 'Example University', 'Example University | B.S. Biology | 2024'), f('end_year', '2024', 'Example University | B.S. Biology | 2024')] },
    { entry_type: 'education', fields: [f('title', 'B.A. Art', 'Other College | B.A. Art | 2020'), f('organization', 'Other College', 'Other College | B.A. Art | 2020'), f('end_year', '2020', 'Other College | B.A. Art | 2020')] }];
  assert.deepEqual(profile(validateResumeDraft({ fields: [], entries: twoSchools }, two)), {}, 'two finished schools: which one is primary is unknown');

  const current = 'Example University | B.S. Biology | Expected 2027\nOther College | A.A. General Studies | 2023';
  const withCurrent = [{ entry_type: 'education', fields: [f('title', 'B.S. Biology', 'Example University | B.S. Biology | Expected 2027'), f('organization', 'Example University', 'Example University | B.S. Biology | Expected 2027'), f('end_year', '2027', 'Example University | B.S. Biology | Expected 2027')] },
    { entry_type: 'education', fields: [f('title', 'A.A. General Studies', 'Other College | A.A. General Studies | 2023'), f('organization', 'Other College', 'Other College | A.A. General Studies | 2023'), f('end_year', '2023', 'Other College | A.A. General Studies | 2023')] }];
  assert.deepEqual(profile(validateResumeDraft({ fields: [], entries: withCurrent }, current)), { school: 'Example University', degree_level: 'bachelors', major: 'Biology', graduation_year: '2027' }, 'exactly one school in progress');

  const noDegree = 'Example University\nComputer Science';
  const out = validateResumeDraft({ fields: [], entries: [{ entry_type: 'education', fields: [f('title', 'Computer Science'), f('organization', 'Example University')] }] }, noDegree);
  assert.deepEqual(profile(out), { school: 'Example University' }, 'a title without a stated degree gives no degree and no guessed major');

  const bare = validateResumeDraft({ fields: [], entries: [{ entry_type: 'education', fields: [f('title', "Bachelor's degree"), f('organization', 'Example University')] }] }, "Example University\nBachelor's degree");
  assert.equal(profile(bare).major, undefined, 'a degree with no field of study gives no major');
  assert.equal(profile(bare).degree_level, 'bachelors');

  const kept = validateResumeDraft({ fields: [f('profile.major', 'Computer Science and Statistics', 'B.S. Computer Science and Statistics')], entries: [liveEntry()] },
    `${TEXT}\nB.S. Computer Science and Statistics`);
  assert.equal(profile(kept).major, 'Computer Science and Statistics', 'a model answer is never replaced by the derived one');

  const fabricated = validateResumeDraft({ fields: [], entries: [{ entry_type: 'education', fields: [f('title', 'B.S. Physics', 'Example State University - B.S. Physics'), f('organization', 'Example State University', LINE)] }] }, TEXT);
  assert.equal(fabricated.entries.length, 0, 'an education entry whose title is not in the résumé is dropped');
  assert.deepEqual(profile(fabricated), {});
});

test('"expected" studies are never saved as finished, and the prompt asks for profile education fields', () => {
  const out = validateResumeDraft({ fields: [], entries: [{ entry_type: 'education', fields: [...liveEntry().fields, f('is_current', 'false', LINE)] }] }, TEXT);
  assert.equal(out.entries[0].fields.find(x => x.key === 'is_current'), undefined);
  for (const phrase of ['ALSO fill profile.school', 'degree_level bachelors, major Computer Science', 'leave the profile education fields empty']) assert.ok(PROMPT.includes(phrase), phrase);
});

const reply = (usage, model = 'gpt-6-luna') => async () => Response.json({ model, status: 'completed', usage,
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ fields: [f('profile.full_name', 'Jordan Rivera')], entries: [liveEntry()] }) }] }] });

test('each model response logs input/output tokens and estimated cost, and nothing from the résumé', async () => {
  const lines = [];
  const draft = await parseWithModel(TEXT, 'sk-synthetic-not-a-key', reply({ input_tokens: 1250, input_tokens_details: { cached_tokens: 250 }, output_tokens: 620, output_tokens_details: { reasoning_tokens: 0 } }), l => lines.push(l));
  assert.equal(lines.length, 1);
  const logged = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(logged), ['event', 'model', 'input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_tokens', 'estimated_usd']);
  assert.deepEqual(logged, { event: 'openai_usage', model: 'gpt-6-luna', input_tokens: 1250, cached_input_tokens: 250, output_tokens: 620, reasoning_tokens: 0,
    estimated_usd: Number(((1000 * 0.1 + 250 * 0.01 + 620 * 0.5) / 1e6).toFixed(6)) });
  for (const secret of ['Jordan', 'Rivera', 'example.edu', '617', 'Example State', 'Computer Science', 'sk-synthetic']) assert.ok(!lines[0].includes(secret), secret);
  assert.ok(draft.fields.length > 0, 'the draft is still returned');
});

test('usage logging tolerates missing or hostile usage fields and never echoes them', async () => {
  const lines = [];
  await parseWithModel(TEXT, 'k', reply(undefined), l => lines.push(l));
  assert.equal(lines.length, 0, 'no usage, no line');
  const hostile = usageLogLine({ model: 'Jordan Rivera <jordan.rivera@example.edu>', usage: { input_tokens: 'Jordan Rivera', output_tokens: -5, extra: 'résumé text', input_tokens_details: { cached_tokens: 1e9 } } });
  assert.equal(hostile.model, 'unexpected');
  assert.equal(hostile.input_tokens, 0); assert.equal(hostile.output_tokens, 0);
  assert.ok(!JSON.stringify(hostile).includes('Jordan') && !JSON.stringify(hostile).includes('résumé'));
  // Usage is still logged when the response is then discarded for naming another model, because it was still billed.
  const discarded = [];
  await assert.rejects(parseWithModel(TEXT, 'k', reply({ input_tokens: 10, output_tokens: 5 }, 'gpt-5.4-mini'), l => discarded.push(l)));
  assert.equal(JSON.parse(discarded[0]).model, 'unexpected');
});

test('two schools with one "Class of" (the live TEST résumé B format) fill the current school, degree, major and minor', () => {
  const cc = 'Lakeside Community College | Associate of Arts | 2023 - 2025';
  const uni = 'Riverbend University | B.A. Economics, Minor in Mathematics | Class of 2027';
  const text = ['Jordan Rivera', 'Education', cc, uni].join('\n');
  const out = validateResumeDraft({ fields: [], entries: [
    { entry_type: 'education', fields: [f('title', 'Associate of Arts', cc), f('organization', 'Lakeside Community College', cc), f('start_year', '2023', cc), f('end_year', '2025', cc)] },
    { entry_type: 'education', fields: [f('title', 'B.A. Economics', uni), f('organization', 'Riverbend University', uni), f('end_year', '2027', uni), f('description', 'Minor in Mathematics', uni)] },
  ] }, text);
  assert.deepEqual(profile(out), { school: 'Riverbend University', degree_level: 'bachelors', major: 'Economics', minor: 'Mathematics', graduation_year: '2027' });
  assert.equal(out.entries.length, 2, 'both schools stay as education entries');
});

test('an OpenAI hard spend limit is reported as unavailable (not "busy, retry"), logged without content, and never retried', async () => {
  const errors = []; const original = console.error; console.error = l => errors.push(String(l));
  let calls = 0;
  try {
    const limited = async () => { calls++; return new Response(JSON.stringify({ error: { code: 'project_spend_limit_exceeded', message: 'You exceeded your project budget' } }), { status: 429 }); };
    await assert.rejects(parseWithModel(TEXT, 'k', limited), e => e.code === 'provider_unavailable');
    assert.equal(calls, 1, 'one request, no retry');
    assert.ok(errors.some(l => JSON.parse(l).event === 'openai_spend_limit_reached'));
    assert.ok(!errors.join('').includes('Jordan') && !errors.join('').includes('budget'), 'no content or provider message logged');
    const busy = async () => { calls++; return new Response(JSON.stringify({ error: { code: 'rate_limit_exceeded' } }), { status: 429 }); };
    await assert.rejects(parseWithModel(TEXT, 'k', busy), e => e.code === 'provider_busy');
  } finally { console.error = original; }
});
