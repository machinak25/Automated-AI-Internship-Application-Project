# Resume upload → reviewed profile prefill

## November 16 UI follow-up (Aplyvio)

The local Profile resume card now links directly to **Fill profile from resume**;
Questions has a matching **Fill answers from resume** action. Existing uploads can
be selected without uploading again. The resume page explicitly separates file
storage from **Extract → Review → Save**, and explains that unavailable extraction
does not populate profile answers. The existing feature flag and backend controls
remain intact; no disabled parser is silently enabled.

Consent is bound to the selected resume ID and storage object. Selection,
replacement or a fallback to another file requires new consent. Existing fields
still require explicit replacement approval; eligibility and demographic answers
are never inferred. Reviewed saves reload the same shared profile/questionnaire
state used by the website.

Validation: **51 free synthetic resume tests**, TypeScript, ESLint and a TEST-only
static build with `NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true` passed. No real account
or resume was read or changed, and no paid model call, migration or deployment ran.
The production connection file remained unchanged. An attempted public OPTIONS
availability check for the MAIN parsing function was rejected by automatic approval
review before execution; production backend availability remains unverified.

Before making this live, obtain approval for that read-only production availability
check. Verify existing migration 0007/backend installation and configuration rather
than applying SQL blindly. If backend activation or deployment is needed, prepare
those concrete changes for approval. Keep the frontend flag off for production
until the backend is verified, then enable it in the approved frontend build.

The original implementation and activation notes below are historical; their
claims about deployment status are not a fresh audit of any current project.

This feature is implemented locally and OFF by default. It has not been installed
or deployed to any Supabase project, and no real student resume was sent to AI.
The existing internship pipeline and GitHub workflows are unchanged.

## What it does

The enabled onboarding flow is Upload → Extract → Review → Complete missing
questions → Ready. Students can skip AI and enter answers themselves. Existing
completed accounts retain their completion status. Existing onboarding progress
indices retain their meaning; the resume-first wrapper does not renumber them.
Students can also use `/dashboard/resume` later, with the same review screen.

The existing private `resumes` bucket is reused. PDF and DOCX uploads have
extension, MIME, size and binary-signature checks; the backend parses the actual
document before any AI call. Storage ownership policies and the bucket's 5 MB
limit remain in place. Replace uploads the new object first, conditionally swaps
the existing record, preserves its ID/default, then removes the old object. An
uncertain database response retains both objects rather than breaking a possibly
committed replacement. Rare orphaned objects can therefore need owner cleanup;
do not blindly delete files after a network failure.

Text extraction uses `unpdf` 2.1.0 (serverless Mozilla PDF.js) and `fflate` 0.8.3 +
`@xmldom/xmldom` 0.9.12 for DOCX. There is no OCR. Locked, scanned, oversized,
unreadable or excessively complex documents produce a manual fallback. Parsing
accepts at most 12 PDF pages, 40,000 extracted characters, 500 ZIP entries and
bounded XML expansion. DOCX macros / DTDs / entities are rejected. No resume URL,
image, embedded script or external XML entity is fetched or executed.

The backend calls OpenAI Responses with pinned
`gpt-6-luna` (the only model Applyra allows; no fallback), `reasoning.effort: none`, strict JSON Schema,
`store: false`, a 65-second request timeout and 10,000 maximum output tokens.
The resume is untrusted data, with no tools available. Each suggested value must
pass type/range validation and have matching quoted evidence in the extracted
text. Degree/month/URL normalization is narrowly allowed. Unsupported facts are
dropped. Evidence checks establish textual support, not semantic certainty:
AI can still associate a date with the wrong job. Student review is required.

There are no AI credentials in the browser. A Supabase Edge Function verifies
the bearer token using `auth.getUser`, reads the owner's resume through RLS and
private Storage, and uses backend credentials only to claim a processing budget
and store suggestions. Authentication is checked in the function even when
gateway JWT verification is disabled for modern Supabase key compatibility.

## Fields filled after review

| Existing destination | Resume-supported suggestions |
| --- | --- |
| `profiles` | Full name, separate resume contact email, phone, city/state, primary school, degree, major/minor, graduation month/year, stated GPA, LinkedIn/GitHub/portfolio URLs |
| `questionnaire_responses` | Programming languages, software/tools, technical/other stated skills, certifications, explicitly listed spoken languages |
| `profile_entries` | Multiple jobs, internships, projects, schools, leadership roles, volunteering, activities and awards; available dates, current status, descriptions, technologies and project links |

