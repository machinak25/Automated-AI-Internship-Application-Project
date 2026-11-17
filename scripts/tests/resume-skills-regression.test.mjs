// Regression: résumé skills were lost when Luna re-grouped a skills line ("React, Git, Tableau" from
// "Python, SQL, JavaScript, React, Git, Data analysis, Tableau") or joined items with newlines.
// Covers validator -> review -> apply_resume_prefill (local PGlite) -> profile loader -> matcher -> checkboxes.
// No network, no credentials.   npm run resumes:test
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { validateResumeDraft } from '../../supabase/functions/_shared/resume-contract.ts';
import { initialChoices, selectedReview } from '../../src/lib/resume-review.ts';
import { createLocalApplyraDb } from '../e2e/local-db.mjs';
import { loadApplicantData } from '../e2e/applicant-data.mjs';
import { matchQuestion } from '../browser-use-test/real-forms/question-matcher.mjs';
import { listOptionMatches } from '../browser-use-test/real-forms/engine.mjs';

const RESUME = 'Jordan Rivera\njordan.rivera@example.edu | (617) 555-0142\nSkills\nPython, SQL, JavaScript, React, Git, Data analysis, Tableau\n';
const SKILLS_LINE = 'Python, SQL, JavaScript, React, Git, Data analysis, Tableau';
const parse = fields => validateResumeDraft({ fields, entries: [] }, RESUME).fields;
const tools = (value, evidence = 'React, Git, Data analysis, Tableau') => parse([{ key: 'questionnaire.software_tools', value, evidence }])[0]?.value ?? null;

test('validator keeps every quoted skill however Luna joins them (React, Git, Tableau)', () => {
  assert.equal(tools('React; Git; Tableau'), 'React; Git; Tableau');
  assert.equal(tools('React, Git, Tableau'), 'React, Git, Tableau', 'comma-joined, non-contiguous items (the bug): kept as written');
  assert.equal(tools('React\nGit\nTableau'), 'React\nGit\nTableau', 'newline-joined items (the second bug): kept as written');
  assert.equal(tools('React, Git, Kubernetes'), 'React; Git', 'unquoted items are dropped individually, never invented');
  assert.equal(tools('Kubernetes'), null);
});

test('stitched evidence (the cause in 2 of 3 live traces): items re-checked against the résumé, evidence replaced', () => {
  const [fact] = parse([{ key: 'questionnaire.software_tools', value: 'React, Git, Tableau', evidence: 'React, Git, Tableau' }]);
  assert.equal(fact.value, 'React, Git, Tableau');
  assert.equal(fact.evidence, SKILLS_LINE, 'evidence is now the real résumé line');
  assert.equal(tools('React, Kubernetes', 'React, Kubernetes'), 'React', 'items not on the résumé are dropped');
  assert.equal(tools('Kubernetes', 'Kubernetes'), null);
  const prose = validateResumeDraft({ fields: [{ key: 'questionnaire.software_tools', value: 'React', evidence: 'React app' }], entries: [] },
    'Built a React app for campus events.\nUses GitHub daily.').fields;
  assert.deepEqual(prose, [], '"React" in a sentence is not a listed skill');
  assert.deepEqual(validateResumeDraft({ fields: [{ key: 'questionnaire.software_tools', value: 'Git', evidence: 'Git' }], entries: [] },
    'Uses GitHub daily.').fields, [], '"Git" is not taken from "GitHub"');
  assert.deepEqual(validateResumeDraft({ fields: [{ key: 'questionnaire.programming_languages', value: 'Java', evidence: 'Java' }], entries: [] },
    'Skills: JavaScript, C++').fields, [], 'stitched evidence still never turns JavaScript into Java');
});

test('Java is never taken from JavaScript; C from C++; React from React Native', () => {
  const resume = 'Skills: JavaScript, C++, React Native, Tableau';
  const one = (key, value, evidence) => validateResumeDraft({ fields: [{ key, value, evidence }], entries: [] }, resume).fields[0]?.value ?? null;
  assert.equal(one('questionnaire.programming_languages', 'Java', 'JavaScript, C++'), null);
  assert.equal(one('questionnaire.programming_languages', 'JavaScript', 'JavaScript, C++'), 'JavaScript');
  assert.equal(one('questionnaire.programming_languages', 'C', 'JavaScript, C++'), null);
  assert.equal(one('questionnaire.programming_languages', 'C++, JavaScript', 'JavaScript, C++'), 'C++, JavaScript');
  assert.equal(one('questionnaire.programming_languages', 'Java, JavaScript', 'JavaScript, C++'), 'JavaScript', 'Java dropped, JavaScript kept');
  assert.equal(one('questionnaire.software_tools', 'React', 'React Native, Tableau'), null);
  assert.equal(one('questionnaire.software_tools', 'React Native; Tableau', 'Skills: JavaScript, C++, React Native, Tableau'), 'React Native; Tableau');
});

