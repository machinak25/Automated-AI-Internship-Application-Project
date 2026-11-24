begin;

alter table public.apply_authorizations
  add column if not exists batch_apply_enabled boolean not null default false,
  add column if not exists automatic_apply_enabled boolean not null default false,
  add column if not exists automatic_daily_limit integer not null default 3
    check (automatic_daily_limit between 1 and 10);

alter table public.application_runs
  add column if not exists application_mode text not null default 'manual'
    check (application_mode in ('manual', 'batch', 'automatic')),
  add column if not exists batch_id uuid;

create index if not exists application_runs_batch
  on public.application_runs (user_id, batch_id)
  where batch_id is not null;

commit;
