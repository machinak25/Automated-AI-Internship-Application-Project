# Real 50-company ATS directory pilot

This was a read-only test against real public Greenhouse, Lever and Ashby APIs, completed **2026-11-12 07:56 UTC** (November 11 in California). It did not connect to Supabase or publish anything.

| Provider | Companies tested | Working boards | Internship/co-op matches |
|---|---:|---:|---:|
| Greenhouse | 17 | 17 | 170 |
| Lever | 17 | 12 | 98 |
| Ashby | 16 | 14 | 30 |
| Total | 50 | 43 | 298 |

The 298 matches comprise **264 internships and 34 co-ops**. No additional student-only roles were found. There were 11,191 published jobs in the 43 working snapshots and no duplicate provider/posting IDs across boards. Counts will change when employers update their boards.

Read [all 50 company results and all 298 opportunity titles/application links](../reports/ats-directory-pilot.md). The [machine-readable report](../reports/ats-directory-pilot.json) includes source IDs, timestamps, counts and failure reasons. Reports are local and Git-ignored; they are not a production write payload. Unit-test fixtures are synthetic and separate from these real reports.

Three directory entries returned HTTP 404: Anyscale (`lever/anyscale`), Mistral AI (`lever/mistral`), and Saronic (`lever/saronic`). Four returned empty snapshots: Wealthsimple, Reliable Robotics, Vercel and Airtable. These seven are excluded from the prepared boards. Empty responses do not prove an employer has closed all its jobs. Failed-board vacancy counts are unknown.

Anduril's initial response exceeded the existing size limit. Its retry succeeded after switching the Greenhouse list call to the documented lightweight endpoint; matching roles still get their full job details. The limit was preserved. The initial report and previous attempt are retained locally for audit.

## Source, license and limits

