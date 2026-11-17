// Migration 0010 in isolated PostgreSQL (PGlite) with the real migrations 0001, 0002, 0007, 0008, 0009:
// allowlist + verified e-mail decision, append-only consent records, all-or-nothing quotas, safer lease
// takeover, privileges, re-runnable, and nothing existing changed. No network or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createLocalApplyraDb } from '../../e2e/local-db.mjs';
import { A, B, C, D } from './support.mjs';

const sql = name => readFile(new URL(`../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const denied = /permission denied/;

test('0010: allowlist, consent records, atomic quotas and lease takeover; private, additive and re-runnable', async () => {
  const L = await createLocalApplyraDb(); const q = (text, params) => L.db.query(text, params);
  try {
    for (const [id, email] of [[A, 'a'], [B, 'b'], [C, 'c'], [D, 'd']]) await L.createUser(id, `${email}@applyra-test.invalid`);
    await q('update auth.users set email_confirmed_at = now() where id <> $1', [C]);   // C never verified their e-mail
    await q("insert into public.profiles(user_id, full_name) values ($1, 'Fictional student')", [A]);
    await L.db.exec(await sql('0009_private_auto_apply_beta'));
    const snapshot = async () => ({
      policies: (await q("select schemaname, tablename, policyname, roles, cmd, qual, with_check from pg_policies where tablename not in ('auto_apply_consent_records') order by 1, 2, 3")).rows,
      tables: (await q("select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' and table_name not in ('auto_apply_beta_allowlist', 'auto_apply_consent_records') order by 1, 2")).rows,
      profiles: (await q('select * from public.profiles')).rows,
      grants09: (await q("select grantee, privilege_type, table_name from information_schema.role_table_grants where table_name like 'auto_apply_beta_%' and table_name <> 'auto_apply_beta_allowlist' order by 1, 2, 3")).rows,
    });
    const before = await snapshot();
    await L.db.exec(await sql('0010_auto_apply_access_and_consent'));
    await L.db.exec(await sql('0010_auto_apply_access_and_consent'));   // safe to run twice
    assert.deepEqual(await snapshot(), before, 'existing tables, columns, policies, data and 0009 privileges are unchanged');

    // ---- Allowlist: nobody is approved by installation; only the owner (SQL editor) can change it.
    assert.equal((await q('select count(*)::int n from public.auto_apply_beta_allowlist')).rows[0].n, 0);
    const access = async user => (await L.asService(() => q('select public.auto_apply_beta_access($1) r', [user]))).rows[0].r;
    assert.equal(await access(A), 'not_approved'); assert.equal(await access(randomUUID()), 'not_approved');
    await q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'owner', now() + interval '30 days'), ($2, 'owner', now() + interval '30 days'), ($3, 'owner', now() + interval '30 days')", [A, B, C]);
    assert.equal(await access(A), 'allowed');
    assert.equal(await access(C), 'email_unverified', 'approval never bypasses e-mail verification');
    assert.equal(await access(D), 'not_approved');
    await q('update public.auto_apply_beta_allowlist set revoked_at = now() where user_id = $1', [B]);
    assert.equal(await access(B), 'not_approved', 'revoked');
    await q("update public.auto_apply_beta_allowlist set approved_at = now() - interval '40 days', expires_at = now() - interval '1 day' where user_id = $1", [A]);
    assert.equal(await access(A), 'expired');
    await q("update public.auto_apply_beta_allowlist set expires_at = now() + interval '30 days' where user_id = $1", [A]);
    await assert.rejects(q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'owner', now() - interval '1 day')", [D]), /check/i);
    // Students and visitors cannot read or change the allowlist, nor ask the decision function.
    for (const user of [A, D]) {
      await assert.rejects(L.asStudent(user, () => q('select * from public.auto_apply_beta_allowlist')), denied);
      await assert.rejects(L.asStudent(user, () => q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'me', now() + interval '1 day')", [user])), denied);
      await assert.rejects(L.asStudent(user, () => q('select public.auto_apply_beta_access($1)', [user])), denied);
    }
    // The backend can read it but can never approve anyone.
    assert.equal((await L.asService(() => q('select count(*)::int n from public.auto_apply_beta_allowlist'))).rows[0].n, 3);
    await assert.rejects(L.asService(() => q("insert into public.auto_apply_beta_allowlist(user_id, approved_by, expires_at) values ($1, 'backend', now() + interval '1 day')", [D])), denied);
    await assert.rejects(L.asService(() => q('update public.auto_apply_beta_allowlist set revoked_at = null')), denied);
    await assert.rejects(L.asService(() => q('delete from public.auto_apply_beta_allowlist')), denied);

    // ---- Consent records: backend appends; students read only their own; nobody edits.
    const attempt = randomUUID();
    const insert = (user, event = 'sharing_authorization', extra = '') => L.asService(() => q(`insert into public.auto_apply_consent_records
      (user_id, attempt_id, event, consent_version, employer_name, application_url, authorized_origin, scope${extra ? ', retain_until' : ''})
      values ($1, $2, $3, 'autofill-transmit-v1', 'Fictional Company', 'https://jobs.lever.co/fictional/id', 'https://jobs.lever.co', '{"shareSavedInformation":true}'${extra})`, [user, attempt, event]));
    await insert(A); await insert(A, 'ai_processing'); await insert(B, 'browser_control');
    assert.equal((await L.asStudent(A, () => q('select count(*)::int n from public.auto_apply_consent_records'))).rows[0].n, 2, 'own records only');
    assert.equal((await L.asStudent(D, () => q('select count(*)::int n from public.auto_apply_consent_records'))).rows[0].n, 0);
    await assert.rejects(L.asStudent(A, () => q("update public.auto_apply_consent_records set scope = '{}'")), denied);
    await assert.rejects(L.asStudent(A, () => q('delete from public.auto_apply_consent_records')), denied);
    await assert.rejects(L.asStudent(A, () => q("insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version) values ($1, $2, 'sharing_authorization', 'forged')", [A, attempt])), denied);
    await assert.rejects(L.db.exec("set role anon; select * from public.auto_apply_consent_records"), denied); await L.db.exec('reset role');
    await assert.rejects(L.asService(() => q("update public.auto_apply_consent_records set scope = '{}'")), denied, 'append-only, even for the backend');
    await assert.rejects(insert(A, 'something_else'), /check/i);
    await assert.rejects(L.asService(() => q(`insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version, application_url)
      values ($1, $2, 'ai_processing', 'v', 'http://insecure.example/x')`, [A, attempt])), /check/i);
    await assert.rejects(L.asService(() => q(`insert into public.auto_apply_consent_records(user_id, attempt_id, event, consent_version, scope)
      values ($1, $2, 'ai_processing', 'v', $3::jsonb)`, [A, attempt, JSON.stringify({ pad: 'x'.repeat(20000) })])), /check/i);
    // Retention: 24 months by default; expired records can be purged by the backend; account deletion removes them.
    const months = (await q("select round(extract(epoch from (retain_until - created_at)) / 86400)::int days from public.auto_apply_consent_records limit 1")).rows[0].days;
    assert.ok(months >= 729 && months <= 732, `default retention ≈ 24 months (${months} days)`);
    await insert(A, 'ai_processing', ", now() - interval '1 day'");
    assert.equal((await L.asService(() => q('delete from public.auto_apply_consent_records where retain_until < now() returning id'))).rows.length, 1);
    await q('delete from auth.users where id = $1', [B]);
    assert.equal((await q('select count(*)::int n from public.auto_apply_consent_records where user_id = $1', [B])).rows[0].n, 0, 'deleted with the account');
    assert.equal((await q('select count(*)::int n from public.auto_apply_beta_allowlist where user_id = $1', [B])).rows[0].n, 0);

    // ---- Quotas: all-or-nothing.
    const reserve = (keys, limits) => L.asService(async () => (await q('select public.reserve_auto_apply_limits($1, $2, $3) ok', [keys, limits, keys.map(() => 3600)])).rows[0].ok);
    const hits = async key => (await q('select hits from public.auto_apply_beta_limits where bucket_key = $1', [key])).rows[0]?.hits ?? 0;
    assert.equal(await reserve(['q:app', 'q:user', 'q:global'], [1, 5, 5]), true);
    assert.equal(await reserve(['q:app', 'q:user', 'q:global'], [1, 5, 5]), false, 'application limit reached');
    assert.deepEqual([await hits('q:app'), await hits('q:user'), await hits('q:global')], [1, 1, 1], 'the refused attempt moved no counter');
    assert.equal(await reserve(['q:app2', 'q:user', 'q:global'], [1, 5, 5]), true);
    assert.deepEqual([await hits('q:user'), await hits('q:global')], [2, 2]);
    await assert.rejects(L.asService(() => q("select public.reserve_auto_apply_limits(array['a'], array[1, 2], array[60])")), /invalid limits/);
    await assert.rejects(L.asStudent(A, () => q("select public.reserve_auto_apply_limits(array['bypass'], array[999], array[60])")), denied);

    // ---- Lease takeover: an expired lease that still records a cloud browser is never taken over.
    const session = async user => (await q("insert into public.auto_apply_beta_sessions(user_id, state) values ($1, '{}') returning id", [user])).rows[0].id;
    const claim = (user, id) => L.asService(async () => (await q('select public.claim_auto_apply_browser($1, $2, $3, 60) ok', [user, id, randomUUID()])).rows[0].ok);
    const s1 = await session(A), s2 = await session(A), s3 = await session(D);
    assert.equal(await claim(A, s1), true); assert.equal(await claim(A, s2), false, 'one browser per student');
    await q("update public.auto_apply_beta_leases set expires_at = now() - interval '1 minute', cloud_id = $2 where user_id = $1", [A, randomUUID()]);
    assert.equal(await claim(A, s2), false, 'expired, but its cloud browser is not confirmed stopped');
    assert.equal((await q('select cloud_id is not null as kept from public.auto_apply_beta_leases where user_id = $1', [A])).rows[0].kept, true, 'the browser id is not forgotten');
    assert.equal(await claim(D, s3), true, 'another student is still served');
    await q('update public.auto_apply_beta_leases set cloud_id = null where user_id = $1', [A]);   // maintenance confirmed the stop
    assert.equal(await claim(A, s2), true, 'taken over only after cleanup');
    await assert.rejects(L.asStudent(A, () => q('select public.claim_auto_apply_browser($1, $2, $3, 60)', [A, s1, randomUUID()])), denied);
  } finally { await L.db.close(); }
});

test('owner allowlist templates: approve only verified accounts, revoke immediately, list status', async () => {
  const L = await createLocalApplyraDb(); const q = (text, params) => L.db.query(text, params);
  try {
    await L.createUser(A, 'verified@applyra-test.invalid'); await L.createUser(C, 'unverified@applyra-test.invalid');
    await q('update auth.users set email_confirmed_at = now() where id = $1', [A]);
    await L.db.exec(await sql('0009_private_auto_apply_beta')); await L.db.exec(await sql('0010_auto_apply_access_and_consent'));
    const file = await readFile(new URL('../../../supabase/review/auto_apply_allowlist_manage.sql', import.meta.url), 'utf8');
    const part = (from, to) => file.slice(file.indexOf(from), to ? file.indexOf(to) : undefined).replace(/^--.*$/gm, '');
    const approve = email => q(part('-- A.', '-- B.').replace('REPLACE_WITH_TESTER_EMAIL', email));
    const access = async user => (await L.asService(() => q('select public.auto_apply_beta_access($1) r', [user]))).rows[0].r;
    assert.equal((await approve('unverified@applyra-test.invalid')).rows.length, 0, 'an unverified account is not approved');
    assert.equal((await approve('nobody@applyra-test.invalid')).rows.length, 0);
    assert.equal((await approve('verified@applyra-test.invalid')).rows.length, 1); assert.equal(await access(A), 'allowed');
    assert.equal((await q(part('-- B.', '-- C.').replace('REPLACE_WITH_TESTER_EMAIL', 'verified@applyra-test.invalid'))).rows.length, 1);
    assert.equal(await access(A), 'not_approved', 'revoked at once');
    assert.equal((await q(part('-- C.'))).rows[0].status, 'revoked');
    assert.equal((await approve('verified@applyra-test.invalid')).rows.length, 1); assert.equal(await access(A), 'allowed', 're-approval clears the revocation');
  } finally { await L.db.close(); }
});
