-- READ ONLY. Run after 0011 (TEST or MAIN). No personal data output.
-- 1. The installed apply_resume_prefill is the 0011 version (re-review support, "unchanged" counter).
select position('previouslyApplied' in pg_get_functiondef('public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure)) > 0 as is_0011,
       position('''alreadyApplied'',true' in pg_get_functiondef('public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure)) = 0 as no_silent_noop;
-- 2. Still SECURITY DEFINER with a fixed search_path.
select p.prosecdef as security_definer, p.proconfig as settings from pg_proc p
where p.oid = 'public.apply_resume_prefill(uuid,jsonb,jsonb)'::regprocedure;
-- 3. Only signed-in students may call it.
select has_function_privilege('anon','public.apply_resume_prefill(uuid,jsonb,jsonb)','execute') as anon_execute_must_be_false,
       has_function_privilege('authenticated','public.apply_resume_prefill(uuid,jsonb,jsonb)','execute') as authenticated_execute_must_be_true;
