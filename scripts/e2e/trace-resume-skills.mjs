// Diagnostic: trace résumé skills through every stage (ONE live Luna call, local database only).
//   PDF -> extracted text -> raw Luna output -> validated draft -> review choices -> database -> loaded profile
//   node scripts/e2e/trace-resume-skills.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createLocalApplyraDb } from './local-db.mjs';
import { loadApplicantData } from './applicant-data.mjs';
import { loadAiConfig } from '../ai/openai-client.mjs';
import { SYNTHETIC_APPLYRA_STUDENT as SEED, resumeStudentOf } from '../browser-use-test/autofill/synthetic-applyra-student.mjs';
import { syntheticResumePdf } from '../browser-use-test/autofill/synthetic-resume.mjs';
import { extractResume } from '../../supabase/functions/resume-prefill/extract.ts';
import { parseWithModel, MODEL } from '../../supabase/functions/resume-prefill/model.ts';
import { estimateLunaCostUsd } from '../../supabase/functions/_shared/openai-model.ts';
import { initialChoices, selectedReview } from '../../src/lib/resume-review.ts';

const SKILL_KEYS = ['questionnaire.programming_languages', 'questionnaire.software_tools', 'questionnaire.technical_skills'];
const pick = facts => facts.filter(f => SKILL_KEYS.includes(f.key)).map(f => ({ key: f.key, value: f.value, evidence: f.evidence }));
const { apiKey } = await loadAiConfig();
const L = await createLocalApplyraDb();
const U = randomUUID(); const R = randomUUID(); const path = `${U}/resume.pdf`;
await L.createUser(U, 'trace@applyra-test.invalid');
await L.asStudent(U, async () => {
  await L.db.query('insert into public.profiles (user_id, full_name, contact_email) values ($1, $2, $3)', [U, 'Jordan Rivera', SEED.profile.contact_email]);
  await L.db.query("insert into public.questionnaire_responses (user_id, declined_questions) values ($1, '{}')", [U]);
});
const pdf = syntheticResumePdf(resumeStudentOf(SEED));
await L.asStudent(U, () => L.db.query(`insert into public.resumes (id, user_id, storage_path, file_name, file_size, mime_type, is_default) values ($1,$2,$3,'r.pdf',$4,'application/pdf',true)`, [R, U, path, pdf.length]));

const text = await extractResume(new Uint8Array(pdf), 'application/pdf');
const skillsLine = text.split('\n').find(l => /python/i.test(l));
const claim = (await L.asService(() => L.db.query('select public.claim_resume_parse($1,$2,$3,$4,$5,$6) r',
  [randomUUID(), U, R, path, createHash('sha256').update(pdf).digest('hex'), MODEL]))).rows[0].r;
let raw = null; let usage = null;
const draft = await parseWithModel(text, apiKey, async (url, init) => {
  const res = await fetch(url, init);
  const body = await res.clone().json().catch(() => ({}));
  usage = body.usage;
  const out = (body.output ?? []).flatMap(i => (i.type === 'message' ? i.content ?? [] : [])).filter(c => c.type === 'output_text').map(c => c.text).join('');
  try { raw = JSON.parse(out); } catch { raw = out; }
  return res;
});
await L.asService(() => L.db.query("update public.resume_parse_jobs set draft = $2::jsonb, status = 'ready' where id = $1", [claim.job.id, JSON.stringify(draft)]));
const ctx = await L.asStudent(U, async () => ({ profile: (await L.db.query('select * from public.profiles where user_id=$1', [U])).rows[0],
  questionnaire: (await L.db.query('select * from public.questionnaire_responses where user_id=$1', [U])).rows[0] }));
const choices = initialChoices(draft, ctx);
const review = selectedReview(choices.fields, choices.entries);
const applied = (await L.asStudent(U, () => L.db.query('select public.apply_resume_prefill($1,$2::jsonb,$3::jsonb) r', [claim.job.id, JSON.stringify(review.fields), JSON.stringify(review.entries)]))).rows[0].r;
const stored = (await L.asStudent(U, () => L.db.query('select programming_languages, software_tools, technical_skills from public.questionnaire_responses where user_id=$1', [U]))).rows[0];
const loaded = (await loadApplicantData(L, U)).questionnaire;

const trace = {
  '1 résumé skills line (extracted text)': skillsLine,
  '2 raw Luna skill facts (before validation)': pick(raw?.fields ?? []),
  '3 validated draft skill facts (after validateResumeDraft)': pick(draft.fields),
  '4 review choices (selected?)': choices.fields.filter(c => SKILL_KEYS.includes(c.fact.key)).map(c => ({ key: c.fact.key, selected: c.selected, existing: c.existing })),
  '5 reviewed payload sent to apply_resume_prefill': review.fields.filter(f => SKILL_KEYS.includes(f.key)),
  '6 apply_resume_prefill result': applied,
  '7 stored in questionnaire_responses': stored,
  '8 loaded autofill profile': { programming_languages: loaded.programming_languages, software_tools: loaded.software_tools, technical_skills: loaded.technical_skills },
  luna: { model: raw ? 'see usage' : null, input: usage?.input_tokens, output: usage?.output_tokens, costUsd: estimateLunaCostUsd(usage ?? {}).totalUsd },
};
await mkdir(new URL('../../reports/e2e/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/e2e/resume-skills-trace.json', import.meta.url), JSON.stringify(trace, null, 2) + '\n', { mode: 0o600 });
for (const [stage, value] of Object.entries(trace)) console.log(`\n== ${stage}\n${JSON.stringify(value, null, 1)}`);
await L.db.close();