Contact email does **not** change Supabase Auth or the student's login email.
Profile/questionnaire views read the same existing records. Education details not
represented by entry columns belong in the education description; project tools
and links belong in project descriptions. All remain editable in existing editors.

Work authorization, sponsorship, relocation, availability, desired pay, preferences,
academic year, enrollment and voluntary demographic disclosures are never inferred.
No applications are submitted. Missing facts remain unanswered. The old entry model
uses `is_current=false` when unspecified; this is not evidence of a known end date
and the review presents an unstated status as blank.

Existing answers are unchecked by default. Replacing one needs a separate approval.
Saving compares the reviewed old value with the current database value; a changed
answer aborts the whole transaction. Declined answers are protected. Imported entry
fingerprints, owner-scoped import links and compatible-date matching prevent
repeat imports from duplicating the same experience. Existing matching entries
and later manual edits are preserved, rather than overwritten. Ambiguous matches
are skipped. Materially different job titles/employer names can still need human
deduplication in review; no probabilistic entity merger is used.

`resume_answer_sources` records AI-reviewed versus student-edited values. The UI
only labels a source while the current value still matches its reviewed value.

## Database change (manual installation only)

`supabase/migrations/0007_resume_prefill.sql` adds nullable `profiles.contact_email`
and three tables: private suggestions/consent/attempt ledger (`resume_parse_jobs`),
reviewed answer sources (`resume_answer_sources`), and backend-only entry dedup
links (`resume_entry_links`). All have RLS enabled and explicit restricted grants.
It adds a backend-only claim RPC, a private fingerprint helper and an authenticated
owner-checked reviewed-save RPC. No existing internship functions or RLS policies
are replaced. There are no automatic imports, schedules or data updates on install.
Apply it once as a migration; it is not a repeatable production seed script.

Suggestion results are available for review for 7 days. Raw resume text is never
stored in the parser tables or logs. Expired draft payloads are cleared
opportunistically on later parse claims, not by a newly enabled scheduled job;
this is not a promise of deletion at exactly seven days. Accepted profile answers
and their provenance remain until edited/deleted through account data management.
Deleting a resume preserves the attempt ledger (with a null resume ID), preventing
file deletion from resetting cost limits. Account deletion cascades the private rows.
Supabase's automatic backups may retain prior data under your project's policy.

## Limits and cost

The database enforces 3 processing attempts per user per rolling 24 hours, at
least 30 seconds between attempts, one active parse per user and 100 new attempts
globally per rolling 24 hours. Claims are transaction-locked across workers.
Failed attempts count. Completed matching files can reuse an unexpired cached
result at no new model cost. Requests do not automatically retry paid AI calls;
students can retry explicitly within the limits. Lost browser responses poll the
same request ID instead of issuing another paid call. Expired processing leases
become retryable after 3 minutes. Polling and uploaded files do not disappear on
an AI failure.

At the documented rates of $0.75 / million input tokens and $4.50 / million output
tokens, a 2,000-input / 2,000-output-token resume costs about **$0.0105**. A
4,000-input / 4,000-output-token result costs about **$0.021**. These are estimates,
not fixed prices: evidence quotes and long resumes increase output. The output
ceiling alone costs at most $0.045 per call, plus input. Supabase usage is separate;
ordinary use can fit included Edge/Storage quotas, but this does not guarantee
zero hosting cost. Use a dedicated OpenAI project with usage alerts and review
actual spend. No credits or services have been purchased by this task.

Official references, checked November 14, 2026:

