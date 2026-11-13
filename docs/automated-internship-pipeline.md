# Applyra: automatic discovery, importing and publishing

For the current all-three-provider workflow, use
[Metadata-only batch activation](metadata-batch-activation.md). It reuses this
pipeline and migrations 0001–0006. A separately reviewed metadata-use policy per
provider can authorize the verified batch without individual-employer onboarding.
The prepared batch is disabled/pending; production pauses and schedules have not
been changed. [Initial employer registration](initial-employer-registration.md)
documents the earlier conservative eight-name selection, not the current batch
activation instructions.

The first real, read-only company-source experiment is documented in
[Wikidata discovery](wikidata-discovery.md), with actual results and a local feed
handoff. It has not enabled a production discovery source or publication grant.

This is implemented backend code, **not an activated service**. The owner reports
database migrations through 0006 are installed; imports and publication are paused.
The default source configuration is empty, both
workflows have no active cron trigger, and no permission has been assumed for
Stripe or any other employer. Your existing listings and website remain intact.

Once an authorized source is configured and the workflow is activated, you do
not need to run imports or approve each new internship. Source permission renewals,
unexplained feed changes, conflicting identities and safety exceptions still need
an operator. Software cannot establish legal permission on its own.

## Migration 0006 is required by the current worker

As of 2026-11-12 the worker talks only to `internship_pipeline_v2` from
`supabase/migrations/0006_pipeline_operations.sql` (revision 2, after an
independent review). It delegates to the 0005 function, so every 0005 safeguard
still applies. Until 0006 is applied, `run`, `discover`, `configure`, `bootstrap`
and the control commands stop with a clear message. `status` still works and
reports `migration0006: false`.

0006 adds:

- **Two pause switches, both installed ON.** If the control row is missing, both
  count as on (fail closed).
  - **Imports:** paused imports block automatic claims, ingestion and refresh
    *inside the database*, including workers that already hold a lease.
    Administrative configuration/bookkeeping and explicit held-listing closure
    remain separate operations. A worker that hits a pause gives
    its lease back without a failure and stops.
  - **Publishing:** paused publishing hides every pipeline-managed listing at once,
    without changing approval flags. Turning publishing on is a separate, confirmed
    action (`resume --publishing`). Resuming imports never turns it on.
  - Manually approved listings such as Stripe are unaffected by either switch.
- **One entry point.** The service role can no longer call the 0005 function or
  the 0004 `refresh_internship_board` directly.
- **A separate manual importer.** `npm run internships:import` now uses
  `manual_refresh_internship_board`, which keeps all 0004 rules but **refuses any
  board the pipeline manages** (enabled, or carrying pipeline-managed listings).
  It is a separate admin tool and is not governed by the pipeline pause.
- **Strict leases.** Every leased write needs a non-null run ID and a matching,
  unexpired lease.
- **Zero-match verification.** A board whose complete feed has jobs but no student
  roles is recorded as *verified*, not failed. It never changes listings and is
  never used as evidence for automatic closure. If the job total collapsed (fell
  more than 25% from its baseline), the check is recorded as an error
  (`source_count_collapsed`) instead.
- **Reduced feeds.** On the normal refresh path, a feed with no baseline yet, or
  one whose job total or student-role count fell more than 25%, can still update
  listings. It cannot add, mature or act on missing-listing evidence.
- **`close-held`**: an operator-confirmed closure for listings left on a board that
  keeps verifying with zero student roles. It needs all of the following:
  - at least 3 reliable zero-match checks, at least 20 hours apart, spanning 48+ hours;
  - the latest check within 36 hours;
  - no failure, collapse or student roles since the streak began;
  - none of the listings seen in a feed since the streak began;
  - the exact count.

  It only touches pipeline-managed rows.
- **Richer `status`**, plus a read-only admin page at `/dashboard/pipeline` for
  accounts listed in `pipeline_admins`.

Scheduled runs now exit with an error only for systemic problems: an unknown
database outcome, or more than half of the attempted work failing. Individual
unavailable boards are recorded in the database and shown in the run summary.
See [overnight progress](overnight-internship-progress.md) for the activation order.

## What happens automatically

