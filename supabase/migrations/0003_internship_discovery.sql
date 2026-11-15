-- Applyra migration 0003: internship discovery and private bookmarks.
-- Run manually AFTER 0001 and 0002. No existing student tables are changed.
-- Apply 0004_importer_safety.sql immediately after this, BEFORE any importer write.
begin;

create table if not exists public.internships (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('greenhouse', 'lever', 'ashby')),
  board_id text not null,
  external_id text not null,
  company text not null check (length(btrim(company)) > 0),
  title text not null check (length(btrim(title)) > 0),
  location text,
  work_mode text check (work_mode in ('remote', 'hybrid', 'on-site')),
  category text not null default 'other' check (category in (
    'engineering', 'data', 'business', 'finance', 'marketing', 'design', 'research', 'other'
  )),
  opportunity_type text not null check (opportunity_type in ('internship', 'co-op', 'student')),
  description text not null default '',
  source_url text not null check (source_url ~ '^https://[^[:space:]]+$'),
  application_url text not null check (application_url ~ '^https://[^[:space:]]+$'),
  published_at timestamptz,
  application_deadline timestamptz,
  first_seen_at timestamptz not null default now(),
  last_verified_at timestamptz not null,
  sort_date timestamptz generated always as (coalesce(published_at, first_seen_at)) stored,
  is_active boolean not null default true,
  is_approved boolean not null default false,
  search_document tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(company, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored,
  unique (provider, external_id)
);

create index if not exists internships_search_idx on public.internships using gin (search_document);
create index if not exists internships_newest_idx on public.internships (sort_date desc, id)
  where is_active and is_approved;
create index if not exists internships_deadline_idx on public.internships (application_deadline, id)
  where is_active and is_approved;
create index if not exists internships_board_idx on public.internships (provider, board_id);

alter table public.internships enable row level security;
drop policy if exists "Public can read approved active internships" on public.internships;
create policy "Public can read approved active internships"
  on public.internships for select to anon, authenticated
  using (is_active and is_approved);
revoke all on public.internships from public, anon, authenticated;
grant select on public.internships to anon, authenticated;
grant all on public.internships to service_role;

create table if not exists public.saved_internships (
  user_id uuid not null references auth.users (id) on delete cascade,
  internship_id uuid not null references public.internships (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, internship_id)
);
create index if not exists saved_internships_listing_idx on public.saved_internships (internship_id);
alter table public.saved_internships enable row level security;
drop policy if exists "Students can read own saved internships" on public.saved_internships;
drop policy if exists "Students can save visible internships" on public.saved_internships;
drop policy if exists "Students can remove own saved internships" on public.saved_internships;
create policy "Students can read own saved internships"
  on public.saved_internships for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Students can save visible internships"
  on public.saved_internships for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.internships i
    where i.id = internship_id and i.is_active and i.is_approved
  ));
create policy "Students can remove own saved internships"
  on public.saved_internships for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.saved_internships from public, anon, authenticated;
grant select, insert, delete on public.saved_internships to authenticated;
grant all on public.saved_internships to service_role;

-- Backend-only refresh metadata prevents a slower, older run overwriting a newer one.
create table if not exists public.internship_import_boards (
  provider text not null,
  board_id text not null,
  last_started_at timestamptz not null,
  last_completed_at timestamptz not null default now(),
  listing_count integer not null,
  primary key (provider, board_id)
);
alter table public.internship_import_boards enable row level security;
revoke all on public.internship_import_boards from public, anon, authenticated;
grant all on public.internship_import_boards to service_role;

