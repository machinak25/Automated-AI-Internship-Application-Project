-- Private Auto-Apply control plane only. Run in TEST first, after 0001–0008.
-- Does not modify any existing table, policy, account, listing, bookmark or file.
-- Installing this does not start a worker, enable the beta, or spend API credits.
begin;

create table public.auto_apply_beta_grants (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index auto_apply_beta_grants_expiry on public.auto_apply_beta_grants(expires_at);

create table public.auto_apply_beta_limits (
  bucket_key text primary key check (length(bucket_key) <= 200),
  hits integer not null check (hits > 0),
  resets_at timestamptz not null
);

create table public.auto_apply_beta_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  state jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 262144),
  expires_at timestamptz not null default now() + interval '24 hours',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index auto_apply_beta_sessions_owner on public.auto_apply_beta_sessions(user_id, created_at desc);

-- Database-backed lease: one browser per student, including across worker processes.
create table public.auto_apply_beta_leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null unique references public.auto_apply_beta_sessions(id) on delete cascade,
  worker_id uuid not null,
  cloud_id uuid,
  expires_at timestamptz not null
);

do $$ declare t text; begin
  foreach t in array array['auto_apply_beta_grants','auto_apply_beta_limits','auto_apply_beta_sessions','auto_apply_beta_leases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Atomic fixed-window counter. A denied attempt does not roll back the counter.
create function public.reserve_auto_apply_limit(p_key text, p_limit integer, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if length(p_key) not between 1 and 200 or p_limit not between 1 and 1000 or p_seconds not between 1 and 86400 then
    raise exception 'invalid limit';
  end if;
  insert into public.auto_apply_beta_limits(bucket_key,hits,resets_at)
  values (p_key,1,now()+make_interval(secs=>p_seconds))
  on conflict (bucket_key) do update
  set hits = case when auto_apply_beta_limits.resets_at <= now() then 1 else auto_apply_beta_limits.hits+1 end,
      resets_at = case when auto_apply_beta_limits.resets_at <= now() then now()+make_interval(secs=>p_seconds) else auto_apply_beta_limits.resets_at end
  returning hits into n;
  return n <= p_limit;
end $$;

create function public.claim_auto_apply_browser(p_user uuid, p_session uuid, p_worker uuid, p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_seconds not between 30 and 900 then raise exception 'invalid lease'; end if;
  if not exists(select 1 from public.auto_apply_beta_sessions where id=p_session and user_id=p_user and expires_at>now()) then
    return false;
  end if;
  -- Serialize global capacity checks as well as per-user conflicts.
  perform pg_catalog.pg_advisory_xact_lock(903609);
  if (select count(*) from public.auto_apply_beta_leases where expires_at>now()) >= 2 then return false; end if;
  insert into public.auto_apply_beta_leases(user_id,session_id,worker_id,expires_at)
  values(p_user,p_session,p_worker,now()+make_interval(secs=>p_seconds))
  on conflict(user_id) do update set session_id=excluded.session_id,worker_id=excluded.worker_id,
      cloud_id=null,expires_at=excluded.expires_at
  where auto_apply_beta_leases.expires_at <= now();
  get diagnostics n = row_count;
  return n=1;
end $$;

revoke all on function public.reserve_auto_apply_limit(text,integer,integer) from public,anon,authenticated;
revoke all on function public.claim_auto_apply_browser(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.reserve_auto_apply_limit(text,integer,integer) to service_role;
grant execute on function public.claim_auto_apply_browser(uuid,uuid,uuid,integer) to service_role;
commit;
