-- Resume parsing / reviewed prefill. Apply manually AFTER 0001–0006.
-- Additive only: does not alter internship policies, importer functions or data.
begin;
alter table public.profiles add column if not exists contact_email text;

create table if not exists public.resume_parse_jobs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  resume_id uuid references public.resumes(id) on delete set null,
  storage_path text not null,
  file_hash text not null check (file_hash ~ '^[a-f0-9]{64}$'),
  model text not null,
  consent_version text not null check (consent_version = 'resume-openai-text-v1'),
  consented_at timestamptz not null default now(),
  status text not null default 'processing' check (status in ('processing','ready','failed','applied')),
  draft jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  applied_at timestamptz
);
create index if not exists resume_parse_jobs_user_created on public.resume_parse_jobs(user_id, created_at desc);
create index if not exists resume_parse_jobs_created on public.resume_parse_jobs(created_at desc);
alter table public.resume_parse_jobs enable row level security;
revoke all on public.resume_parse_jobs from public, anon, authenticated;
grant select on public.resume_parse_jobs to authenticated;
grant all on public.resume_parse_jobs to service_role;
create policy "Read own resume suggestions" on public.resume_parse_jobs for select to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.resume_answer_sources (
  user_id uuid not null references auth.users(id) on delete cascade,
  field_key text not null,
  value jsonb not null,
  source text not null check (source in ('ai_reviewed','student_edited')),
  job_id uuid references public.resume_parse_jobs(id) on delete set null,
  reviewed_at timestamptz not null default now(),
  primary key(user_id, field_key)
);
alter table public.resume_answer_sources enable row level security;
revoke all on public.resume_answer_sources from public, anon, authenticated;
grant select, delete on public.resume_answer_sources to authenticated;
grant all on public.resume_answer_sources to service_role;
create policy "Read own answer sources" on public.resume_answer_sources for select to authenticated using ((select auth.uid()) = user_id);
create policy "Remove own answer sources" on public.resume_answer_sources for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.resume_entry_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  fingerprint text not null,
  entry_id uuid not null references public.profile_entries(id) on delete cascade,
  primary key(user_id, fingerprint)
);
alter table public.resume_entry_links enable row level security;
revoke all on public.resume_entry_links from public, anon, authenticated;
grant all on public.resume_entry_links to service_role;
-- No browser policies: only the tightly scoped definer below / backend can use links.

create or replace function public.resume_entry_fingerprint(p_entry jsonb) returns text
language sql immutable set search_path = '' as $$
 select md5(concat_ws('|',
   case when p_entry->>'entry_type' in ('work','internship') then 'employment' else lower(regexp_replace(trim(coalesce(p_entry->>'entry_type','')), '\s+', ' ', 'g')) end,
   lower(regexp_replace(trim(coalesce(p_entry->>'title','')), '\s+', ' ', 'g')),
   lower(regexp_replace(trim(coalesce(p_entry->>'organization','')), '\s+', ' ', 'g')),
   coalesce(p_entry->>'start_year',''), coalesce(p_entry->>'start_month','')))
$$;
revoke all on function public.resume_entry_fingerprint(jsonb) from public, anon, authenticated;

