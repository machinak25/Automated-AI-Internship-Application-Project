// RETIRED. The shared beta password gate was removed: access is now a per-user allowlist
// (migration 0010, table public.auto_apply_beta_allowlist) plus a verified e-mail address.
// Any previously generated AUTO_APPLY_BETA_PASSWORD_HASH is ignored by the backend and can be
// deleted from .env.auto-apply-password.local (keep AUTO_APPLY_IP_PEPPER).
console.error('The shared beta password is retired. Approve testers with supabase/review/auto_apply_allowlist_manage.sql instead.');
process.exitCode = 1;
