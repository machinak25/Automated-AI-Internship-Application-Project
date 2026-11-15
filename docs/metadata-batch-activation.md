# Activate the existing pipeline as a metadata-only batch

The existing metadata-only pipeline has been activated in production. Migrations
0001–0006 are sufficient. **Do not reinstall 0006.** No new migration, database
permission, paid dependency, dashboard or hosting service was added.

## Production activation: owner-approved batch

The owner subsequently stated, "I have permisson for everything, do it." The
three ATS policies now record that assertion explicitly as owner-attested
authorization, not independently verified provider agreements. Their expiry is
an internal 90-day re-review deadline, not a claimed contract expiry.

The production batch registered and verified all 122 boards in two bounded runs,
with zero conflicts, failures or closures. It stored **361 new metadata-only
listings: 324 internships and 37 co-ops** (Greenhouse 197, Lever 108, Ashby 56).
There are 39 boards with student opportunities; 83 verified boards had no
matching roles. The 13-check pre-publication report passed: zero duplicate
identities, zero stored descriptions, valid HTTPS outbound links, Stripe's 21
active/approved rows byte-for-byte unchanged by checksum, and profile/bookmark
counts unchanged at 2 and 1. See Git-ignored
`reports/production-batch-verification.json`.

The owner separately approved storing the existing Supabase credentials as
encrypted GitHub Actions secrets. The `internship-imports` environment has been
created with a main-branch-only deployment policy, and both required secrets are
configured. Values were not printed or committed. Cloud opt-in variables were enabled only after the reviewed workflow passed its
cloud tests. No new SQL was applied.

Publication was enabled only after all checks passed. A read using the public
credentials shipped by the live Firebase website confirmed **382 visible rows**:
361 new listings plus Stripe’s original 21. The pipeline commit `f99c5e2` was
pushed to the private repository’s `main` branch after the owner explicitly
approved that exact push and hourly activation. Both GitHub-hosted status and bounded-worker runs passed. Recurring imports and
publication are enabled. The workflow runs hourly at minute 23 UTC and refreshes
boards when due (currently every 24 hours). Cloud worker run:
https://github.com/machinak25/applyra/actions/runs/43348041228

The first cloud worker run correctly found no boards due immediately after the
initial import. No laptop process is required for future scheduled checks.
Final verification: `reports/production-activation-complete.json`.

The earlier checkpoint below is retained as history; its pending-authorization
and zero-board counts describe the state BEFORE this activation.

## Earlier activation checkpoint: November 12, 2026

Production was checked read-only with the real backend CLI: seven sources,
zero companies/boards/authorized boards, 21 visible internships, and both pauses
true. A separate read-only check confirmed Stripe has 21 active, approved,
non-pipeline-managed rows and 21 unique external IDs. The full-row checksum is
saved in `reports/production-stripe-before-batch.json`; pipeline status is in
`reports/production-activation-status-before.json`. These are pre-import checks,
not proof that a production batch has run.

The pinned directory licence SHA-256 was verified and its explicit CC BY 4.0
metadata permission recorded honestly, with attribution and a 90-day review
expiry. All three ATS job-metadata reviews remain **pending with no evidence**.
A real read-only directory preview returned three sources, 122 candidates and
zero unresolved entries. **No production configuration/import/publication was
performed**, because no job-metadata collection group is authorized yet.

The existing hourly cron is now prepared in the **local workflow only**, with
the batch config as the default. No commit, push, GitHub settings change or cloud
schedule activation has been performed. Repository: `machinak25/applyra`.
GitHub environment/secrets/variable settings have not been independently checked.

The current owner instruction already authorizes a bounded production import
for sources with an established collection basis, and publication only after
the affected rows and publication basis are verified. Another generic import
approval is not needed. The missing input is an actual metadata-use review for
at least one provider/group, not another migration or code feature.

## What was actually tested

On November 12, 2026 (01:00 UTC November 13), the three existing importers fetched
real public data, twice, and the existing worker registered/imported it into an
isolated in-memory PostgreSQL database running the unchanged migrations 0003–0006:

| Company | ATS | Board ID | Actual internships on each run |
| --- | --- | --- | ---: |
| Astranis | Greenhouse | `astranis` | 47 |
| Palantir Technologies | Lever | `palantir` | 49 |
| Venti Technologies | Ashby | `goventi` | 17 |
| Total | | | **113** |