-- Backend only. A global transaction lock makes both daily limits atomic across workers.
-- Fixed ceilings cannot be bypassed by client-supplied settings. Failed attempts count.
create or replace function public.claim_resume_parse(
  p_id uuid, p_user uuid, p_resume uuid, p_path text, p_hash text, p_model text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.resume_parse_jobs; r public.resumes;
begin
  perform pg_advisory_xact_lock(7419026);
  select * into r from public.resumes where id=p_resume and user_id=p_user for update;
  if not found or r.storage_path <> p_path or split_part(p_path,'/',1) <> p_user::text then
    raise exception 'resume_unavailable';
  end if;
  -- Raw text is never stored. Expired drafts are cleared opportunistically.
  update public.resume_parse_jobs set draft=null where expires_at < now() and draft is not null;
  update public.resume_parse_jobs set status='failed', error_code='processing_timeout'
    where user_id=p_user and status='processing' and created_at < now()-interval '3 minutes';
  select * into j from public.resume_parse_jobs where id=p_id;
  if found then
    if j.user_id <> p_user or j.resume_id <> p_resume or j.storage_path <> p_path or j.file_hash <> p_hash then raise exception 'request_conflict'; end if;
    return jsonb_build_object('claimed',false,'job',to_jsonb(j));
  end if;
  select * into j from public.resume_parse_jobs where user_id=p_user and resume_id=p_resume and storage_path=p_path
    and file_hash=p_hash and model=p_model and status in ('ready','applied') and expires_at>now() order by created_at desc limit 1;
  if found then return jsonb_build_object('claimed',false,'job',to_jsonb(j)); end if;
  if exists(select 1 from public.resume_parse_jobs where user_id=p_user and status='processing') then raise exception 'already_processing'; end if;
  if (select count(*) from public.resume_parse_jobs where user_id=p_user and created_at>now()-interval '24 hours') >= 3
    or (select count(*) from public.resume_parse_jobs where created_at>now()-interval '24 hours') >= 100
    or exists(select 1 from public.resume_parse_jobs where user_id=p_user and created_at>now()-interval '30 seconds') then
    raise exception 'parse_limit';
  end if;
  insert into public.resume_parse_jobs(id,user_id,resume_id,storage_path,file_hash,model,consent_version)
    values(p_id,p_user,p_resume,p_path,p_hash,p_model,'resume-openai-text-v1') returning * into j;
  return jsonb_build_object('claimed',true,'job',to_jsonb(j));
end $$;
revoke all on function public.claim_resume_parse(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.claim_resume_parse(uuid,uuid,uuid,text,text,text) to service_role;

-- Only authenticated, explicitly reviewed changes. All writes are one transaction.
-- Expected-value checks protect answers edited in another tab during review.
create or replace function public.apply_resume_prefill(p_job uuid, p_fields jsonb, p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid(); j public.resume_parse_jobs; p jsonb; q jsonb; f jsonb;
  target text; k text; old jsonb; val jsonb; original text; origin text; e jsonb; ef jsonb; raw jsonb;
  r public.profile_entries; eid uuid; fp text; original_fp text; matches integer; saved integer:=0; added integer:=0; skipped integer:=0;
  pr_keys text[] := array['full_name','contact_email','phone','city','state','school','degree_level','major','minor',
    'graduation_month','graduation_year','gpa','linkedin_url','github_url','portfolio_url'];
  q_keys text[] := array['programming_languages','software_tools','technical_skills','certifications','languages_spoken'];
begin
  if u is null then raise exception 'authentication_required'; end if;
  -- Serialize reviewed saves and reuploads for this user.
  perform pg_advisory_xact_lock(hashtextextended(u::text,7419027));
  select * into j from public.resume_parse_jobs where id=p_job and user_id=u for update;
  if not found or j.status not in ('ready','applied') or j.expires_at<now() or j.draft is null then raise exception 'suggestions_unavailable'; end if;
  perform 1 from public.resumes where id=j.resume_id and user_id=u and storage_path=j.storage_path for update;
  if not found then raise exception 'resume_replaced'; end if;
  if j.applied_at is not null then return jsonb_build_object('alreadyApplied',true,'fields',0,'added',0,'skipped',0); end if;
  if p_fields is null or p_entries is null or jsonb_typeof(p_fields)<>'array' or jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_fields)>20 or jsonb_array_length(p_entries)>40 then raise exception 'invalid_review'; end if;
  insert into public.profiles(user_id,onboarding_step) values(u,0) on conflict(user_id) do nothing;
  insert into public.questionnaire_responses(user_id) values(u) on conflict(user_id) do nothing;
  select to_jsonb(t) into p from public.profiles t where user_id=u for update;
  select to_jsonb(t) into q from public.questionnaire_responses t where user_id=u for update;
  if exists(select 1 from jsonb_array_elements(p_fields) x group by x->>'key' having count(*)>1) then raise exception 'invalid_review'; end if;
  for f in select * from jsonb_array_elements(p_fields) loop
    target:=split_part(f->>'key','.',1); k:=split_part(f->>'key','.',2);
    if not ((target='profile' and k=any(pr_keys)) or (target='questionnaire' and k=any(q_keys)))
      or jsonb_typeof(f->'value')<>'string' or length(trim(f->>'value'))=0 or length(f->>'value')>4000
      or jsonb_typeof(f->'replace')<>'boolean' or not (f ? 'expected') then raise exception 'invalid_review'; end if;
    select x->>'value' into original from jsonb_array_elements(j.draft->'fields') x where x->>'key'=f->>'key';
    if original is null then raise exception 'unknown_suggestion'; end if;
    if target='questionnaire' and coalesce(q->'declined_questions','[]') ? k then raise exception 'declined_answer'; end if;
    old:=case when target='profile' then p->k else q->k end;
    if k='full_name' then old:=jsonb_build_object('full_name',p->'full_name','first_name',p->'first_name','last_name',p->'last_name'); end if;
    if coalesce(old,'null'::jsonb) is distinct from f->'expected' then raise exception 'answer_changed'; end if;
    if (k='full_name' and (nullif(p->>'full_name','') is not null or nullif(p->>'first_name','') is not null or nullif(p->>'last_name','') is not null)
        or k<>'full_name' and old is not null and old<>'null'::jsonb and old<>'""'::jsonb)
       and not (f->>'replace')::boolean then raise exception 'replacement_not_approved'; end if;
    val:=f->'value';
    if k in ('graduation_month','graduation_year') then
      if f->>'value' !~ '^\d+$' then raise exception 'invalid_number'; end if;
      val:=to_jsonb((f->>'value')::integer);
      if k='graduation_month' and (val::text::integer not between 1 and 12) or k='graduation_year' and (val::text::integer not between 2020 and 2100) then raise exception 'invalid_number'; end if;
    elsif k='gpa' then
      if f->>'value' !~ '^\d+(\.\d{1,2})?$' then raise exception 'invalid_number'; end if;
      val:=to_jsonb((f->>'value')::numeric);
      if val::text::numeric not between 0 and 10 then raise exception 'invalid_number'; end if;
    elsif k='degree_level' and f->>'value' not in ('associate','bachelors','masters','phd','other') then raise exception 'invalid_degree';
    elsif k like '%\_url' and f->>'value' !~* '^https?://[^ /]+\.[^ /]+' then raise exception 'invalid_url';
    elsif k='contact_email' and f->>'value' !~ '^[^ @]+@[^ @]+\.[^ @]+$' then raise exception 'invalid_email';
    end if;
    origin:=case when original=f->>'value' then 'ai_reviewed' else 'student_edited' end;
    if target='profile' then
      execute format('update public.profiles set %I=(jsonb_populate_record(null::public.profiles,$1)).%I, updated_at=now() where user_id=$2', k,k) using jsonb_build_object(k,val),u;
      if k='full_name' then
        update public.profiles set first_name=case when strpos(trim(f->>'value'),' ')=0 then trim(f->>'value') else regexp_replace(trim(f->>'value'),'\s+\S+$','') end,
          last_name=case when strpos(trim(f->>'value'),' ')=0 then null else substring(trim(f->>'value') from '\S+$') end where user_id=u;
      end if;
    else
      execute format('update public.questionnaire_responses set %I=$1, updated_at=now() where user_id=$2',k) using f->>'value',u;
    end if;
    insert into public.resume_answer_sources(user_id,field_key,value,source,job_id) values(u,f->>'key',val,origin,p_job)
      on conflict(user_id,field_key) do update set value=excluded.value,source=excluded.source,job_id=excluded.job_id,reviewed_at=now();
    saved:=saved+1;
  end loop;
  for e in select * from jsonb_array_elements(p_entries) loop
    ef:=e->'fields';
    if ef is null or jsonb_typeof(ef)<>'object' or e->>'source_index' is null or e->>'source_index' !~ '^\d+$' or (e->>'source_index')::integer>=jsonb_array_length(j.draft->'entries')
      or e->>'entry_type' not in ('work','internship','project','education','leadership','volunteer','extracurricular','accomplishment')
      or nullif(trim(ef->>'title'),'') is null or length(ef->>'title')>4000
      or exists(select 1 from jsonb_each(ef) x where x.key not in ('title','organization','location','start_month','start_year','end_month','end_year','is_current','description') or jsonb_typeof(x.value)<>'string' or length(x.value#>>'{}')>8000) then raise exception 'invalid_entry'; end if;
    raw:=j.draft->'entries'->((e->>'source_index')::integer);
    select coalesce(jsonb_object_agg(x->>'key',x->'value'),'{}') into raw from jsonb_array_elements(raw->'fields') x;
    raw:=raw || jsonb_build_object('entry_type',j.draft->'entries'->((e->>'source_index')::integer)->>'entry_type');
    original_fp:=public.resume_entry_fingerprint(raw);
    ef:=ef || jsonb_build_object('entry_type',e->>'entry_type','user_id',u,'is_current',coalesce(ef->>'is_current','false')::boolean);
    select * into r from jsonb_populate_record(null::public.profile_entries,ef);
    if r.start_year>r.end_year or (r.start_year=r.end_year and r.start_month>r.end_month) then raise exception 'invalid_entry_dates'; end if;
    fp:=public.resume_entry_fingerprint(to_jsonb(r));
    select entry_id into eid from public.resume_entry_links where user_id=u and fingerprint in (fp,original_fp) limit 1;
    if eid is null then
      select id into eid from public.profile_entries t where user_id=u and public.resume_entry_fingerprint(to_jsonb(t))=fp limit 1;
    end if;
    if eid is null then
      -- Incomplete dates on a new parse must not duplicate a known job. Match only
      -- compatible identities. Ambiguous matches are skipped rather than overwritten.
      select count(*) into matches from public.profile_entries t where user_id=u
        and (t.entry_type=r.entry_type or t.entry_type in ('work','internship') and r.entry_type in ('work','internship'))
        and lower(trim(t.title))=lower(trim(r.title)) and lower(trim(coalesce(t.organization,'')))=lower(trim(coalesce(r.organization,'')))
        and (t.start_year is null or r.start_year is null or t.start_year=r.start_year)
        and (t.start_month is null or r.start_month is null or t.start_month=r.start_month);
      if matches>1 then skipped:=skipped+1; continue; end if;
      if matches=1 then
        select id into eid from public.profile_entries t where user_id=u
          and (t.entry_type=r.entry_type or t.entry_type in ('work','internship') and r.entry_type in ('work','internship'))
          and lower(trim(t.title))=lower(trim(r.title)) and lower(trim(coalesce(t.organization,'')))=lower(trim(coalesce(r.organization,'')))
          and (t.start_year is null or r.start_year is null or t.start_year=r.start_year)
          and (t.start_month is null or r.start_month is null or t.start_month=r.start_month) limit 1;
      end if;
    end if;
    if eid is null then
      insert into public.profile_entries(user_id,entry_type,title,organization,location,start_month,start_year,end_month,end_year,is_current,description)
        values(u,r.entry_type,r.title,r.organization,r.location,r.start_month,r.start_year,r.end_month,r.end_year,r.is_current,r.description) returning id into eid;
      insert into public.resume_answer_sources(user_id,field_key,value,source,job_id)
        values(u,'entry.'||eid,ef-'user_id',case when (ef-'user_id'-'is_current')=(raw-'is_current') and coalesce(ef->>'is_current','false')=coalesce(raw->>'is_current','false') then 'ai_reviewed' else 'student_edited' end,p_job);
      added:=added+1;
    else skipped:=skipped+1; end if;
    insert into public.resume_entry_links(user_id,fingerprint,entry_id) values(u,fp,eid),(u,original_fp,eid) on conflict do nothing;
    eid:=null;
  end loop;
  update public.resume_parse_jobs set status='applied',applied_at=now() where id=p_job;
  return jsonb_build_object('fields',saved,'added',added,'skipped',skipped,'alreadyApplied',false);
end $$;
revoke all on function public.apply_resume_prefill(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.apply_resume_prefill(uuid,jsonb,jsonb) to authenticated;
commit;