Directory: [LastRound AI ATS company directory](https://github.com/fyrosofttech/lastroundai-hiring-data/tree/2816bfadd65b7bbec23701dd036bcc7496c729db/ats-directory), pinned to commit `2816bfadd65b7bbec23701dd036bcc7496c729db`.

Credit: LastRound AI, [Salary Transparency Study 2026](https://lastroundai.com/blog/salary-transparency-study-2026). The [repository license](https://github.com/fyrosofttech/lastroundai-hiring-data/blob/2816bfadd65b7bbec23701dd036bcc7496c729db/LICENSE) is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), allowing reuse with attribution. Changes here: selected 50 companies, normalized field names/board URLs, and added live verification metadata. No endorsement is implied.

The CSV has `ats_vendor,company_name,board_slug,last_crawled` columns: 9,935 rows (4,966 Greenhouse, 2,113 Lever, 2,856 Ashby). Source crawl dates are July–August 2026, so live verification matters. The dataset does not include listing descriptions or establish employer republication rights. Its 31 dotted identifiers are unsupported by our current importer/SQL validation and were not selected; no identifier restrictions were weakened.

Selection is a fixed technology/AI/hardware/robotics pilot, not a random sample. All 50 were selected from actual CSV rows before fetching jobs; failures were not replaced, and Stripe was excluded. The directory names are preserved, including their original capitalization. See [the selection](../config/internship-directory-pilot.json).

The existing internship classifier uses explicit internship/co-op/student role signals. The report includes complete published API snapshots for successful boards and removes known elapsed structured deadlines; unknown deadlines are not invented. A published posting can still be stale or have additional eligibility requirements. The totals are classifier matches, not a guarantee that every employer is still accepting applications.

## What was prepared

Existing provider importers, normalization, retries, rate-limit handling and snapshot safeguards are reused. Public requests were serialized and spaced at least 1.2 seconds apart. No authenticated requests were needed.

- `reports/ats-directory-pilot.feed.json`: 43 verified identities in the existing pipeline feed format, with provenance and attribution.
- `reports/ats-directory-pilot.boards.json`: legacy importer-compatible board configuration, all disabled and access-unreviewed.
- `reports/ats-directory-pilot.source-config.json`: pinned CSV discovery adapter with a 43-board allowlist. Disabled, discovery-only and pending authorization.
- `reports/ats-directory-pilot.board-policies.json`: existing pipeline board overrides. Every board is disabled with pending permissions.

The directory adapter maps its CSV into the existing discovery pipeline. It does not crawl employer websites or guess board names. Its policy validation prevents directory permission from becoming permission to store/publish employer listings. The `discover --write` command registers source metadata without collecting or refreshing internship records. It is a database-writing command and was **not run** in this pilot.

`config/internship-boards.json` and `config/internship-pipeline.json` were not changed by this pilot. No migration, frontend feature, Supabase credential or schedule was added.

## Steps to get these listings onto Applyra

The commands below describe future operator actions. The database-writing steps have **not** been executed. Start in a separate Supabase test project; production changes still need your approval.

1. **Review the results and publication permission.** Open the report and check employer application links. Keep the LastRound AI attribution wherever its directory data is reused. Review each employer/provider's applicable storage and republication terms, or obtain permission. A public API and this directory license alone do not authorize publishing every employer's descriptions. One verified board-level permission can cover its future eligible listings; you do not need to approve each internship individually.

2. **Check database readiness.** Back up production before any future migration. Confirm which migrations are installed. This pipeline needs the existing `0003_internship_discovery.sql`, `0004_importer_safety.sql`, and `0005_automated_internship_pipeline.sql` in order. Test missing migrations in the separate test project first. This pilot did not install any of them or verify production's migration state.

3. **Check the prepared files locally.** These commands do not load importer credentials or access Supabase:

   ```sh
   cd /Users/karthikmachina/Desktop/applyra
   node scripts/internships/pipeline.mjs preview --feed reports/ats-directory-pilot.feed.json
   node scripts/internships/pipeline.mjs validate-config --config reports/ats-directory-pilot.source-config.json
   node scripts/internships/pipeline.mjs validate-config --config reports/ats-directory-pilot.board-policies.json
   ```

   Expect 43 feed candidates, zero unresolved, and no permissions granted. Config validation checks structure; it does not grant rights.

4. **Register only the company/board metadata in the test database.** Privately configure the existing root `.env.importers.local` for that test project, using `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. It is Git-ignored and backend-only. Do not put these values in `NEXT_PUBLIC_*`, frontend files, reports, chat, or shell commands.

   In the generated **source-config** JSON, set the source `enabled` to `true`. Set its policy `status` to `approved` and `discover` to `true`, and record real license evidence, your name in `reviewedBy`, and an appropriate future ISO `expiresAt` date. Keep `scope: "discovery_only"`, `autoOnboard: false`, and `apiAccess`, `store`, `publish` all `false`. Then validate again before these metadata writes:

   ```sh
   npm run internships:pipeline -- configure --config reports/ats-directory-pilot.source-config.json --write
   npm run internships:pipeline -- discover --write --source-limit 1
   npm run internships:pipeline -- status
   ```

   In an otherwise empty test registry this should register 43 disabled boards. Check the discovery log and actual registry before continuing. In a shared registry, limits apply to the next due sources/boards globally, not a named company. Stop for unexpected conflicts or failures. `discover` never claims job boards or imports listings.

5. **Enable only boards with established listing rights.** In the generated **board-policies** JSON, edit only authorized boards: set `enabled: true`, `blocked: false`, and policy `status: "approved"`, `scope: "all_records"`, `apiAccess: true`, `store: true`, `publish: true`. Record actual permission evidence, reviewer and future expiry. The board-level `discover` flag can remain `false`. Leave all other boards disabled/pending. An approved directory discovery policy cannot replace this step.

   Validate that file again, then test one due authorized board:

   ```sh
   npm run internships:pipeline -- configure --config reports/ats-directory-pilot.board-policies.json --write
   npm run internships:pipeline -- run --write --source-limit 1 --board-limit 1
   npm run internships:pipeline -- status
   ```

   The runner selects the next due approved board, not a particular board ID. Use an isolated test registry to control the first board. It re-fetches current jobs; it does not upload this report. Existing SQL safeguards and policy audit decide what is stored/published. Boards with zero matching opportunities remain protected by the existing empty-refresh guard.

6. **Check the test site's `/internships` page**, application links and bookmarks. Inspect `refreshed`, `published`, `withheld`, `failures`, and status counts. Once satisfied, a larger approved test batch can use `--board-limit 50`. Time budgets may leave more boards for the next run; do not interpret a partial batch as full coverage.

7. **Approve the production rollout separately.** After backup, migration review, permission review and the successful test, explicitly authorize the same controlled setup/import against production. Only eligible, active, approved records appear via the existing discovery UI; no new frontend deployment is needed for those database rows. Recheck counts after the first batch. Existing Stripe records are not replaced by a new list; the registry and listing upserts deduplicate records.

8. **Approve scheduling separately when ready.** The existing `.github/workflows/automated-internships.yml` can refresh approved boards without your laptop. Its schedule is still commented out, and nothing was enabled here. After explicit approval, use the existing `internship-imports` GitHub environment/backend secrets and workflow gate described in [the automation guide](automated-internship-pipeline.md). Do not enable the old importer's schedule alongside the pipeline. Once registered and authorized, these boards live in the database registry; a scheduled `run` does not need this ignored report directory. `configure` still reads its chosen local configuration, so do not run the workflow's default empty config expecting it to register this pilot.

## Repeating the read-only pilot

Local source files and pinned provenance are in `reports/ats-directory-source/`. The selection is in `config/internship-directory-pilot.json`. With those files present:

```sh
npm run internships:directory
```

This makes public GET requests and overwrites the local pilot report/prepared files; archive a report first if you need to preserve it. Generated policy files reset to disabled/pending, so keep any later owner-reviewed policy configuration separately. It never loads `.env.importers.local` and has no database-write mode. For an interrupted run, use `-- --resume`. Only an originally selected failed/empty board can be retried with `-- --resume --retry-board provider:boardId`; the previous attempt is retained.

The pinned original CSV and license can be retrieved again from the exact URLs in `reports/ats-directory-source/provenance.json`; preserve that provenance and the source attribution. Newly added employers are not automatically licensed for publication just because they appear in a newer directory snapshot.
