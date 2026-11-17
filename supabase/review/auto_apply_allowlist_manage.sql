-- OWNER ONLY. Templates for approving and removing private-beta testers.
-- Run ONE statement at a time in the SQL editor of the intended project (TEST first).
-- The backend cannot change this table; only you can, here.
-- Replace the e-mail address in each statement. Nothing below runs automatically.

-- A. Approve one tester for 30 days. The account must already exist AND have a verified e-mail;
--    otherwise this inserts nothing (check the returned row count).
insert into public.auto_apply_beta_allowlist (user_id, approved_by, note, expires_at)
select id, 'owner', 'private beta tester', now() + interval '30 days'
from auth.users
where email = 'REPLACE_WITH_TESTER_EMAIL' and email_confirmed_at is not null
on conflict (user_id) do update
  set approved_by = excluded.approved_by, note = excluded.note, approved_at = now(),
      expires_at = excluded.expires_at, revoked_at = null
returning user_id, expires_at;

-- B. Revoke a tester immediately (takes effect on their very next request).
update public.auto_apply_beta_allowlist set revoked_at = now()
where user_id = (select id from auth.users where email = 'REPLACE_WITH_TESTER_EMAIL')
returning user_id, revoked_at;

-- C. See who is approved (no personal data beyond the e-mail you approved).
select u.email, a.approved_at, a.expires_at, a.revoked_at,
  case when a.revoked_at is not null then 'revoked' when a.expires_at <= now() then 'expired' else 'active' end as status
from public.auto_apply_beta_allowlist a join auth.users u on u.id = a.user_id
order by a.approved_at desc;