test('paragraph fields: newline-joined quoted lines are accepted, paraphrases are not', () => {
  const resume = 'Built a React app.\nUsed by 300 students.\n';
  const entry = description => validateResumeDraft({ fields: [], entries: [{ entry_type: 'project', fields: [
    { key: 'title', value: 'Campus Events Finder', evidence: 'Campus Events Finder' }, { key: 'description', value: description, evidence: 'Built a React app. Used by 300 students.' }] }] },
  'Campus Events Finder\n' + resume).entries[0]?.fields.find(f => f.key === 'description')?.value ?? null;
  assert.equal(entry('Built a React app.\nUsed by 300 students.'), 'Built a React app.\nUsed by 300 students.');
  assert.equal(entry('Built a popular React app used by 3,000 students.'), null);
});

test('review never overwrites skills the student already entered', () => {
  const fields = parse([{ key: 'questionnaire.software_tools', value: 'React, Git, Tableau', evidence: 'React, Git, Data analysis, Tableau' }]);
  const choices = initialChoices({ fields, entries: [] }, { profile: {}, questionnaire: { software_tools: 'Figma' } });
  assert.deepEqual([choices.fields[0].selected, choices.fields[0].existing], [false, true]);
  assert.deepEqual(selectedReview(choices.fields, choices.entries).fields, [], 'nothing replaces "Figma" unless the student approves it');
});

test('end to end offline: comma-joined Luna output -> database -> loaded profile -> checkboxes (React yes, Java no)', async () => {
  const L = await createLocalApplyraDb();
  try {
    const U = randomUUID(); const R = randomUUID(); const path = `${U}/resume.pdf`;
    await L.createUser(U, 'regression@applyra-test.invalid');
    await L.asStudent(U, async () => {
      await L.db.query('insert into public.profiles (user_id, full_name, contact_email) values ($1, $2, $3)', [U, 'Jordan Rivera', 'jordan.rivera@example.edu']);
      await L.db.query("insert into public.questionnaire_responses (user_id, declined_questions) values ($1, '{}')", [U]);
      await L.db.query("insert into public.resumes (id, user_id, storage_path, file_name, file_size, mime_type, is_default) values ($1,$2,$3,'r.pdf',1,'application/pdf',true)", [R, U, path]);
    });
    const claim = (await L.asService(() => L.db.query('select public.claim_resume_parse($1,$2,$3,$4,$5,$6) r',
      [randomUUID(), U, R, path, createHash('sha256').update('x').digest('hex'), 'gpt-6-luna']))).rows[0].r;
    // The exact shape Luna returned in the failing live traces: stitched evidence "React, Git, Tableau".
    const draft = validateResumeDraft({ entries: [], fields: [
      { key: 'questionnaire.programming_languages', value: 'Python, SQL, JavaScript', evidence: 'Python, SQL, JavaScript' },
      { key: 'questionnaire.software_tools', value: 'React, Git, Tableau', evidence: 'React, Git, Tableau' },
      { key: 'questionnaire.technical_skills', value: 'Data analysis', evidence: 'Data analysis' }] }, RESUME);
    await L.asService(() => L.db.query("update public.resume_parse_jobs set draft = $2::jsonb, status = 'ready' where id = $1", [claim.job.id, JSON.stringify(draft)]));
    const ctx = await L.asStudent(U, async () => ({ profile: (await L.db.query('select * from public.profiles where user_id=$1', [U])).rows[0],
      questionnaire: (await L.db.query('select * from public.questionnaire_responses where user_id=$1', [U])).rows[0] }));
    const review = selectedReview(...Object.values(initialChoices(draft, ctx)));
    const applied = (await L.asStudent(U, () => L.db.query('select public.apply_resume_prefill($1,$2::jsonb,$3::jsonb) r', [claim.job.id, JSON.stringify(review.fields), JSON.stringify(review.entries)]))).rows[0].r;
    assert.equal(applied.fields, 3);

    const student = await loadApplicantData(L, U);
    assert.equal(student.questionnaire.software_tools, 'React, Git, Tableau');
    const skills = matchQuestion({ kind: 'checkbox-group', label: 'Which of these technologies have you used?' }, student, {});
    for (const s of ['Python', 'SQL', 'JavaScript', 'React', 'Git', 'Tableau', 'Data analysis']) assert.ok(skills.value.includes(s), s);
    assert.ok(!skills.value.includes('Java'));
    const options = ['Python', 'SQL', 'JavaScript', 'React', 'Java', 'C++', 'Tableau'];
    const ticked = options.filter(o => skills.value.some(w => listOptionMatches(o, w)));
    assert.deepEqual(ticked, ['Python', 'SQL', 'JavaScript', 'React', 'Tableau'], 'Java and C++ never ticked');
    assert.equal(SKILLS_LINE.split(', ').every(s => skills.value.includes(s)), true, 'every skill on the résumé reached the profile');
  } finally { await L.db.close(); }
});
