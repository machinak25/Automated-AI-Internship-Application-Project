# Aplyvio production launch plan (MAIN `hkwrkcaktrfwistwdclo`, Firebase `applyra-8a15d`)

Status 2026-11-17: **prepared, not executed.** Nothing in MAIN or on the public site has been changed. Every step
below needs the owner's explicit approval. Run commands from `~/Desktop/applyra`.

## What changes in production

| Piece | Today (MAIN / live site) | After launch |
|---|---|---|
| Website | Older build: "Applyra" branding, no Apply button, no internship/co-op filter, Fill from Resume hidden | Current code: Aplyvio branding, résumé-first onboarding with required-answer checks, Fill from Resume, Apply with Aplyvio (employer hand-off + application kit), type filter |
| Database | 0001–0006 (listings untouched by this launch) | + `0007_resume_prefill.sql` (3 private tables, 2 functions, `profiles.contact_email`) + `0008_application_preferences.sql` (5 private tables for Profile → Application preferences; without it that panel shows "not available yet") + `0011_resume_prefill_review_again.sql` (replaces one function). **Not** 0009/0010 (private Auto-Apply beta; no production backend) |
| Edge function | `resume-prefill` not deployed | Deployed; GPT-6 Luna only; production origins only |
| Auto-Apply backend | none | **still none.** The public site gets the honest hand-off only; no cloud browser is reachable |

Verified beforehand (free): the same code and migrations on TEST (16 live database checks, browser E2E, two real
extractions for $0.0013), and a production build of the website for MAIN served locally:
`node scripts/production/verify-live.mjs http://localhost:3200` → all website checks pass with MAIN's 1,859 listings and
zero writes (the 2 function checks fail until step 3, as expected).

## 0. Prerequisites (owner, before approval)

