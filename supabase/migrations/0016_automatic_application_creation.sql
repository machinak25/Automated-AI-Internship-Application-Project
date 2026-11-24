begin;

create or replace function public.create_automatic_application(
  p_user uuid,
  p_job uuid,
  p_resume uuid,
  p_sha text,
  p_provider text,
  p_company text,
  p_title text,
  p_location text,
  p_url text,
  p_origin text,
  p_daily_limit integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.apply_authorizations%rowtype;
  v_run uuid;
  v_resume_name text;
begin
  if p_daily_limit is null
     or p_daily_limit not between 1 and 100
     or p_sha is null
     or p_sha !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_automatic_application';
  end if;

  select * into a
  from public.apply_authorizations
  where user_id = p_user
  for update;

  if not found
     or a.version <> 'one-click-apply-v1'
     or not a.auto_submit
     or not a.automatic_apply_enabled then
    return null;
  end if;

  if not exists (
    select 1 from auth.users
    where id = p_user
    and email_confirmed_at is not null
    and not coalesce(is_anonymous, false)
  ) then
    return null;
  end if;

  if public.auto_apply_beta_access(p_user)
     is distinct from 'allowed' then
    return null;
  end if;

  if not exists (
    select 1 from public.internships
    where id = p_job
    and is_active = true
    and is_approved = true
    and opportunity_type = 'internship'
    and (
      application_deadline is null
      or application_deadline > now()
    )
  ) then
    return null;
  end if;

  select file_name into v_resume_name
  from public.resumes
  where id = p_resume
    and user_id = p_user
    and storage_path like p_user::text || '/%';

  if not found then
    return null;
  end if;

  -- Do not automatically retry previously attempted jobs.
  if exists (
    select 1 from public.application_runs
    where user_id = p_user
    and target_key = 'internship:' || p_job::text
  ) then
    return null;
  end if;

  begin
    if not public.reserve_auto_apply_limits(
      array[
        'apply_click:' || p_user::text,
        'apply_click:global',
        'apply_automatic:' || p_user::text
      ],
      array[
        p_daily_limit,
        100,
        a.automatic_daily_limit
      ],
      array[86400, 86400, 86400]
    ) then
      return null;
    end if;

    insert into public.application_runs (
      user_id, internship_id, target_key,
      kind, provider, company, title,
      location, application_url,
      application_mode, status, stage,
      resume_id, resume_name, resume_sha256,
      progress
    )
    values (
      p_user, p_job,
      'internship:' || p_job::text,
      'employer', p_provider,
      left(p_company, 300),
      left(p_title, 500),
      left(p_location, 500),
      p_url, 'automatic',
      'preparing', 'queued',
      p_resume, v_resume_name, p_sha,
      '{}'::jsonb
    )
    returning id into v_run;

    insert into public.application_run_workers (
      run_id, user_id
    )
    values (v_run, p_user);

    insert into public.auto_apply_consent_records (
      user_id, attempt_id, event,
      consent_version, employer_name,
      application_url, authorized_origin,
      internship_id, scope
    )
    values (
      p_user, v_run, 'apply_authorization',
      a.version, left(p_company, 200),
      p_url, p_origin, p_job,
      jsonb_build_object(
        'authorizedBy', 'automatic_opt_in',
        'autoSubmit', true,
        'kind', 'employer',
        'dailyLimit', a.automatic_daily_limit,
        'resume', jsonb_build_object(
          'id', p_resume,
          'sha256', p_sha
        ),
        'standing', jsonb_build_object(
          'version', a.version,
          'approvedAt', a.approved_at,
          'certifyAccuracy', a.certify_accuracy,
          'acknowledgePrivacy', a.acknowledge_privacy,
          'useSavedLegalAnswers', a.use_saved_legal_answers,
          'demographicMode', a.demographic_mode
        )
      )
    );

    return v_run;

  exception when unique_violation then
    return null;
  end;
end;
$$;

revoke all on function public.create_automatic_application(
  uuid, uuid, uuid, text, text, text,
  text, text, text, text, integer
) from public, anon, authenticated;

grant execute on function public.create_automatic_application(
  uuid, uuid, uuid, text, text, text,
  text, text, text, text, integer
) to service_role;

commit;