The second run discovered zero additional boards, refreshed 113 original rows,
retained their database IDs, advanced verification timestamps, and created zero
duplicate identities. The first run withheld all 113 while publication was
paused. Releasing publication made them readable to local anon/authenticated
roles. There were zero stored descriptions. Synthetic fixtures for 21 Stripe
listings and student data were preserved. These were **local visibility tests
under synthetic test grants**, not production publication or actual permission
grants. No production account or database credentials were used.

Details and actual titles/application URLs:
`reports/metadata-batch-public-pilot.json` (Git-ignored).

Reproduce offline tests: `npm run internships:test`. Reproduce the optional live
public GET/local-database test (no Supabase access):

```sh
APPLYRA_PUBLIC_BATCH_PILOT=1 node --test scripts/internships/tests/batch-public.test.mjs
```

Final local checks: **122 offline tests passed, zero failed**; the opt-in public
pilot is skipped in the offline suite and passed separately. TypeScript and
ESLint passed. `npm run build` hit this environment's Turbopack local-port
restriction; `npm run build -- --webpack` succeeded and exported all 18 static
pages, including internships, login, profile, onboarding and nested dashboard
routes. The default build script was not changed to work around that restriction.
All migration SQL remains byte-identical to the pre-0006 checksum manifest.
That historical manifest is retained; its worker-file checksums intentionally
no longer match the metadata-only worker changes in this work.

## What is ready for the batch

`npm run internships:batch` prepares `config/internship-pipeline.batch.json` from
the existing pinned CSV and saved verification checkpoint. Current selection:
**122 boards: 53 Greenhouse, 27 Lever, 42 Ashby**. From 132 verified boards it holds
back seven official-name mismatches, one unverified lowercase identity and both
ambiguous Hive boards. Stripe is excluded. The configuration contains no
per-employer policy overrides.

Eight selected names matched provider-reported names. The other 114 names are
attributed to the directory; their boards were API-verified but their company
identities were not independently confirmed by the provider. This limitation is
recorded in `reports/internship-batch-preparation.json`. The 122-board selection
uses saved public API checks; **only the three pilot boards were freshly fetched
twice in this work**. The directory is pinned to its reviewed commit, so it is
not represented as a continuously expanding source of new companies.

Job-metadata collection/publication remains **disabled/pending**. The current
generated sources are enabled for directory discovery only, with `autoOnboard`
false and job API/storage/publication false. Directory discovery and metadata
listing use have separate permissions. Once reviewed in bulk, the existing SQL
automatically registers/enables boards and approves eligible listings through
source-policy inheritance. Unknown/unreviewed grants remain disabled or
discovery-only. Existing explicit board policies and takedown blocks survive;
they are never overwritten by this batch configuration.

## Exact production activation sequence — owner approval required

### 1. Establish the minimum collection basis for the ATS groups

Edit `config/internship-metadata-permissions.json`. Only the directory-metadata
licence has been confirmed. The three ATS policies still grant nothing.

The `directory` entry already records the verified pinned CC BY 4.0 licence.
Keep its scope `discovery_only` and job API/store/publish false. This approval
covers company/board metadata only. The evidence, reviewer, expiry, pinned
licence and provenance are saved; it is not an employer-listing permission grant.

For each `providers.greenhouse`, `.lever`, `.ashby`, record the actual applicable
terms/basis for recurring API access and storing factual job metadata across
the selected group. The minimum for a private, publication-paused import is
`status: "approved"`, `apiAccess: true`, `store: true`, a real `evidence` reference,
actual `reviewedBy`, and future `expiresAt`. **`publish` may remain false.** Set
`publish: true` only where public metadata/link display is separately cleared.
Keep `contentMode: "metadata_only"`,
`coverage: "verified_directory"`, `scope: "all_records"`, `discover: false`.
List any excluded board IDs in that provider's `excludeBoards` array. Approval
must cover the selected batch: a contract for one employer cannot authorize an
entire provider. `coverage: "verified_directory"` means the reviewed basis also
covers this class of future verified directory boards, subject to exclusions and
expiry; do not use it for permission limited to a fixed set of employers. If
there is no adequate basis for a provider/group, leave that
review pending; the other reviewed groups can still operate.

This is **three group reviews, not 122 employer configuration edits or individual
internship approvals**. Metadata-only use does not require a full-description
reuse grant, but it must still comply with applicable access/site terms. The API
documentation describes public reads and careers-page integrations; it does not
by itself establish an unrestricted cross-employer aggregation licence:

- Greenhouse: https://docs.greenhouse.io/job-board.html
- Lever: https://github.com/lever/postings-api
- Ashby: https://developers.ashbyhq.com/docs/public-job-posting-api