1. **E-mail confirmation (blocker).** MAIN requires confirmation (`mailer_autoconfirm=false`). Supabase's built-in mailer
   only reliably delivers to project team addresses at a very low hourly rate, so real students may never receive the
   link. In the MAIN dashboard → Authentication → **SMTP Settings**, configure a real provider (e.g. Resend, Postmark
   or SendGrid with a verified sender such as `no-reply@aplyvio.com`, which needs that provider's DNS records); under
   **URL Configuration** set Site URL `https://aplyvio.com` and allow `https://aplyvio.com/**`,
   `https://www.aplyvio.com/**`, `https://applyra-8a15d.web.app/**`, `https://applyra-8a15d.firebaseapp.com/**`
   (sign-up and reset links return to whichever of these the student used). Rename "Applyra" in the e-mail templates
   (Authentication → Email Templates). Send yourself a test sign-up e-mail.
2a. **www.aplyvio.com has no DNS record** (checked 2026-11-17: apex `aplyvio.com` → Firebase works, `www` does not resolve).
   In Firebase → Hosting → Add custom domain `www.aplyvio.com` (redirect to `aplyvio.com`), then add the record it shows
   in Squarespace DNS. Optional, but people type `www`.
2b. **Legal pages.** There is no privacy policy or terms page; the site stores résumés and sends résumé text to OpenAI
   (with consent). Publish owner-approved pages before inviting the public.
2. **OpenAI.** Create a *production* key in its own OpenAI project with a monthly budget/alert (do not reuse TEST's).
   Add it only in the MAIN dashboard → Edge Functions → **Secrets** → `OPENAI_API_KEY`
   (https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/functions/secrets). Never paste it into chat or a command.
3. **Commit the release** (separate approval): the launch is ~110 uncommitted files. Deploy from a reviewed commit so the
   live site is reproducible. Do not push until approved.
4. CLIs: `npx -y supabase@3.2.0 login` and `npx firebase login` (both open a browser).

## 1. Back up MAIN

Choose A if your plan has backups, and do B regardless (it takes a minute):

- A. Dashboard → Database → **Backups**: confirm a backup from today exists (or enable PITR).
- B. Logical dump (needs `pg_dump`; Docker is not installed, so the Supabase CLI dump cannot be used):
  ```sh
  brew install libpq
  mkdir -p backups && chmod 700 backups          # backups/ is Git-ignored
  read -s MAIN_DB_URL                              # paste the Session-pooler URI from Dashboard → Connect; not echoed
  "$(brew --prefix libpq)/bin/pg_dump" "$MAIN_DB_URL" --format=custom --no-owner \
    --file="backups/main-$(date -u +%Y%m%dT%H%MZ).dump"
  "$(brew --prefix libpq)/bin/pg_restore" --list backups/main-*.dump | head     # proves the file is readable
  ```
- Baseline of the live site (read-only): `node scripts/production/verify-live.mjs https://applyra-8a15d.web.app | tee reports/live-before.txt`
  and `node scripts/supabase-test/compare-catalogs.mjs | tee reports/catalog-before.json` (expect MAIN 1,859).
- Keep a copy of the currently deployed export: `cp -R out out-previous-live`.

## 2. Database migrations (MAIN, owner-run)

Use the dashboard **SQL Editor** (paste each file's full contents, run once) or psql:
```sh
"$(brew --prefix libpq)/bin/psql" "$MAIN_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0007_resume_prefill.sql
"$(brew --prefix libpq)/bin/psql" "$MAIN_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0008_application_preferences.sql
"$(brew --prefix libpq)/bin/psql" "$MAIN_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0011_resume_prefill_review_again.sql
"$(brew --prefix libpq)/bin/psql" "$MAIN_DB_URL" -f supabase/review/resume_prefill_verify.sql          # read-only
"$(brew --prefix libpq)/bin/psql" "$MAIN_DB_URL" -f supabase/review/resume_prefill_0011_verify.sql     # read-only
```
Expected: three RLS flags true; anon access false; student insert/update false; `is_0011 = true`,
`no_silent_noop = true`, `anon_execute_must_be_false = false`, `authenticated_execute_must_be_true = true`.
Never run `supabase db push` (historical migrations). Each file is a transaction: an error changes nothing.
Run **0007 once**: a second run is refused ("already exists") and changes nothing; 0008 and 0011 are safe to re-run.
The exact order 0007 → 0008 → 0011 on a database with existing accounts, profiles, résumés, bookmarks and listings is
covered by `scripts/tests/production-migration-order.test.mjs` (all existing rows byte-for-byte unchanged).
0007 adds tables/columns only; listings, profiles, bookmarks and the hourly import pipeline are untouched.

## 3. Edge function and settings (MAIN)

Always pass `--project-ref`; the repo's CLI link points at TEST.
```sh
npx -y supabase@3.2.0 functions deploy resume-prefill --project-ref hkwrkcaktrfwistwdclo \
  --no-verify-jwt --use-api --workdir "$PWD"            # confirm the target says hkwrkcaktrfwistwdclo, then yes
npx -y supabase@3.2.0 secrets set --project-ref hkwrkcaktrfwistwdclo \
  RESUME_PARSING_ENABLED=true OPENAI_MODEL=gpt-6-luna \
  RESUME_ALLOWED_ORIGINS=https://aplyvio.com,https://www.aplyvio.com,https://applyra-8a15d.web.app,https://applyra-8a15d.firebaseapp.com
npx -y supabase@3.2.0 secrets list --project-ref hkwrkcaktrfwistwdclo      # names only; OPENAI_API_KEY must be listed
node scripts/production/verify-live.mjs https://aplyvio.com               # the two function checks must now PASS (401 / 403)
```
`--no-verify-jwt` only disables the gateway's legacy key check; the function itself requires a signed-in student.
Do not add localhost or preview-channel URLs to MAIN's allowed origins.

## 4–5. Build the website (flags + checks)

```sh
node scripts/production/build-site.mjs            # writes out/; refuses a non-MAIN .env.local
```
It builds with `NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true` and `NEXT_PUBLIC_AUTO_APPLY_ENABLED=true` and **no**
`NEXT_PUBLIC_AUTO_APPLY_API_URL`, then checks: Tailwind CSS present (`scripts/check-export.mjs`), MAIN referenced,
no TEST project, no localhost backend. Optional rehearsal without touching `out/`:
`node scripts/production/build-site.mjs out-production` and serve it locally (see the demo readiness doc).

## 6. Deploy to Firebase Hosting

1. Preview channel first (not public; the live site is unchanged):
   ```sh
   npx firebase hosting:channel:deploy prelaunch --expires 3d --project applyra-8a15d
   node scripts/production/verify-live.mjs <preview URL printed above>
   ```
   On the preview URL everything except résumé extraction can be tested; the function only allows the two production
   origins (expected 403 from the preview origin).
2. Go live (Firebase re-runs the export check before uploading):
   ```sh
   npx firebase deploy --only hosting --project applyra-8a15d
   ```

## 7. Verify the live site

```sh
node scripts/production/verify-live.mjs https://aplyvio.com                  # expect 10/10
node scripts/production/verify-live.mjs https://applyra-8a15d.web.app        # function check expects this origin too
node scripts/supabase-test/compare-catalogs.mjs                               # MAIN count unchanged by the launch
```
Then one owner pass with your own real inbox (a real MAIN account is needed, so this is yours to do):
sign up → confirm e-mail → onboarding → upload a **fictional** résumé (TEST used
`Jordan-Rivera-Resume-A-expected-grad.pdf`-style files) → Extract (one Luna call, about $0.001) → review → Save →
missing questions → Finish → Explore → save a listing → Apply with Aplyvio → hand-off page.
Usage/cost lines: `npx -y supabase@3.2.0 logs --remote=hkwrkcaktrfwistwdclo --search openai_usage --since 1h --output-format json`.

## 8. Roll back (fastest first)

| Problem | Action | Effect |
|---|---|---|
| Website broken | Firebase console → Hosting → **Release history** → previous release → *Rollback*; or `rm -rf out && cp -R out-previous-live out && npx firebase deploy --only hosting --project applyra-8a15d` | Old site back in about a minute; database unaffected |
| Extraction misbehaving / costs | `npx -y supabase@3.2.0 secrets set RESUME_PARSING_ENABLED=false --project-ref hkwrkcaktrfwistwdclo` | Page shows "isn't available yet; continue manually"; uploads and manual onboarding keep working |
| Function itself faulty | `npx -y supabase@3.2.0 functions delete resume-prefill --project-ref hkwrkcaktrfwistwdclo` | Same "not available" fallback |
| 0011 faulty | Run `supabase/review/rollback_0011_restore_0007_apply_function.sql` (tested: restores the exact 0007 function) | Re-saving old suggestions becomes a no-op again, reported honestly as "Nothing was changed" |
| 0007 faulty | Leave the tables in place (they are inert without the function) and roll the website back. Restore from the step-1 backup only in a disaster; never drop tables holding student data |

## What could go wrong

- **Confirmation e-mails not delivered** (step 0.1): students cannot finish sign-up. Most likely real-world failure.
- **Wrong project targeted**: the CLI link points at TEST. Every command here passes `--project-ref hkwrkcaktrfwistwdclo`;
  check the "Target:" line before typing yes.
- **Flags on before the database** (deploying the website before step 2): profiles still load (the code falls back
  when `contact_email` is missing), but extraction shows "not available". Keep the order 2 → 3 → 6.
- **Origin mismatch**: a custom domain not listed in `RESUME_ALLOWED_ORIGINS` gets 403 on extraction.
- **OpenAI**: an unrestricted key or no budget; or the Luna model being unavailable to the production key (the function
  refuses other models and reports "AI service is unavailable" instead of switching).
- **Stale build**: deploying an `out/` built from the wrong env. `build-site.mjs` refuses non-MAIN settings, and
  Firebase's predeploy refuses a broken CSS build.
- **Listing count drift**: the hourly pipeline keeps changing MAIN's count as postings open and close; that is expected.

## Monitoring (free)

- `node scripts/production/health-check.mjs` (default `https://aplyvio.com`): website up and branded, public listings
  ≥ 1,000, imports fresh (< 30 h), résumé function deployed and origin-locked. Exit code 1 on any problem, so it can run
  from a cron job (`crontab -e`: `0 * * * * cd ~/Desktop/applyra && node scripts/production/health-check.mjs || osascript -e 'display notification "Aplyvio health check failed"'`).
- It prints the free log queries for sign-up/login errors, extraction failures and OpenAI usage/cost lines.
- OpenAI spend: set a monthly budget and e-mail alert on the production OpenAI project (Usage → Limits).
  Server-side caps already limit extraction to 3 per student per day and 100 per day overall.
- Imports: GitHub → Actions → automated-internships (hourly). The pipeline pauses itself on suspicious snapshots.

## Preview prepared on 2026-11-17

Commit `e270c80` built with `scripts/production/build-site.mjs` and deployed to the Firebase preview channel
`prelaunch` (expires 2026-11-23): https://applyra-8a15d--prelaunch-xgmt7ke2.web.app — `verify-live.mjs` 8/10 (the two
résumé-function checks wait for step 3), mobile layouts without horizontal scroll. The live channel was not changed.

## Release candidate update (2026-11-17, later)

- Added draft Privacy Policy (`/privacy`) and Terms (`/terms`), linked from the footer and the sign-up form; details in
  `src/lib/legal.ts` (draft banner until `reviewed: true`). Preview: https://applyra-8a15d--legal-review-n78xweeh.web.app
  (the earlier `prelaunch` preview is unchanged).
- `resume-prefill`: an OpenAI hard spend limit (429 `project_spend_limit_exceeded`) is now reported as unavailable and
  logged as `openai_spend_limit_reached`; redeployed to TEST only.
- Backup tooling: `scripts/production/backup-main.mjs` (rehearsed on TEST with `--rehearse-test`: 11/11 tables verified).
- Account steps you do yourself: `docs/launch-account-setup.md` (Resend + Squarespace DNS, Supabase SMTP/URLs/templates,
  OpenAI production key and hard limit, backup, legal review).
- The final live deploy will be a fresh `node scripts/production/build-site.mjs` of the approved commit, after the
  legal details are filled in.

## Fill from Resume activation runbook (prepared 2026-11-17)

Each step refuses to run if its preconditions fail; steps 3–5 change MAIN only with the owner's approval flag.

| # | Who | Command / action | Gate |
|---|---|---|---|
| 1 | Owner | Add `OPENAI_API_KEY` (production project, $20 hard limit) at https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/functions/secrets | — |
| 2 | Owner | Create `.env.supabase-main-admin.local` with `MAIN_DATABASE_URL` (Session pooler URI), `chmod 600` | — |
| 3 | Claude | `node scripts/production/backup-main.mjs` → `backups/main-*.dump` + `reports/main-backup-verified.json` | row counts must match in one snapshot |
| 4 | Claude | `node scripts/production/main-migrations.mjs` (read-only preflight), then `--apply --owner-approved` | backup < 6 h, files unmodified, prerequisites present, clean install; rows preserved |
| 5 | Claude | `node scripts/production/activate-resume-prefill-main.mjs --owner-approved` | tables present, key present (name only); probes 401/403 |
| 6 | Claude | `node scripts/production/build-site.mjs` (Fill from Resume on) → `npx firebase deploy --only hosting --project applyra-8a15d` | export check, MAIN-only build |
| 7 | Claude + owner | `node scripts/production/verify-live.mjs https://aplyvio.com` (10/10); owner signs in with a real account and runs one extraction on a fictional résumé (~$0.001) | owner approval for the paid call |

Rehearsals already passed: backup on TEST (11/11 tables), migration verification on TEST (15/15), TEST full flow through
real parse requests at zero AI cost (12/12), and the MAIN-order PGlite test. Preview with Fill from Resume on:
https://applyra-8a15d--autofill-jqmmxnrb.web.app (extraction there reports "not available" until step 5, and its preview
origin is intentionally not in MAIN's allowed origins).
Rollback: `RESUME_PARSING_ENABLED=false` (instant), redeploy `node scripts/production/build-site.mjs --without-resume-prefill`,
0011 rollback SQL; 0007/0008 tables stay (inert).
