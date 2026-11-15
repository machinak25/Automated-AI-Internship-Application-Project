# Internship discovery — Phase 1

For the new persistent employer-discovery, automatic-publishing and unattended
worker system, use [the automated pipeline guide](automated-internship-pipeline.md).
The commands below describe the legacy, manually selected-board importer. Its
workflow now has **no active schedule**. Do not run legacy and pipeline writers
concurrently or assume legacy `accessReviewed` is a source-wide publication grant.

This feature uses Firebase **static Hosting** for `/internships`, Supabase for
public listings/private bookmarks, and separate Node scripts for imports. There
are no Next.js API routes, server actions, paid API dependencies, AI matches, or
automatic applications. Job details use `/internships?job=UUID`, so new listings
do not require rebuilding the website. Complete onboarding still works exactly
as before; discovery itself can be browsed without an account.

## 1. Create the database tables (manual)

Run the existing migrations in numeric order, then run:

`supabase/migrations/0003_internship_discovery.sql`

**Before any importer writes**, also run:

`supabase/migrations/0004_importer_safety.sql`

0004 replaces the unsafe legacy refresh protocol. It adds only backend count
metadata and the guarded refresh function; applying it does not update listings,
student data, or bookmarks. It has not been executed by this task. The updated
importer fails closed against the older function instead of falling back.

In Supabase, open **SQL Editor → New snippet**, paste the entire file, and run
it. This is an explicit action for the project owner: neither the website,
importer, tests, nor GitHub workflow runs migrations. Use a separate Supabase
test project to verify the policies before running this on production.

The new migration adds:

- `internships`: only active **and** approved rows are readable by anonymous or
  signed-in visitors. Browsers cannot insert, update, approve, or delete listings.
- `saved_internships`: a student can read, insert, or delete only their own
  bookmarks. New bookmarks must reference an active approved listing. Students
  can still remove an old bookmark after its listing closes.
- `internship_import_boards`: backend-only refresh metadata.
- `refresh_internship_board`: service-role-only function. After migration 0004,
  ordinary writes only upsert. Explicit guarded reconciliation may deactivate
  missing listings. Checks, upserts, and any permitted deactivation are one
  transaction. A database exception rolls it back. A network timeout can leave
  the final commit outcome unknown: inspect metadata before retrying. An older
  concurrent run cannot replace a newer completed refresh.

No existing student tables, resumes, questionnaire answers, or auth policies
are modified. The SQL file can be rerun. A new listing starts unapproved; a
change to its public content resets approval. Identical reimports preserve it.

## 2. Review permitted use before enabling an employer

Publicly accessible JSON does **not** establish permission to store or republish
other employers' content. Before enabling each board, review the provider's
applicable terms **and** the employer's rules/permission for aggregation,
commercial display, description storage, attribution, refresh frequency,
retention, and removal requests. Keep a record of that review outside the feed.
If permission is unclear, leave the board disabled and request clarification.