A reviewed applicable public-terms basis, an applicable agreement or an actual
provider/employer confirmation can be evidence. Separate written permission from
each employer is not imposed automatically. The basis must actually cover the
chosen use and group, polling, storage, attribution and restrictions; customer
terms may not apply to an unaffiliated aggregator. Unknown is not approved.
Do not fill evidence with a placeholder or treat owner acceptance alone as proof
that a third party granted rights.

Then run locally (no database writes):

```sh
npm run internships:batch
node scripts/internships/pipeline.mjs validate-config --config config/internship-pipeline.batch.json
node scripts/internships/pipeline.mjs preview --config config/internship-pipeline.batch.json --source-limit 3
```

Expected after valid directory/all-three listing reviews: 122 selected boards,
three enabled, automatic-onboarding sources, and 122 directory candidates. The
CLI verifies pinned CSV/checkpoint hashes, deduplicates and excludes stale checks
(older than 14 days by default), identity conflicts and permission exclusions.
With the current directory-only approval and pending ATS reviews, preview returns
122 directory candidates, but `autoOnboard` and listing capabilities remain false.
That is a directory preview, **not an authorized job import**.
If checks become stale, use the existing read-only directory verification tool
to refresh the checkpoint, then rerun preparation. Limits and dates are not
overridden silently. Preparation is repeatable as further boards are verified;
it does not grant permissions or configure Supabase itself.

### 2. Make the reviewed code available to the cloud worker and verify production

Only after permission to push this work, include the changed worker, adapters,
validation, tests, permissions and batch config in the reviewed GitHub version.
Old worker copies must be stopped: metadata stripping is enforced by the updated
trusted backend worker, not a new database content constraint. The legacy Stripe
importer remains separate and its behavior was not changed.

Use the existing GitHub environment `internship-imports` and its backend-only
`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` secrets. Never commit their values.
Local npm pipeline commands use the root `.env.importers.local`; verify privately
that it targets MAIN, not the test project. No secret values were inspected here.

```sh
npm run internships:pipeline -- status
```

Expected starting state: both pauses true; original 21 published Stripe rows;
seven disabled discovery sources. Confirm in Table Editor that no unexpected
enabled/authorized boards exist. All importers are backend scripts; the Firebase
static website reads Supabase and requires no running Next.js server.

### 3. Configure the whole batch once and import with publication paused

Once collection evidence is established (the current owner instruction already
authorizes this bounded import), keep publishing paused and run:

```sh
npm run internships:pipeline -- configure --write --config config/internship-pipeline.batch.json
npm run internships:pipeline -- resume --imports --write --reason "Approved metadata-only employer batch"
npm run internships:pipeline -- run --write --source-limit 3 --board-limit 100
npm run internships:pipeline -- run --write --source-limit 3 --board-limit 100
npm run internships:pipeline -- pause --imports --write --reason "Initial batch collected; review before release"
npm run internships:pipeline -- status
```

The existing wrapper still requires imports to be resumed for discovery. The
first run can register all 122 board identities, but only cleared collection
groups are enabled and claimable (at most 100 due boards). Pending groups remain
disabled. If all groups are cleared, the second normally processes the remaining
22; already checked boards are not due until their next interval. API failures/backoffs may change these counts;
check `failedBoards`, `failedSources` and run summaries. A verified board with no
student roles produces no listings and is handled safely.

Three new provider sources are added, so expect ten total sources if the original
seven remain. Those seven remain disabled. New source policies automatically
onboard their allowlisted boards without individual overrides. Publications are
still hidden globally. Check metadata, employer links, counts, expired or
excluded listings and Stripe/student preservation before releasing. **Run the
pause command even if an import command fails.** For an unknown write outcome,
inspect stored run/board state instead of blindly retrying.

Before publication, use these **read-only SELECTs** in SQL Editor, plus the
Table Editor to inspect affected titles, locations and original employer links:

```sql
select provider, board_id, count(*) as listings,
       count(*) filter (where is_active) as active,
       count(*) filter (where is_approved) as approved,
       count(*) filter (where managed_by_pipeline) as pipeline_managed
from public.internships
group by provider, board_id order by provider, board_id;

select provider, board_id, external_id, count(*)
from public.internships
group by provider, board_id, external_id having count(*) > 1;

select count(*) as pipeline_rows_with_descriptions
from public.internships where managed_by_pipeline and description <> '';
```