- [Model support and pricing](https://developers.openai.com/api/docs/models/gpt-6-luna)
- [Structured outputs and refusal/incomplete handling](https://developers.openai.com/api/docs/guides/structured-outputs)
- [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data): API data is not used for training by default; abuse-monitoring retention may be up to 30 days. `store:false` does not disable those logs.
- [Supabase Edge limits](https://supabase.com/docs/guides/functions/limits): hosted CPU/memory limits still apply. Local Deno success is not a hosted runtime guarantee.
- [Supabase per-function dependencies](https://supabase.com/docs/guides/functions/dependencies)
- [Supabase secrets](https://supabase.com/docs/guides/functions/secrets)
- [Supabase authorization headers](https://supabase.com/docs/guides/functions/auth-headers)

## Test locally

Use Node 24+ (the extraction library requires it) and `npm ci`. These commands do
not load production credentials or contact Supabase / OpenAI:

```sh
npm run resumes:test
npm run resumes:check
npm run resumes:test:edge
npx tsc --noEmit
npm run lint
NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true npm run build
node scripts/check-export.mjs
```

Tests generate synthetic real PDF and DOCX files; external AI and HTTP database
clients are mocked. A separate PGlite PostgreSQL test applies migrations 0001–0007
in memory, with synthetic users, bookmarks and 21 Stripe-like listings. It exercises
real extraction → validated mock model output → editable review → actual SQL save
twice, ownership/storage policies, quotas, rollback, stale review, preservation and
deduplication. Deno also runs real extraction without network/process permissions.
None of this demonstrates live model accuracy or a deployed Supabase Edge function.

The completed local verification passed **37 Node tests plus 1 Deno extraction
test**, the Edge Function type check, TypeScript, ESLint (zero errors; one existing
warning in an unrelated browser-use example), the Next.js production build with
the feature enabled, and the static-export/Tailwind check. The existing internship
suite passed 134 tests, with its separate real-network pilot skipped.

## Activate safely, one step at a time

1. **Use Applyra Test first.** Make/verify a current production backup before later
   production installation. In the isolated Test SQL Editor with migrations
   0001–0006 installed, run **only** `0007_resume_prefill.sql` and then
   `0011_resume_prefill_review_again.sql` (it replaces only `apply_resume_prefill`), then the read-only
   `supabase/review/resume_prefill_verify.sql`. Confirm all three RLS flags are true,
   anon access is false and student insert/update/claim permissions are false.
   Counts and the existing private bucket must match your pre-installation checks.
   Do not use `supabase db push` blindly: this workspace contains historical migrations.

2. **Configure Test backend secrets.** Create an OpenAI API project/key and set a
   small usage budget/alerts. In that Test Supabase project's Edge Functions →
   Secrets, add `OPENAI_API_KEY`, `RESUME_PARSING_ENABLED=true` and
   `RESUME_ALLOWED_ORIGINS=http://localhost:3100` (the TEST website started by
   `node scripts/supabase-test/dev-test-frontend.mjs`; port 3000 is the MAIN-connected website and must
   not be allowed by Test), and `OPENAI_MODEL=gpt-6-luna`. Supabase supplies
   `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to hosted
   Edge Functions. Never put AI/service-role keys in `NEXT_PUBLIC_*` or paste them
   into chat/commands. For local serving, put backend secrets in a Git-ignored
   `.env.resume.local`, with permissions `chmod 600 .env.resume.local`; never commit it.

3. **Deploy only the Test function when approved.** If needed, install the Supabase
   CLI using its official installation instructions and sign in with `supabase login`.
   Replace `YOUR_TEST_PROJECT_REF` with the Test project's reference:

   ```sh
   supabase functions deploy resume-prefill --project-ref YOUR_TEST_PROJECT_REF --no-verify-jwt
   ```

   The function's pinned `deno.json` and lockfile accompany its code. Do not remove
   the explicit in-function `auth.getUser` check. `--no-verify-jwt` disables the
   gateway's legacy-key check, **not** the implemented user authentication.

4. **Test the UI against Test.** In a separate local frontend environment, use
   Test's existing public Supabase URL/anon key and set
   `NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true` in `.env.frontend-test.local`, then start
   `node scripts/supabase-test/dev-test-frontend.mjs` (http://localhost:3100). Do not overwrite
   your production connection settings accidentally. Sign in with a synthetic
   Test student, upload a synthetic PDF, check the consent box, extract, edit and
   review. Verify no answers change before Save. Verify existing answers are
   unchecked, explicit replacements work and manual/declined answers remain.
   Repeat with DOCX and a replacement resume; no duplicate experience should
   appear. Test another Test account cannot view the first account's files/jobs/
   provenance. Test sign-out, reload, mobile width, unavailable AI and manual fallback.
   This first live synthetic model/runtime pilot is still required before rollout.

5. **After Test succeeds, obtain production migration/backend/frontend approval.**
   Save baseline record counts and your usual Stripe ID/application-link fingerprints.
   Back up production, apply the reviewed 0007 once, rerun verification and compare
   those baselines. Configure the same backend secrets in Main with production
   origins (`https://applyra-8a15d.web.app,https://applyra-8a15d.firebaseapp.com`,
   plus any actual custom domain). Deploy the same function with Main's project
   reference only after approval. Keep the frontend flag off until backend checks pass.

6. **Enable the frontend and publish only after approval.** Set the frontend flag
   to true in the build environment, use Main's existing public Supabase settings,
   then run:

   ```sh
   NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true npm run build
   node scripts/check-export.mjs
   firebase deploy --only hosting --project applyra-8a15d
   ```

   These are activation instructions, **not commands executed by this task**.
   The last command publishes the whole current frontend build, including any
   existing workspace redesign; review that build before approval. No internship
   workflow changes or schedules are required.

To disable parsing, set backend `RESUME_PARSING_ENABLED=false`. To restore the
previous manual onboarding UI, rebuild without the public feature flag and publish
only when approved. Leave additive tables/columns in place; do not drop student
data as a rollback. Existing accepted profile answers remain editable.

## Files for this feature

New: `supabase/migrations/0007_resume_prefill.sql`,
`supabase/review/resume_prefill_verify.sql`,
`supabase/functions/_shared/resume-contract.ts`,
`supabase/functions/resume-prefill/{index,handler,model,extract,extract_test}.ts`,
that function's `deno.json`/`deno.lock`,
`src/lib/{resume-prefill,resume-review}.ts`,
`src/components/resume/{resume-workspace,resume-review,answer-sources}.tsx`,
`src/components/onboarding/resume-first-onboarding.tsx`,
`scripts/tests/resume-{fixtures,ui-harness}.mjs`,
`scripts/tests/resume-{parser,database,handler,review,storage}.test.mjs`, and this guide.

Updated: `package.json`/lock (test-only extraction/Deno dependencies and commands),
`tsconfig.json` (separate Edge type check), `src/lib/{profile,profile-draft,resumes}.ts`,
`src/components/app/resume-manager.tsx`,
`src/components/onboarding/onboarding-flow.tsx`,
`src/components/profile/{profile-overview,questionnaire-editor,section-summary}.tsx`,
`src/components/profile/sections/personal-section.tsx`,
`src/components/ui/notice.tsx` (informational tone),
`src/app/(onboarding)/onboarding/page.tsx`,
`src/app/(app)/dashboard/resume/page.tsx`.
The existing `scripts/tests/onboarding-resume.test.mjs` harness now supplies an
empty environment to its VM; its original eight behavior assertions remain intact.

## Reviewing saved suggestions again, education and cost logging (2026-11-16)

- **Review again (migration 0011).** Processing the same resume within 7 days reopens the stored suggestions
  instead of paying for a new extraction. Before 0011 the database silently ignored every save for such a job
  while the page said "Saved 0 reviewed answers…". With 0011 the job can be reviewed again: answers that
  already match are labelled *Already in your profile* and are not sent; every other save still needs the
  expected-value check and explicit replacement approval, declined answers stay protected and entries are
  deduplicated. A repeated save is a harmless no-op. If a backend without 0011 ignores a save, the page now
  shows an error saying nothing changed. Save messages state exactly what was saved, and "Nothing new was
  saved" when nothing changed; Save is disabled when nothing is selected.
- **Education.** For a single unambiguous school (the only education entry, or the only one marked
  expected/current), school, degree level, major and graduation year/month are suggested for the matching profile
  answers. Values are taken only from the stated education line and pass the same verbatim-evidence check;
  unstated details stay blank. "Expected 2028" can no longer be saved as "not current".
- **Cost logging.** Each model response logs one JSON line `{"event":"openai_usage","model",
  "input_tokens","cached_input_tokens","output_tokens","reasoning_tokens","estimated_usd"}` in the Edge Function
  logs. It is built only from numeric usage fields, so résumé text, output, names, emails and IDs never appear.
  The estimate uses the standard prices in `_shared/openai-model.ts`; OpenAI's Usage page remains the bill.
- **Onboarding.** With Fill from Resume enabled, onboarding cannot finish until every required answer that the
  resume did not supply is answered (declinable eligibility questions count once declined). Experience,
  the summary and voluntary self-identification remain optional.