| Provider | Documented public listings interface | Items to review |
| --- | --- | --- |
| Greenhouse | [Job Board API](https://developers.greenhouse.io/job-board.html): public GET requests, intended for company careers pages. | Cross-employer aggregation/republication is not a blanket license in these API docs. Review applicable [Greenhouse terms](https://www.greenhouse.com/master-subscription-agreement) and employer permission; customer agreements may not govern an unaffiliated aggregator. |
| Lever | [Postings API](https://github.com/lever/postings-api): published jobs, with global and EU endpoints. | Review [Lever terms](https://www.lever.co/legal/terms-of-service) and employer content rights. The documentation repository's code license does not license employer job content. |
| Ashby | [Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api): published organization postings. | Respect `isListed: false` (never displayed/imported here). Review applicable [Ashby terms](https://www.ashbyhq.com/resources/terms) and employer permission for storage and third-party display. |

All example boards are disabled. `accessReviewed: true` is a record of **your**
completed review; the script cannot determine contractual permission for you.
Only public GET endpoints are used. No ATS login, application submission,
private API, HTML scraping, CAPTCHA bypass, or applicant data collection occurs.
The importer identifies itself and honors rate-limit responses. Actual permitted
polling frequency should follow the provider/employer agreement, even if lower
than the example daily schedule.

## 3. Configure the first employer boards

Open `config/internship-boards.json`. Replace each placeholder with an employer
you have reviewed, or add more entries with the same shape:

```json
{
  "provider": "lever",
  "boardId": "EMPLOYER_SITE_SLUG",
  "company": "Employer's actual displayed name",
  "region": "global",
  "enabled": true,
  "accessReviewed": true
}
```

Find the ID in the employer's own published careers link:

- Greenhouse: `https://job-boards.greenhouse.io/BOARD_ID` (older links may use
  `boards.greenhouse.io`). Use the board token, not an individual job ID.
- Lever: `https://jobs.lever.co/SITE_ID`. For `jobs.eu.lever.co`, set
  `"region": "eu"`. The default region is `global`.
- Ashby: `https://jobs.ashbyhq.com/BOARD_ID`.

`company` comes from this configuration; it is not guessed from the board slug.
Only slug characters (letters, digits, `_`, `-`) are accepted. API hosts are
fixed in code, so configuration cannot make the importer fetch arbitrary URLs.

## 4. Preview an import without changing the database

Use Node.js **22.9 or newer** and run commands from the Applyra project folder:

```sh
npm run internships:import -- --provider greenhouse --board YOUR_BOARD_ID
npm run internships:import -- --provider lever --board YOUR_SITE_ID
npm run internships:import -- --provider ashby --board YOUR_BOARD_ID
```

These are dry runs by default: they fetch a reviewed, enabled board, report the
published/matching counts, and never connect to Supabase. Use `--config PATH`
for another configuration file, or `--help` for command options. With no provider
filter, all enabled boards are processed independently. A failed board does not
prevent other boards from running, but the command exits with a failure status.

## 5. Store an import (only when you are ready)

Create `.env.importers.local` at the project root using your editor:

```dotenv
SUPABASE_URL=https://YOUR_TEST_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_BACKEND_ONLY_KEY
```

Use a test project first. The file is already ignored by `.gitignore`. Never
commit it, put the key in a `NEXT_PUBLIC_` variable, import the scripts into
`src/`, paste it into a public issue, or use it in Firebase's browser bundle.
The scripts never load `.env.local` and do not print keys or raw response data.
Only the file at the **repository root** is loaded by the npm command. A file
named `supabase/.env.importers.local` is ignored by Git but **not loaded**. Node
gives already-exported environment variables precedence over the file, so check
your shell/CI environment points to the intended project before writing.
Backend URLs must be a hosted HTTPS `PROJECT.supabase.co` origin without a path,
query, or credentials. Self-hosted/custom API domains are intentionally rejected
until separately reviewed. The backend client blocks unexpected endpoints and
redirects; its key goes only to that project's refresh RPC, never to ATS feeds.

After the migration is installed and the dry run looks correct, this command
**writes data** to the Supabase project named in that file:

```sh
npm run internships:import -- --provider greenhouse --board YOUR_BOARD_ID --write
```

Run with `--provider lever` or `--provider ashby` for the other importers.
Without `--write`, no database writes are possible. An importer never approves
listings, runs migrations, changes schema, or deploys the website.

`--write` is **upsert-only**: it adds/updates verified matches and reports
`wouldDeactivate`, but never deactivates absent rows. The first controlled write
should target one board, as in the command above, without reconciliation flags.
New or changed public content still requires approval, so existing approved
content may be unapproved when its details change.

Later, to reconcile removals, review the missing postings in the employer's feed
and Supabase first. Then use an explicit exact count for one board:

```sh
npm run internships:import -- --provider greenhouse --board YOUR_BOARD_ID --write --reconcile --expected-removals 1
```

The SQL function rejects a different removal count, any removal exceeding 25%
of the currently active board rows, or a source-total drop exceeding 25% from
its prior recorded total. Empty feeds and zero internship matches are always
rejected, even with reconciliation flags. There is no empty-board bypass.
For a board with fewer than four active rows, even one removal may hit the
25% limit; investigate and arrange a separately reviewed admin change rather
than weakening the safeguard. These checks cannot prove an upstream server
hasn't silently omitted a small number of postings. Upsert-only mode is the
safest choice before a removal review.

## 6. Review and approve the imported rows

In Supabase's Table Editor, open `internships`, filter by `provider` and
`board_id`, and review titles, descriptions, links, attribution, and permitted
use. Set `is_approved` to `true` only for rows you want to publish. They must
also have `is_active = true` to appear on the website.

Importing alone will therefore leave the public page empty. This is expected.
Approval changes database data and must be performed manually by an authorized
owner/admin. The service role or SQL Editor may administer listings; there is
deliberately no browser-based admin page in Phase 1.

## 7. Optional scheduled imports using GitHub Actions

`.github/workflows/import-internships.yml` is now manual only. Nothing has been
enabled or run remotely. The new pipeline guide replaces daily activation below.

1. Commit the reviewed code when ready (this task does not commit or merge).
2. In GitHub, create an environment called `internship-imports`. Add environment
   secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Prefer a test project
   first. Restrict the environment to trusted branches; optionally require a
   reviewer for imports that write data.
3. Under **Actions → Import internships → Run workflow**, leave **Write to
   Supabase** unchecked for a preview. Check it only when you intend to write.
4. For unattended imports, follow the new pipeline guide. The legacy file no
   longer contains a cron trigger; setting `INTERNSHIP_IMPORTS_ENABLED` alone
   does not schedule anything.

Repository owners must deliberately enable this; the workflow has no default
access to a service key, and schedules do not run until the file is on the
default branch. A failed refresh preserves that board's prior rows. Successful
other boards may still commit their own independent transactions.
GitHub Actions uses your plan's included minutes; check that quota before
enabling a schedule on a private repository.
Scheduled and manual workflow writes are upsert-only; the workflow never
supplies reconciliation flags. Closed jobs can remain active until an operator
reviews and explicitly reconciles that board.

## Data normalization and refresh behavior

- Match explicit internship/co-op/student role titles or documented employment
  commitment/type. A full-time engineer mentioning interns in its description
  is not included. No AI eligibility or compatibility scores are generated.
- Categories are a simple title/department heuristic, shown as inferred in the
  UI; they are not employer-certified classifications. Adjust `categoryFor` if
  reviewing real data shows gaps. New-grad full-time roles are out of scope.
- Unknown location, work arrangement, publication date, and deadline remain
  null. A city is not evidence of on-site work. Lever's undocumented dates are
  not inferred; Ashby has no documented deadline. Greenhouse's documented
  detail endpoint supplies publication/deadline fields when provided.
- Newest uses the source publication date when supplied, otherwise Applyra's
  first-seen date (labeled **Added**). Refreshes do not make old jobs look new.
  Deadline sorting places unknown deadlines last. Deadline displays use UTC.
- Descriptions are converted to text, and React displays them as text. Source
  HTML is never injected into the page. Only public HTTPS links without embedded
  credentials are accepted. Apply links open the source URL, not an automated
  submission flow. No raw source payload is stored.
- Deduplication is `(provider, external_id)`. Ashby's ID is read from its
  documented `jobUrl`; it is not generated from the title. Unexpected URL shape
  fails the board refresh. Cross-board ID collisions fail rather than overwrite.
- Greenhouse validates the full returned count and fetches matching job details.
  Ashby validates the complete jobs array and visibility flags. Lever reads all
  pages twice and requires stable posting ID sets before accepting the snapshot.
  Duplicate IDs, malformed responses, timeouts, and pagination safety limits fail
  closed. Public APIs cannot guarantee a snapshot of a board changing in real
  time; these guards reduce that risk, and a failed run should be retried later.
- HTTP 429/5xx responses use bounded retries, honoring `Retry-After`. A requested
  delay over a minute stops that board for a later run. 401/403/404 do not trigger
  a removal pass. Even a structurally valid HTTP 200 empty board or a nonempty
  board with zero matched internships is rejected. Normal writes never remove
  anything; explicit reconciliation is subject to the protections above.
  Previously saved bookmarks are not deleted when jobs close.
- Successful refreshes update `last_verified_at`. Failed refreshes retain the
  previous timestamp and data; monitor failed scheduled runs. Active means last
  seen published, not a guarantee that a job is still accepting applications.
  The UI exposes the last-check date; verify deadlines on the employer's site.

## 8. Test the feature

```sh
npm run internships:test
npx tsc --noEmit --incremental false
npm run lint
npm run build
npm run dev
```

The automated tests are offline: provider fixtures and fake database calls only.
They test pagination, rate limits, invalid data, missing fields, hidden Ashby
jobs, unsafe links, and failure handling. They never contact production or run
SQL. A production build should create `out/internships.html`; query-string job
links all share that static page. Firebase's existing `cleanUrls` serves it.

Before trusting database-side protections in production, manually run
`supabase/tests/importer_safety.sql` **only in a disposable test project** after
applying 0003 and 0004 there. It exercises the real function with synthetic
listing fixtures and rolls the transaction back. It covers empty/incomplete
payload rejection, upsert-only behavior, count drops, removal limits, exact
count confirmation, and browser-role execution denial. It is not automatically
run and has not been executed during the importer review. The Node suite does
not prove a deployed SQL function is installed or functioning.

After applying the migration and importing/approving test data in a test project:

1. Open `http://localhost:3000/internships` logged out. Check search, location,
   category, work arrangement, both sorts, pagination, and an empty search.
2. Open a job, follow **Apply on Employer Site**, and confirm the destination.
   Reload its `?job=...` URL directly; it should fetch the same details.
3. Sign in as student A. Save a listing, reload, use **Saved only**, then unsave
   it and reload. Verify the bookmarks persist and disappear as expected.
4. Sign out, then sign in as student B. B must not see A's saved rows. In browser
   developer tools, use B's authenticated Supabase client to explicitly query
   `saved_internships` filtered by A's `user_id`; expect zero rows. Also attempt
   inserting A's user ID (must fail) and deleting A's rows (must affect no rows).
   Never share session tokens. This isolation test requires real test accounts;
   the offline suite cannot prove deployed RLS policies have been installed.
5. With an anonymous/student client, attempt an internship insert/update/delete
   and calling `refresh_internship_board`; all must be denied. Pending/inactive
   internship reads must return zero rows, even with a direct ID filter.
6. With an admin in the test project's Table Editor, deactivate or unapprove a
   saved listing. It must vanish from public/saved results, while A's saved row
   remains private. Direct details should say it is no longer available.
7. Disable the network or use a test project without migration 0003 to check
   error/setup states. Restore the connection and click **Try again**.
8. At narrow mobile widths, check filters, cards, details, save controls, and
   keyboard focus. Also retest signup, email verification, onboarding,
   questionnaire, profile saving, password reset, and logout as a regression
   check. This feature does not modify those implementations.

No live imports, database writes, migrations, or deployment are part of the
implementation verification. Browser layout and deployed policy checks remain
manual until a browser and a separate test Supabase project are available.
