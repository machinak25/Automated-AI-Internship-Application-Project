# Next 500 employer boards — November 30, 2026

This is an incremental cohort for the existing pipeline, not a replacement for
the registered 2,000 boards. No new migration or frontend deployment is needed.
Preparation and isolated replay testing do not register anything in production.

## Completed results

Fresh public API verification checked 660 directory boards: 544 working, 70
empty/unconfirmed, 45 unavailable/not found, and one invalid response (FWD.us).
After identity checks, conflicts and the batch cap, the final cohort has **500
new boards: 188 Greenhouse, 135 Lever and 177 Ashby**. None overlap the current
2,000 provider/board identities or normalized employer names.

The selected boards yielded **80 internships and three co-ops across 29
employers** from actual public API responses. The other 471 boards have other
published jobs but no current student matches. A board count is not an internship
count; connecting this cohort does not create 500 new internships.

The complete isolated PostgreSQL replay passed: 500 boards registered, metadata
registration repeated with zero additions/conflicts, 83 listings imported while
withheld, and 83 updated on a second pass with the same IDs and zero duplicates.
Publication was tested only in that isolated database. All 2,000 existing board
fixtures, 21 Stripe listing fixtures, synthetic student/profile/bookmark data and
RLS policies were preserved. No descriptions were stored. The existing importer
suite passed 140 tests, failed zero, and skipped its one optional network pilot.
The disabled config validates, disabled preview has zero candidates, and the
collection-only read-only preview returns 500 candidates with zero unresolved.

Production was only read: it remains at **2,000 boards and 2,102 active/approved
listings** at the saved baseline. The existing production importer repair is
still awaiting its reviewed push/activation; 130 boards report errors. This
cohort has not been registered, imported or published in production.

## Selection and permissions

The source is the existing LastRound AI directory pinned at commit
`2816bfadd65b7bbec23701dd036bcc7496c729db`. The CC BY 4.0 directory licence
covers directory metadata; it does not grant rights to employer descriptions.
The existing provider policies record the owner's November 13 permission
attestation, with a February 11, 2027 internal review deadline. This work does
not independently verify those agreements, extend their scope, or change their
evidence. Collection remains metadata-only.

Fresh checks use the existing Greenhouse, Lever and Ashby importers against
public APIs. Verification is paced and checkpointed after every board. Existing
provider/board IDs, existing normalized company names, Stripe, ambiguous names,
official-name mismatches and conflicting posting identities are excluded.
Boards with published jobs but no current student opportunities may be included
so future internships can be discovered. Empty/unavailable boards are held.

The Git-ignored evidence directory is `reports/next-500-2026-11-30/`:

- `production-baseline.json`: read-only employer registry snapshot and counts.
- `production-listing-identities.json`: existing provider/board/posting IDs.
- `state-before.json`: checkpoint backup before fresh checks.
- `snapshots/`: actual normalized public API responses, with descriptions omitted.
- `selected-boards.json` and `review-queue.json`: final selection and exclusions.
- `isolated-end-to-end.json`: final PostgreSQL replay results; explicitly local.
- `collection-only-proposal.json`: scoped collection with publication withheld.
- `activation-proposal.json`: subsequent publication proposal, never auto-applied.

## Safe activation sequence

These are **production writes requiring owner approval**. Do not run them just
to validate this preparation. Verify the backend-only importer environment
privately targets MAIN. Never paste credentials into commands or chat.

1. Finish reviewing and activating the separately prepared importer incident
   repair. Its existing hourly worker still has the old 50-board limit until
   that repair is pushed. Verify current queue health and production controls
   before adding load. Do not change the cron or enable the legacy importer.
2. Validate the disabled cohort locally:

   ```sh
   node scripts/internships/pipeline.mjs validate-config --config config/internship-pipeline.next-500.json
   node scripts/internships/pipeline.mjs preview --config config/internship-pipeline.next-500.json
   ```

   Expected: valid config; disabled preview has zero runnable sources. The
   separate enabled read-only preview must identify exactly 500 candidates,
   zero unresolved entries and no overlap with the live 2,000 boards.
3. After approval, configure the collection-only proposal and register metadata:

   ```sh
   npm run internships:pipeline -- configure --write --config reports/next-500-2026-11-30/collection-only-proposal.json
   npm run internships:pipeline -- discover --write --source-limit 20 --report reports/next-500-2026-11-30/production-registration.json
   npm run internships:pipeline -- status
   ```

   Expected: three new sources and 500 new boards, 2,500 total, zero conflicts;
   registration itself imports zero jobs. Existing source policies remain
   unchanged. New source publication is false, even if global publishing is on.
   Discovery requires imports to be unpaused; do not silently override a pause.
   Source processing uses the existing due queue. The read-only baseline has 15
   enabled sources; with the new three, the limit of 20 can cover all enabled
   sources currently due. Existing sources may also be checked. Verify the
   three new source IDs and all 500 board identities rather than relying only on
   the number of sources processed.
4. Run a bounded collection through the existing due queue, with the new source
   publication permission still false:

   ```sh
   npm run internships:pipeline -- run --write --source-limit 3 --board-limit 100 --batch-count 5 --budget-minutes 20 --report reports/next-500-2026-11-30/production-collection.json
   ```

   This processes up to 500 due boards, potentially including older boards; it
   does not prioritize this cohort or bypass due times. Stop on an unknown
   database outcome and inspect persisted state before any retry. Verify new
   cohort coverage, metadata-only descriptions, valid application links, zero
   duplicate identities, preservation of the original Stripe baseline, and
   unchanged accounts/profiles/bookmarks. Do not claim the cohort is collected
   until those production checks pass.
5. Only after affected records and publication permissions pass review,
   configure `activation-proposal.json`. That policy change alone does not
   approve previously unapproved rows. Their next authorized refresh (normally
   within 24 hours) can approve eligible rows without manually changing jobs.
   Verify the public feed using anon/user credentials afterward. The existing
   cloud worker uses registered database sources, so it needs no new cron or
   per-employer configuration.

Keep all pre-existing pause switches unchanged unless their owner-approved
activation explicitly includes changing them. A global publishing pause affects
existing pipeline listings too; use this cohort's publication permission to
withhold new rows while preserving the current website feed.

## Recovery

Retain the pre-registration registry snapshot and reviewed configurations.
On an unexpected result, pause imports through the existing control command and
preserve reports; do not delete boards/listings, reset safety baselines or replay
unknown writes. Retain the old configuration and the exact new source IDs for
targeted policy rollback. Removing a local file does not unregister a source.