Expected: Stripe remains 21 total/active/approved, with zero pipeline-managed
rows; duplicate query returns zero rows; description count is zero. Recheck
Stripe's full-row checksum against the saved pre-import baseline as well as
counts/flags before claiming preservation. Inspect run failures and sampled
employer links, not just totals. The production import and post-import comparison
have **not** yet been performed.

### 4. Release the reviewed listings and resume ongoing imports

Only after the affected listings pass verification and at least one source's
public metadata/link use is cleared:

```sh
npm run internships:pipeline -- resume --publishing --write --reason "Reviewed metadata-only batch approved for public display"
npm run internships:pipeline -- resume --imports --write --reason "Approved recurring metadata-only updates"
npm run internships:pipeline -- status
```

For groups whose `publish` grant was already true during the paused import,
no second publication import or per-row approval edits are needed. If collection
was approved with `publish: false`, the imported rows have `is_approved: false`.
After actual publication clearance, update that group's review, rerun
`npm run internships:batch`, configure the batch again, then let the existing
worker refresh those boards when due (normally within 24 hours). Only that
authorized refresh can approve the rows. Do not manually flip `is_approved` or
bypass the due queue. A global resume alone does not approve such rows. The global
publication switch affects all eligible pipeline-managed rows, so inspect for
unexpected existing ones before release. Stripe's legacy rows remain unaffected.
Check `/internships` searches, details, employer links and signed-in bookmarks.
The existing description fallback sends students to the original posting.
No frontend deployment is required to see newly imported database rows.

### 5. Enable the existing cloud schedule only after owner approval

The local `.github/workflows/automated-internships.yml` already contains
`schedule: - cron: '23 * * * *'` and selects the batch config by default.
After owner approval to commit/push the reviewed pipeline changes to the GitHub
default branch, set repository variable `APPLYRA_PIPELINE_ENABLED=true`
and `APPLYRA_PIPELINE_PAUSED=false` to activate cloud imports. First confirm the
`internship-imports` environment has the two required backend secrets and its
trusted-branch/reviewer settings permit the default branch. These GitHub settings
are unverified here; no connector or `gh` CLI session is available. For this repo:

- Environment settings: https://github.com/machinak25/applyra/settings/environments
- Repository variables: https://github.com/machinak25/applyra/settings/variables/actions
- Run/monitor workflow: https://github.com/machinak25/applyra/actions/workflows/automated-internships.yml

Before pushing, explicitly keep `APPLYRA_PIPELINE_ENABLED=false` or
`APPLYRA_PIPELINE_PAUSED=true` until the verified batch is ready. No schedule or
repository setting has been changed remotely by this work.
The workflow uses the already registered database sources; it does not need
the local verification checkpoint or your laptop. Manual `configure` now offers
`config/internship-pipeline.batch.json` in its existing dropdown.

Hourly runs claim due authorized boards in bounded batches, reuse paced requests,
retries and complete-snapshot/removal safeguards, and upload count-only reports
and status summaries. Watch `authorizedBoards`, `verifiedBoards`,
`activePublishedInternships`, `failedBoards`, and `latestRun.summary` in the
existing status command/Actions summaries. Permission expiry hides managed
listings; renew the group review and reconfigure the batch before it expires.

The scheduling test now checks the opt-in/write/pause gates and reviewed hourly
cadence rather than permanently forbidding any cron after owner activation.
The hourly cron has been prepared **locally**, not pushed/activated in GitHub.
The independent directory-verification and legacy-import schedules remain
commented out.

## Limits that remain real

- Publication permission for the three groups is still pending, not invented.
  Company identity is directory-attributed where provider metadata cannot confirm it.
- Lever/Ashby public responses include descriptions; they are received transiently
  but discarded before normalization/storage/RPC/audit/logging. Greenhouse metadata
  mode avoids the full-detail endpoints. No summaries or description-derived pay
  or requirements are synthesized.
- Production and cloud operation are not tested/activated yet. A public API run
  plus isolated PostgreSQL is strong local evidence, not a hosted Supabase test.
- Existing snapshot guards deliberately hold suspicious reductions/zero-match
  removals. Some closures require the existing operator-confirmed path; fully
  unattended deletion is not claimed.
- This verified pool is not evidence that 40,000 internships exist. More permitted
  boards, countries and timely data are needed. The current preparer selects up
  to 1,000 boards/provider per batch, and the worker up to 100 due boards/run.
  Measure API throughput, Actions minutes and Supabase capacity before increasing
  cadence/volume. No 40,000-listing capacity or inventory claim has been tested.
