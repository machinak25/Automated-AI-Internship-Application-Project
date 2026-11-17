// Migration 0011 (review saved résumé suggestions again) for the Aplyvio TEST project ONLY, plus a live,
// server-side replacement-approval test using the SYNTHETIC student. No OpenAI call is ever made.
//
//   node scripts/supabase-test/activate-resume-review-again.mjs              preflight only (read-only)
//   node scripts/supabase-test/activate-resume-review-again.mjs --apply      preflight, apply 0011, verify, live checks
//   node scripts/supabase-test/activate-resume-review-again.mjs --verify     live checks on an already-migrated TEST
//
// Safety: connects only through connectTest() (TEST host/user, never the MAIN ref, private applyra_test marker
// required). Prints no connection string, keys or personal data. Every behaviour check runs as the synthetic
// student inside ONE transaction that is always ROLLED BACK, so no answer, entry or job changes persist.
import { readFile } from 'node:fs/promises';
import { connectTest } from './test-db.mjs';

const SYNTHETIC = 'd0000000-0000-4000-8000-00000000000d';
const MODE = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--verify') ? 'verify' : 'preflight';
const results = [];
const check = (ok, label, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
const finish = code => { console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed (${MODE}).`); process.exit(code); };

const db = await connectTest().catch(e => { console.error(`STOPPED: ${e.message}. Nothing was changed.`); process.exit(1); });
const def = async () => (await db.one(`select pg_get_functiondef('public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure) d`)).d;
const state = d => d.includes('previouslyApplied') ? '0011' : d.includes(`'alreadyApplied',true`) ? '0007' : 'unknown';
let ok = true;
try {
  // ---------- Preflight (read-only) ----------
  check(true, 'connected to the Aplyvio TEST database (marker present, MAIN refused)');
  const before = state(await def());
  check(before !== 'unknown', 'apply_resume_prefill is a known version', before);
  const job = await db.one(`select id, status, expires_at > now() as live, draft->'fields' @> '[{"key":"questionnaire.software_tools"}]'::jsonb as has_field
    from public.resume_parse_jobs where user_id=$1 and status='applied' and expires_at > now() order by created_at desc limit 1`, [SYNTHETIC]);
  ok &&= check(job?.status === 'applied' && job.live, 'synthetic student has an unexpired, already-saved extraction to review again', job ? `status ${job.status}` : 'none');
  ok &&= check(job?.has_field, 'that extraction suggests "Software and tools" (an existing answer)');
  const q = await db.one('select software_tools, declined_questions from public.questionnaire_responses where user_id=$1', [SYNTHETIC]);
  ok &&= check(q?.software_tools && !(q.declined_questions ?? []).includes('software_tools'), 'synthetic student has an existing, not-declined "Software and tools" answer');
  if (!ok) finish(1);
  if (MODE === 'preflight') { console.log('\nPreflight only. Re-run with --apply (after approval) to install 0011 and run the live checks.'); finish(0); }

  // ---------- Apply ----------
  if (MODE === 'apply') {
    if (before === '0011') check(true, '0011 is already installed; not applying again');
    else {
      const sql = await readFile(new URL('../../supabase/migrations/0011_resume_prefill_review_again.sql', import.meta.url), 'utf8');
      await db.client.query(sql);
      check(state(await def()) === '0011', 'migration 0011 applied');
    }
  }
  ok &&= check(state(await def()) === '0011', 'TEST runs the 0011 version of apply_resume_prefill');
  const grants = await db.one(`select has_function_privilege('anon','public.apply_resume_prefill(uuid,jsonb,jsonb)','execute') anon,
    has_function_privilege('authenticated','public.apply_resume_prefill(uuid,jsonb,jsonb)','execute') auth`);
  ok &&= check(!grants.anon && grants.auth, 'only signed-in students may call it (anon: no)');
  if (!ok) finish(1);

  // ---------- Live server-side checks as the synthetic student, always rolled back ----------
  const draft = (await db.one('select draft from public.resume_parse_jobs where id=$1', [job.id])).draft;
  const suggested = draft.fields.find(f => f.key === 'questionnaire.software_tools').value;
  const current = q.software_tools;
  const field = (expected, replace) => JSON.stringify([{ key: 'questionnaire.software_tools', value: suggested, expected, replace }]);
  await db.client.query('begin');
  try {
    await db.client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: SYNTHETIC, role: 'authenticated' })]);
    await db.client.query('set local role authenticated');
    const call = async (fields, entries = '[]') => {
      await db.client.query('savepoint s');
      try { const r = (await db.client.query(`select public.apply_resume_prefill($1, $2::jsonb, $3::jsonb) r`, [job.id, fields, entries])).rows[0].r; await db.client.query('release savepoint s'); return { r }; }
      catch (e) { await db.client.query('rollback to savepoint s'); return { error: e.message }; }
    };
    const value = async () => (await db.client.query('select software_tools from public.questionnaire_responses where user_id=$1', [SYNTHETIC])).rows[0].software_tools;
    const refused = await call(field(current, false));
    check(refused.error === 'replacement_not_approved' && await value() === current, 'server refuses replacing an existing answer without explicit approval', refused.error ?? 'no error');
    const stale = await call(field('a value from another tab', true));
    check(stale.error === 'answer_changed' && await value() === current, 'server refuses a stale review', stale.error ?? 'no error');
    const approved = await call(field(current, true));
    check(approved.r?.fields === 1 && approved.r.previouslyApplied === true && await value() === suggested, 'approved replacement is saved on a second review (not silently discarded)', approved.error ?? JSON.stringify({ fields: approved.r?.fields }));
    const repeat = await call(field(current, true));
    check(repeat.r?.fields === 0 && repeat.r.unchanged === 1, 'repeating the same save is a harmless no-op', repeat.error ?? JSON.stringify({ fields: repeat.r?.fields, unchanged: repeat.r?.unchanged }));
    const entries = JSON.stringify(draft.entries.map((e, source_index) => ({ source_index, entry_type: e.entry_type, fields: Object.fromEntries(e.fields.map(f => [f.key, f.value])) })));
    const count = async () => (await db.client.query('select count(*)::int n from public.profile_entries where user_id=$1', [SYNTHETIC])).rows[0].n;
    const entriesBefore = await count();
    const dup = await call('[]', entries);
    check(dup.r?.added === 0 && await count() === entriesBefore, 'saving the same résumé entries again creates no duplicates', dup.error ?? JSON.stringify({ added: dup.r?.added, skipped: dup.r?.skipped, entries: entriesBefore }));
    await db.client.query("update public.questionnaire_responses set declined_questions = array_append(coalesce(declined_questions,'{}'), 'software_tools') where user_id=$1", [SYNTHETIC]);
    const declined = await call(field(suggested, true));
    check(declined.error === 'declined_answer', 'a declined question stays protected on a second review', declined.error ?? 'no error');
    const other = await db.client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: '00000000-0000-4000-8000-000000000000', role: 'authenticated' })]).then(() => call(field(current, true)));
    check(other.error === 'suggestions_unavailable', "another account cannot use the synthetic student's suggestions", other.error ?? 'no error');
  } finally {
    await db.client.query('rollback');
  }
  check(await (async () => (await db.one('select software_tools from public.questionnaire_responses where user_id=$1', [SYNTHETIC])).software_tools === current)(),
    'rolled back: the synthetic answer is unchanged afterwards');
} catch (e) {
  check(false, 'unexpected error', String(e?.message ?? e).slice(0, 200));
} finally {
  await db.end();
}
finish(results.every(Boolean) ? 0 : 1);
