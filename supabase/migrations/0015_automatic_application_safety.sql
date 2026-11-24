begin;

create unique index if not exists application_runs_employer_unique
on public.application_runs (user_id, target_key)
where kind = 'employer'
and status in (
  'preparing',
  'applying',
  'captcha_required',
  'needs_attention',
  'ready_to_resume',
  'submitted',
  'submission_uncertain'
);

commit;