-- Called ONLY after the backend has fetched and validated the entire board.
-- The upsert and deactivation either both commit or both roll back.
create or replace function public.refresh_internship_board(
  p_provider text, p_board_id text, p_company text,
  p_started_at timestamptz, p_listings jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_verified_at timestamptz := clock_timestamp();
  v_count integer;
  v_inactive integer;
begin
  if p_provider not in ('greenhouse', 'lever', 'ashby') or
     p_board_id is null or p_board_id !~ '^[A-Za-z0-9_-]+$' or
     p_company is null or length(btrim(p_company)) = 0 or
     p_started_at is null or p_started_at > now() + interval '5 minutes' or
     jsonb_typeof(p_listings) is distinct from 'array' then
    raise exception 'Invalid board refresh';
  end if;
  if jsonb_array_length(p_listings) > 10000 then
    raise exception 'Board refresh exceeds safety limit';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_board_id, 0));
  if exists (select 1 from public.internship_import_boards
    where provider = p_provider and board_id = p_board_id and last_started_at >= p_started_at) then
    raise exception 'A newer or identical board refresh has already completed';
  end if;
  if exists (select 1 from jsonb_array_elements(p_listings) j
    where j->>'external_id' is null or length(btrim(j->>'external_id')) = 0) or
    (select count(*) from jsonb_array_elements(p_listings)) <>
    (select count(distinct j->>'external_id') from jsonb_array_elements(p_listings) j) then
    raise exception 'Missing or duplicate external posting ID';
  end if;
  if exists (select 1 from public.internships i
    join jsonb_array_elements(p_listings) j on i.external_id = j->>'external_id'
    where i.provider = p_provider and i.board_id <> p_board_id) then
    raise exception 'External posting ID belongs to a different board';
  end if;

  insert into public.internships as old (
    provider, board_id, external_id, company, title, location, work_mode, category,
    opportunity_type, description, source_url, application_url,
    published_at, application_deadline, last_verified_at, is_active
  ) select p_provider, p_board_id, j.external_id, p_company, j.title,
    j.location, j.work_mode, j.category, j.opportunity_type, j.description,
    j.source_url, j.application_url, j.published_at, j.application_deadline, v_verified_at, true
  from jsonb_to_recordset(p_listings) as j(
    external_id text, title text, location text, work_mode text, category text,
    opportunity_type text, description text, source_url text, application_url text,
    published_at timestamptz, application_deadline timestamptz
  ) on conflict (provider, external_id) do update set
    company = excluded.company, title = excluded.title, location = excluded.location,
    work_mode = excluded.work_mode, category = excluded.category,
    opportunity_type = excluded.opportunity_type, description = excluded.description,
    source_url = excluded.source_url, application_url = excluded.application_url,
    published_at = excluded.published_at, application_deadline = excluded.application_deadline,
    last_verified_at = excluded.last_verified_at, is_active = true,
    -- Content changes require re-review; identical refreshes preserve approval.
    is_approved = old.is_approved and
      row(old.company, old.title, old.location, old.work_mode, old.category,
          old.opportunity_type, old.description, old.source_url, old.application_url,
          old.published_at, old.application_deadline)
      is not distinct from
      row(excluded.company, excluded.title, excluded.location, excluded.work_mode, excluded.category,
          excluded.opportunity_type, excluded.description, excluded.source_url, excluded.application_url,
          excluded.published_at, excluded.application_deadline);
  get diagnostics v_count = row_count;

  update public.internships i set is_active = false
  where i.provider = p_provider and i.board_id = p_board_id and i.is_active
    and not exists (select 1 from jsonb_array_elements(p_listings) j where j->>'external_id' = i.external_id);
  get diagnostics v_inactive = row_count;

  insert into public.internship_import_boards (provider, board_id, last_started_at, last_completed_at, listing_count)
  values (p_provider, p_board_id, p_started_at, v_verified_at, v_count)
  on conflict (provider, board_id) do update set
    last_started_at = excluded.last_started_at, last_completed_at = excluded.last_completed_at,
    listing_count = excluded.listing_count;
  return jsonb_build_object('refreshed', v_count, 'deactivated', v_inactive);
end;
$$;
revoke all on function public.refresh_internship_board(text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.refresh_internship_board(text, text, text, timestamptz, jsonb)
  to service_role;

commit;