```mermaid
flowchart LR
  A[Authorized recurring company feed] --> B[Extract actual ATS identifiers]
  B --> C[Deduplicate employers and boards]
  C --> D{Source permission covers these employers?}
  D -->|Yes: API and storage| E[Claim due boards and fetch complete ATS snapshots]
  D -->|Unknown| Q[Private source review queue]
  E --> F[Normalize internships with existing importers]
  F --> G[Migration 0004 safety checks]
  G --> H{Republication authorized?}
  H -->|Yes| I[Publish eligible internships with audit evidence]
  H -->|No| J[Store authorized data unpublished]
  I --> K[Existing Firebase discovery page]
```

The registry, due times, errors, leases, run history and publication decisions live
in Supabase, not on your laptop or in an ever-growing hardcoded company list.
GitHub Actions runs the Node worker. Firebase still serves only static frontend
files. Students cannot access the registry or backend credentials.

## Available discovery adapters and their limits

| Adapter | What it can discover | Limits |
| --- | --- | --- |
| `json_feed` | New companies appearing in a recurring authorized multi-company dataset/API, including explicit ATS IDs | Expects Applyra's envelope below. A vendor returning a different schema needs a small adapter or a permitted conversion. This is not an integration with an unnamed commercial dataset. |
| `csv_feed` | A recurring authorized CSV directory hosted at a reviewed HTTPS URL | Required headers are `company,careerUrl`; optional `provider,boardId,region,country`. The feed owner must update its content. |
| `sitemap` | ATS URLs in an authorized employer sitemap and same-origin sitemap indexes | Requires the employer name in source config; does not guess names from URL slugs. At most 20 XML files and 5,000 records per source poll. No gzip, XML entities, namespaced `loc` variants or JavaScript execution. |
| `employer_page` | Explicit ATS hyperlinks/iframes on a reviewed employer career page | Requires the employer name and robots/terms review. Does not crawl arbitrary outgoing links or discover an unknown custom site's name. A page rendered entirely by JavaScript needs a permitted feed instead. |
| `bootstrap` command | Actual employer/board identifiers already present in your database | One-time transition only. Registers boards **disabled and unreviewed**, without changing existing listings. It is not a continuous discovery source. |

The pinned LastRound AI directory is available for company/board metadata under
CC BY 4.0. That licence is separate from employer listing use. Greenhouse, Lever
and Ashby document listing endpoints for a known board, not an unrestricted
global company directory. Public API access alone does not establish permission
for every aggregation use:

