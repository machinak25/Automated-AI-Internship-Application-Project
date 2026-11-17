-- Private Auto-Apply: per-user allowlist, durable consent records, atomic quotas.
-- Additive. Run in TEST first, after 0001–0009. Safe to run more than once.
-- Does not modify any existing table, policy, account, listing, bookmark or file.
-- It replaces one function body from 0009 (claim_auto_apply_browser) with a safer
-- version; 0009's tables and privileges are unchanged.
-- Installing this approves nobody and starts nothing.
begin;

-- ----------------------------------------------------------------------------
-- 1. Beta allowlist: only students the owner adds here can use Auto-Apply.
--    Managed by the owner in the SQL editor (see supabase/review/
--    auto_apply_allowlist_manage.sql). The backend can only READ it.
-- ----------------------------------------------------------------------------
create table if not exists public.auto_apply_beta_allowlist (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  approved_by  text not null check (length(approved_by) between 1 and 200),
  note         text check (note is null or length(note) <= 500),
  approved_at  timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  check (expires_at > approved_at)
);
alter table public.auto_apply_beta_allowlist enable row level security;
revoke all on public.auto_apply_beta_allowlist from public, anon, authenticated, service_role;
grant select on public.auto_apply_beta_allowlist to service_role;

-- One server-side decision: approved, unexpired, not revoked AND a verified email.
create or replace function public.auto_apply_beta_access(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when u.id is null then 'not_approved'
    when u.email_confirmed_at is null then 'email_unverified'
    when a.user_id is null or a.revoked_at is not null then 'not_approved'
    when a.expires_at <= now() then 'expired'
    else 'allowed' end
  from (select p_user as id) x
  left join auth.users u on u.id = x.id
  left join public.auto_apply_beta_allowlist a on a.user_id = x.id
$$;
revoke all on function public.auto_apply_beta_access(uuid) from public, anon, authenticated;
grant execute on function public.auto_apply_beta_access(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 2. Durable consent records (append-only). One row per explicit student
--    decision: AI processing, sharing authorization, taking browser control.
--    Holds identifiers, hashes and counts only: no answers, résumé contents,
--    tokens, browser links or credentials.
--    Retention: deleted with the account, or after retain_until (24 months).
-- ----------------------------------------------------------------------------
create table if not exists public.auto_apply_consent_records (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  -- auto_apply_beta_sessions.id. No foreign key: attempts are purged after 24 hours.
  attempt_id        uuid not null,
  event             text not null check (event in ('ai_processing', 'sharing_authorization', 'browser_control')),
  consent_version   text not null check (length(consent_version) between 1 and 80),
  employer_name     text check (employer_name is null or length(employer_name) <= 200),
  application_url   text check (application_url is null or (application_url ~ '^https://' and length(application_url) <= 2000)),
  authorized_origin text check (authorized_origin is null or authorized_origin ~ '^https://[^/]+$'),
  internship_id     uuid,
  scope             jsonb not null default '{}'::jsonb
                      check (jsonb_typeof(scope) = 'object' and octet_length(scope::text) <= 16384),
  created_at        timestamptz not null default now(),
  retain_until      timestamptz not null default now() + interval '24 months'
);
create index if not exists auto_apply_consent_records_owner on public.auto_apply_consent_records (user_id, created_at desc);
create index if not exists auto_apply_consent_records_retention on public.auto_apply_consent_records (retain_until);
alter table public.auto_apply_consent_records enable row level security;
revoke all on public.auto_apply_consent_records from public, anon, authenticated, service_role;
-- Backend: add, read and (for retention only) delete. Nobody can edit a record.
grant select, insert, delete on public.auto_apply_consent_records to service_role;
-- Students may read their own records. They cannot add, change or remove them.
grant select on public.auto_apply_consent_records to authenticated;
drop policy if exists "Students read own consent records" on public.auto_apply_consent_records;
create policy "Students read own consent records" on public.auto_apply_consent_records
  for select to authenticated using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 3. All-or-nothing quota reservation. If any counter would exceed its limit,
--    none is incremented, so a refused attempt consumes no quota.
-- ----------------------------------------------------------------------------
create or replace function public.reserve_auto_apply_limits(p_keys text[], p_limits integer[], p_seconds integer[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare i integer; n integer;
begin
  if p_keys is null or cardinality(p_keys) not between 1 and 8
     or cardinality(p_limits) <> cardinality(p_keys) or cardinality(p_seconds) <> cardinality(p_keys) then
    raise exception 'invalid limits';
  end if;
  for i in 1..cardinality(p_keys) loop
    if p_keys[i] is null or length(p_keys[i]) not between 1 and 200 or p_limits[i] is null or p_limits[i] not between 1 and 1000
       or p_seconds[i] is null or p_seconds[i] not between 1 and 86400 then
      raise exception 'invalid limits';
    end if;
  end loop;
  begin
    for i in 1..cardinality(p_keys) loop
      insert into public.auto_apply_beta_limits(bucket_key, hits, resets_at)
      values (p_keys[i], 1, now() + make_interval(secs => p_seconds[i]))
      on conflict (bucket_key) do update
      set hits = case when auto_apply_beta_limits.resets_at <= now() then 1 else auto_apply_beta_limits.hits + 1 end,
          resets_at = case when auto_apply_beta_limits.resets_at <= now() then now() + make_interval(secs => p_seconds[i])
                           else auto_apply_beta_limits.resets_at end
      returning hits into n;
      if n > p_limits[i] then raise exception using errcode = 'AAL01', message = 'auto apply limit reached'; end if;
    end loop;
  exception when sqlstate 'AAL01' then
    return false; -- every increment in this block is rolled back
  end;
  return true;
end $$;
revoke all on function public.reserve_auto_apply_limits(text[], integer[], integer[]) from public, anon, authenticated;
grant execute on function public.reserve_auto_apply_limits(text[], integer[], integer[]) to service_role;

-- ----------------------------------------------------------------------------
-- 4. Safer lease takeover (replaces the 0009 function body; same signature and
--    privileges). An expired lease that still records a cloud browser is NOT
--    taken over: maintenance must stop that browser and release the lease first,
--    so a running browser is never forgotten.
-- ----------------------------------------------------------------------------
create or replace function public.claim_auto_apply_browser(p_user uuid, p_session uuid, p_worker uuid, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_seconds not between 30 and 900 then raise exception 'invalid lease'; end if;
  if not exists(select 1 from public.auto_apply_beta_sessions where id = p_session and user_id = p_user and expires_at > now()) then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(903609);
  -- Capacity counts live leases and expired ones whose browser is not yet confirmed stopped.
  if (select count(*) from public.auto_apply_beta_leases where expires_at > now() or cloud_id is not null) >= 2 then return false; end if;
  insert into public.auto_apply_beta_leases(user_id, session_id, worker_id, expires_at)
  values (p_user, p_session, p_worker, now() + make_interval(secs => p_seconds))
  on conflict (user_id) do update set session_id = excluded.session_id, worker_id = excluded.worker_id,
      cloud_id = null, expires_at = excluded.expires_at
  where auto_apply_beta_leases.expires_at <= now() and auto_apply_beta_leases.cloud_id is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.claim_auto_apply_browser(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_auto_apply_browser(uuid, uuid, uuid, integer) to service_role;

commit;
