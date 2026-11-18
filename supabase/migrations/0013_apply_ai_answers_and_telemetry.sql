-- 0013: one-click apply — AI-answer opt-in and private cost/timing telemetry. Additive only; safe to run twice.
--   * apply_authorizations.ai_written_answers: the student's own opt-in (default OFF) to let Aplyvio write grounded
--     answers to open-ended questions and submit them without asking. The server switch must also be on.
--   * application_run_workers.telemetry: backend-only per-application record of browser sessions, minutes, provider
--     cost, stage durations, AI tokens/cost, retries and human wait. Students cannot read this table (0012 grants).
begin;
alter table public.apply_authorizations add column if not exists ai_written_answers boolean not null default false;
alter table public.application_run_workers add column if not exists telemetry jsonb not null default '{}'::jsonb;
alter table public.application_run_workers drop constraint if exists application_run_workers_telemetry_check;
alter table public.application_run_workers add constraint application_run_workers_telemetry_check
  check (jsonb_typeof(telemetry) = 'object' and octet_length(telemetry::text) <= 32768);
commit;