- [Greenhouse Job Board API](https://docs.greenhouse.io/job-board)
- [Lever Postings API](https://github.com/lever/postings-api)
- [Ashby public Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)

Company names/URLs, factual listing metadata and outbound links are distinct from
full employer descriptions. The automatic worker now stores facts and links with
an empty description. The batch adapter requires a separate provider/group
metadata-use review before it can automatically enable/import/publish employers;
the directory licence alone can only populate the review queue.

No search-engine scraping, prohibited job-board scraping, slug brute forcing,
login bypass or scraping behind access controls is implemented. No external
dataset is treated as a grant of employer publication rights.

Discovery HTTP uses public HTTPS, pinned public IPv4 DNS, no redirects, 2 MB body
limits and bounded retries. IPv6-only sources and query-string API credentials
are unsupported. Robots handling is deliberately conservative: an applicable
review plus a robots file without any nonempty `Disallow` or `Crawl-delay` is
required for HTML/sitemaps; otherwise use a separately authorized feed. Even a
permissive robots file does not grant republication permission.

## Authorization: once per scope, not once per internship

`config/internship-pipeline.json` contains source endpoints and reviewed policies.
It contains **no secrets**. Example shape (replace placeholders with real,
authorized information; do not approve this example):

```json
{
  "version": 1,
  "sources": [{
    "id": "your-licensed-directory",
    "kind": "json_feed",
    "url": "https://YOUR_FEED_HOST/directory/companies.json",
    "enabled": false,
    "autoOnboard": false,
    "intervalHours": 24,
    "boardIntervalHours": 24,
    "policy": {
      "status": "pending",
      "scope": "discovery_only",
      "discover": false,
      "apiAccess": false,
      "store": false,
      "publish": false,
      "evidence": "Reference to your actual license or permission record",
      "reviewedBy": "Your reviewer",
      "expiresAt": "REPLACE_WITH_AN_ACTUAL_ISO_EXPIRY"
    }
  }],
  "boards": []
}
```

For a source whose reviewed basis **actually covers every returned employer, including
future additions**, set `scope: "all_records"`, the authorized capabilities to
`true`, `status: "approved"`, a real future ISO expiry, `enabled: true` and
`autoOnboard: true`. Confirm attribution, metadata collection and display,
retention, polling frequency, territorial limitations and takedown obligations.
The current UI shows employer attribution and links; sources requiring additional
license notices, different retention or geographic display restrictions need
that work before granting `publish`. Do not enable a source with conditions the
current implementation cannot meet.

The `all_records` setting is a **reviewed listing-authorization scope**, not a heuristic or
permission claim accepted from a feed. It permits automatic onboarding of new
covered employers. For the directory batch, the separate `directoryPolicy` and
metadata-only `listingPolicy` must both validate before this effective scope is
allowed; a directory licence alone never qualifies.
Permissions have an expiry; renewal is a source-level action.

For a discovery-only directory, leave `scope: "discovery_only"`. Its employers
remain in the private `employer_boards` queue. If a particular employer later
grants permission, add an override in `boards` with its actual `provider`,
`boardId`, `enabled: true`, `blocked: false`, and a complete reviewed `policy`.
An explicit `blocked: true` is a takedown/stop switch. Source configuration updates
enable previously discovered inherited boards when a real source-wide grant is
established; no per-listing approval is needed.

Removing a source from the config does **not** revoke the database record. Set
`enabled: false` or its policy to `rejected`, then run `configure --write`.
Disabling/revoking a source immediately hides its inherited pipeline-managed
publications through RLS; an explicit independent board grant can still apply.
Legacy manually approved listings remain under their existing approval rules.

### Feed formats

JSON pages must have this structure; `next` must be present, either `null` or a
relative/same-origin URL under the reviewed directory path:

```json
{
  "version": 1,
  "companies": [
    {
      "company": "ACTUAL_EMPLOYER_NAME",
      "careerUrl": "ACTUAL_CAREER_URL_FROM_YOUR_AUTHORIZED_SOURCE",
      "country": "US"
    }
  ],
  "next": null
}
```

Optional explicit `provider` and `boardId` must come from your source. Conflicts
with a recognizable URL reject the source batch. `region: "eu"` is supported for
Lever; other providers use their existing global public endpoint. Country is
optional and never guessed. Names/locations are not translated or US-filtered.

Known hosted URLs yield their actual board tokens. A custom employer URL alone
does not reveal its ATS; provide its explicit authorized identifier, use the
employer-page adapter, or leave it unresolved. The worker does not guess IDs.
Company deduplication uses normalized case/whitespace names; board deduplication
uses provider + case-folded ID. Conflicting company/Lever-region identities are
not overwritten. Homonyms, renames and corporate aliases may need human review.
API validation proves that a board responds with a valid complete feed; it does
not independently prove corporate ownership, or authenticate a license supplied
by a directory. The reviewed source must be trustworthy for those facts.

### Optional licensed-feed credentials

For a Bearer-authenticated feed, set `bearerEnv: "APPLYRA_FEED_PRIMARY_TOKEN"` in
that source and store the actual token only in the root `.env.importers.local`
or the GitHub environment secret with that name. Dedicated token names must match
`APPLYRA_FEED_*_TOKEN`. The workflow maps the primary token; add explicit secret
mappings if you configure more. Tokens go only to that reviewed discovery origin,
never ATS APIs. Redirects are refused. Credentials in URLs are not supported.

## Activate safely, one step at a time

These are instructions for your later approval. **Do not start at production.**

1. Back up production and verify the backup separately. Create a disposable
   Supabase test project. Do not copy real student data into the test project.
2. In that test project's SQL Editor, manually apply migrations in order through
   `0004_importer_safety.sql`, then
   `0005_automated_internship_pipeline.sql`. Production needs 0004 before 0005 if
   0004 is still pending. The scripts/workflows never execute SQL migrations.
3. Put the **test project's** backend `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` in the repository-root `.env.importers.local` using
   your editor. Do not use `NEXT_PUBLIC_` names, commit the file, or paste values
   into command arguments. Files under `supabase/` are not loaded. Existing shell
   environment variables take precedence; verify the target privately.
4. Obtain a genuine permitted discovery feed and record its reviewed policy in
   `config/internship-pipeline.json`. Start with one source and a small dataset.
   An empty config is valid but discovers zero employers.
5. Check the config and preview discovery. These commands do not connect to the
   database; preview does read the authorized source:

   ```sh
   npm run internships:pipeline -- validate-config
   npm run internships:pipeline -- preview
   ```

6. When satisfied, install the source configuration into the **test** database,
   then run a small controlled pipeline batch. These commands write:

   ```sh
   npm run internships:pipeline -- configure --write
   npm run internships:pipeline -- run --write --source-limit 1 --board-limit 2
   npm run internships:pipeline -- status
   ```

   `configure` is a one-time/change-of-policy operation. `run` is the same worker
   GitHub will execute later; you do not need to run it manually forever.
7. Check the source, board and audit tables in the test project's Table Editor.
   With a test frontend pointing to that project, confirm authorized listings
   appear without manual approval, unknown sources stay hidden, save/unsave works,
   application links work, and existing account flows work. Test source revocation,
   then restore the test grant. The offline suite does not prove your deployed
   project's RLS or production permissions.
8. After approving the test results and backup, manually apply 0004/0005 to
   production as needed. Set production backend credentials privately. Repeat
   config/preview and a **small** production batch before increasing limits.
   No frontend deploy is required for newly published internships to appear.
9. To carry forward existing employers such as Stripe without retyping names/IDs:

   ```sh
   npm run internships:pipeline -- bootstrap --write
   ```

   This reads actual existing listings and registers employers disabled. It does
   not change those listings or their IDs/bookmarks. Add a genuine board-level
   policy for Stripe in `boards`, run `configure --write`, and let the worker
   verify it. Existing `accessReviewed: true` is not silently treated as a new
   republication license. Do not run legacy and automated writers concurrently.
10. When ready, commit/push the reviewed code yourself. In GitHub, create the
    `internship-imports` environment, restrict trusted branches, and add backend
    secrets there. Test **Automated internship pipeline → Run workflow** first
    with mode `preview`, then `configure`/`run` with the write checkbox. Configure
    permissions only from trusted branches; changing this config is privileged.
11. **Only with your explicit approval**, uncomment the two `schedule` lines in
    `.github/workflows/automated-internships.yml` and set the repository variable
    `APPLYRA_PIPELINE_ENABLED=true`. This prepares an hourly bounded run; each
    source/board still follows its own allowed interval. Do not add the old
    workflow's schedule. Leave off per-run environment approval gates if you want
    unattended operation; protect policy changes through branch review instead.

The laptop can be off after activation. GitHub runs from your default branch,
with its own secrets and the persistent Supabase queue. Scheduled runs can be
delayed/dropped; they are not an exact-time scheduler. See
[GitHub scheduled-event behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

## Safety and what may still need attention

- Existing importers, normalization, pagination checks and migration 0004 remain
  in use. Backend-only scripts make no changes to auth/profile/resume code or
  the Firebase static-export architecture.
- Only complete, nonempty snapshots with at least one student opportunity can
  write. HTTP errors, timeouts, pagination changes and malformed/empty sources
  never prove that existing jobs closed.
- Missing jobs must be absent in **three complete successful checks**, counted
  at least 20 hours apart with at least 48 hours since first absence. All current
  missing candidates must mature before the wrapper requests exact-count
  reconciliation. The original 25% source-drop/removal guards still apply.
- Boards falling to zero jobs/student matches and large reductions remain held
  for investigation. They are **not** automatically emptied. Stale boards are
  flagged after seven days; failed fetches do not delete listings or bookmarks.
  Some stale listings can remain visible until the source recovers or an operator
  resolves the exception. This is the deliberate tradeoff for avoiding false closures.
- Employer-supplied elapsed deadlines close matched pipeline listings. Unknown
  deadlines are never invented. Policy expiry/revocation hides managed listings
  immediately even if the worker is down, without deleting saved bookmarks.
- Per-board refreshes and their audit records are transactional. Work items have
  leases; due work is ordered and claimed with `SKIP LOCKED`. Source failures are
  isolated and recorded with safe reason codes. Retry backoff can reach seven
  days. ATS requests are serialized at roughly one per second within a worker,
  honor bounded Retry-After, and have per-board time budgets. Agree to suitable
  polling rates before authorizing a source; stricter provider requirements need
  a transport adjustment before activation.
- Very large boards that cannot finish within the five-minute board budget are
  held without writes. They need a measured budget/transport adjustment or worker
  change, rather than weakening completeness checks.
- A database transport error can follow a committed write. The worker records
  an unknown outcome and never immediately retries the write RPC. Inspect run
  history/board state before a manual retry.
- Imported eligible rows have publication/withholding/closure audit records with
  content and policy hashes. Policy snapshots are retained separately. Nonstudent
  roles are counted as excluded rather than storing every full-time job. Repeated
  identical decisions are deduplicated; board refresh events preserve run history.
- A service-role key is highly privileged. HTTP requests are constrained to the
  hosted Supabase project and the two allowed RPC paths; no keys go to the browser.
  This does not turn the underlying service-role key into a least-privilege key.
  Keep it in protected CI environments and rotate it if exposed.
- There is no automatic retention purge, external takedown portal, new ATS adapter,
  commercial data contract, legal determination or dedicated worker deployment
  included. These are actions/infrastructure changes, not silently completed work.

## Monitor the system

```sh
npm run internships:pipeline -- status
```

This is a backend **read-only** count report: companies, sources, boards,
verified/failed/stale boards, failed sources, review queue, currently visible
internships and the latest run. `--report reports/status.json` saves it in a
Git-ignored directory. Never paste credentials into terminal commands.

GitHub uploads count reports for 14 days; enable its workflow-failure notifications.
Supabase stores the durable history. Inspect:

| Table | Use |
| --- | --- |
| `employer_discovery_sources` | Authorization, last successful discovery, errors, next poll |
| `employer_companies` / `employer_boards` | Employer counts, source, region, verification, next poll and review queue |
| `employer_board_provenance` | Which source observed a board, and when |
| `internship_pipeline_runs` / `internship_pipeline_events` | Runs, failures, verification/import counts |
| `internship_publication_audit` / `employer_policy_audit` | Why content was published, withheld or closed, and the underlying policy |
| `internship_missing_observations` | Evidence for missing-listing reconciliation |

Run counters count records processed, not necessarily net new internships. Use
the database totals to measure growth. No alert-delivery service or uptime
guarantee is built; the owner must watch failures, stale work and policy expiry.

## Reaching 100, then 1,000+ employers

Start with 100 **covered** employers and measure real API time and failure rates.
The database uses indexed board identities/due work, and the tests exercise
1,000 synthetic employers and repeat ingestion. This is not a production load
test of 1,000 live ATS feeds.

At 50 boards per hourly invocation the theoretical ceiling is 1,200 board checks
per day before failures, source discovery and time budgets. A Greenhouse board
with many matching jobs needs many detail calls; Lever verifies two paginated
passes. Real throughput may be lower. Choose source/board intervals using measured
runtime and your permission agreements. More companies need broader authorized
source coverage, not just a larger numeric setting.

GitHub Actions is reasonable for a small unattended batch pipeline, subject to
your private-repository minutes/storage quota. Check
[current Actions limits](https://docs.github.com/en/actions/reference/limits).
For 1,000+ employers, frequent refreshes, multiple workers, or reliable processing
latency, move the same worker to a dedicated managed job/worker with a scheduler,
global provider rate limits and alerting. SQL leases support work claiming, but
multiple workers currently each have their own HTTP limiter: do not simply start
many concurrent workers. Measure Supabase database size, audit growth, free-tier
quotas and read/egress costs before increasing volume. No paid infrastructure has
been provisioned by this implementation.

To add an ATS later, add a documented provider adapter and URL detector, update
the provider registry and add a reviewed migration for the database provider
constraints. Add completeness, normalization and failure tests before enabling it.

## Verification

```sh
npm run internships:test
npm run lint
npx tsc --noEmit --incremental false
npm run build
```

The test suite is offline. PGlite is a development-only PostgreSQL dependency;
it applies 0003–0005 to an ephemeral in-memory database, exercises the preexisting
0004 regression SQL, and tests publication, authorization expiry, RLS/bookmark
isolation, missing-job safeguards and bulk deduplication. It does not read importer
credentials, connect to Supabase or run production migrations.
