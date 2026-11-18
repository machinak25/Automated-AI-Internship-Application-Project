// TEST only: synthetic student opts into AI answers; the controlled "question" form's essay should be written by AI
// (grounded), submitted once, with AI tokens and stage timings in the private telemetry.
process.chdir('/Users/karthikmachina/Desktop/applyra');
const { createClient } = await import('@supabase/supabase-js');
const { readEnvFile, connectTest, TEST_REF } = await import('/Users/karthikmachina/Desktop/applyra/scripts/supabase-test/test-db.mjs');
const pub = await readEnvFile('.env.frontend-test.local'), cred = await readEnvFile('.env.supabase-test-synthetic.local');
if (!pub.NEXT_PUBLIC_SUPABASE_URL.includes(TEST_REF)) throw new Error('not TEST');
const sb = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, pub.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const { data: a } = await sb.auth.signInWithPassword({ email: cred.TEST_SYNTHETIC_STUDENT_EMAIL, password: cred.TEST_SYNTHETIC_STUDENT_PASSWORD });
const up = await sb.from('apply_authorizations').update({ ai_written_answers: true, updated_at: new Date().toISOString() }).eq('user_id', a.user.id).select('ai_written_answers').single();
console.log('student opted into AI answers:', up.data?.ai_written_answers === true);
const call = async (path, body) => { const r = await fetch(`${pub.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/apply${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${a.session.access_token}`, 'content-type': 'application/json', Origin: 'http://localhost:3100' }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
console.log('server reports AI available:', (await call('/access')).aiAnswersAvailable);
const started = await call('/apply', { test: 'question' }); const id = started.run?.id; if (!id) { console.log('apply failed', JSON.stringify(started)); process.exit(1); }
const t0 = Date.now(); let r;
for (let i = 0; i < 80; i++) { r = (await sb.from('application_runs').select('status, stage, message, answers, submit_clicks, missing_questions').eq('id', id).single()).data; if (!['preparing', 'applying', 'ready_to_resume'].includes(r.status)) break; await new Promise(x => setTimeout(x, 3000)); }
const ai = Object.values(r.answers ?? {}).find(x => x.source === 'ai');
console.log('result:', r.status, r.stage, '| clicks', r.submit_clicks, '| wall', Math.round((Date.now() - t0) / 1000) + 's', '| asked', r.missing_questions?.length ?? 0);
console.log('AI-written answer present:', Boolean(ai), ai ? `(${String(ai.value).split(/\s+/).length} words)` : '', ai ? `"${String(ai.value).slice(0, 160)}…"` : '');
const db = await connectTest();
const [w] = await db.q('select telemetry from public.application_run_workers where run_id=$1', [id]); await db.end();
console.log('telemetry:', JSON.stringify(w.telemetry));
