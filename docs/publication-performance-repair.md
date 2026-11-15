# Applyra public internship feed repair

**COMPLETED: installed in Applyra Test and production after explicit owner approval.**
The repair restored the original **1,191 opportunities** at that stage. The owner subsequently authorized the remaining employer activation, completed with **1,833 visible opportunities and 2,000 verified boards**. Imports and publication are now enabled. See [the current activation report](internship-scale-2000.md).

The historical procedure and measurements below describe only the public-access function repair. No frontend deployment or new SQL was needed for the subsequent batch activation.

## Root cause confirmed

The browser's discovery query requests an exact count plus 18 listing rows.
Every candidate listing is checked by the SELECT RLS policy, which invokes
`public.pipeline_can_publish(provider, board_id)` for pipeline-managed rows.
The installed migration-0006 function repeatedly loads the same effective policy
and validates it three times per listing. Its case-sensitive board predicate
cannot fully use the existing `(provider, lower(board_id))` index.

Read-only production EXPLAIN confirmed:

- Original predicate: **sequential scan**, estimated planner cost 0.00–77.81.
- Corrected predicate: **index scan using employer_board_identity**, estimated
  planner cost 0.28–2.50; the original case-sensitive check remains as a filter.

Those cost figures are planner units, not milliseconds. Production's original
function-body MD5 was independently read as `ed1771880d823364a4df1169d8b0490b`.
The hosted anonymous role has a three-second statement timeout.

## What changed and what was tested

`supabase/review/publication_lookup_optimization.sql` changes one existing function:

1. Use the existing index while retaining exact board-ID case matching.
2. Materialize the effective policy once per lookup.
3. Validate the common status/evidence/reviewer/expiry once, and require the same
   strict JSON boolean values for store and API access. Strings such as `"true"`,
   missing/null flags, expired grants and malformed expiry values remain denied.

No RLS policy, function privilege, table grant, account, profile, bookmark,
listing ID, application URL, source permission or employer configuration changes.
No new numbered migration is required. The original migrations remain unchanged.

The rollback-only benchmark uses **2,500 clearly synthetic internship records on
2,000 synthetic boards** in the existing isolated Test project. It never claims
these fixtures are real jobs. Its temporary tables have RLS enabled and private
privileges. All fixture/control/function changes are rolled back.

**Independently witnessed in real Applyra Test:** 29 passed, zero failed.

| Hosted Test query | Time |
| --- | ---: |
| Original exact count | 2,800.38 ms |
| Revised exact count | 854.45 ms |
| First page | 6.91 ms |
| Page beyond record 2,000 | 862.50 ms |
| Keyword search | 853.23 ms |
| Authenticated deadline page | 884.08 ms |

The revised queries were executed under an enforced three-second limit. Security
checks covered denied API/storage/publication permission, expired/pending/malformed
grants, blocked/disabled boards, unapproved/inactive/expired listings, private
registry access, pause behavior, unchanged grants/RLS and unchanged student data,
listing IDs and application links.

The revised function was first installed in **Applyra Test** before the approved production installation. An independent
follow-up query confirmed fingerprint `4bfc0e581b52fee9c64497b24fe2810d`, the
original 8 Test records and 12 Test boards, and both pauses still enabled.
Evidence: `reports/publication-performance/hosted-test-2500.json`.

The whole offline importer suite passed 134 tests, zero failed, with one optional
network test skipped. Targeted ESLint passed. Additional tests exercise the exact
production transaction on 1,191 local fixture records and prove the rollback-only
benchmark leaves its original data, function and pauses unchanged.

## Executed production procedure and recovery reference

The production dashboard was accessible. The owner explicitly approved the
checksum-locked repair and conditional feed restoration. The read-only preflight
confirmed 1,191 listings, 21 Stripe rows, 4 accounts, 2 profiles, 1 bookmark,
both pauses enabled and the expected original function fingerprint.

The executed production transaction is:

`supabase/review/publication_lookup_production.sql`

It refuses a Test project, unexpected row counts, an unexpected function, the
wrong function owner or an unpaused pipeline. It snapshots all listing/student/
source/board values and security definitions. It computes the original function's
exact eligible IDs, installs the repair, and tests the actual anonymous exact-count
and page query, every authorized ID/application link, and authenticated visibility.
All validation uses the real production rows.

To test the hot RLS path without publishing anything externally, the transaction
temporarily changes its **own uncommitted view** of the publication pause. Other
connections continue seeing the committed pause. It restores both pauses before
commit, compares every snapshot and rolls back on any error or timeout. The only
committed change is the existing function's body.

1. Obtain owner approval for this specific production SQL transaction. Confirm
   its checksum with `reports/publication-performance/SHA256SUMS` and retain the
   original definition in `supabase/review/publication_lookup_rollback.sql`.
2. In the **MAIN Applyra project**, run the complete production transaction as
   the existing function owner (`postgres`). Expect `dataAndSecurityPreserved:
   true`, `bothPausesRemainEnabled: true`, the new MD5, and matching public row
   counts. Save the result. Do not select a larger timeout for the public tests.
3. Independently run `supabase/review/publication_lookup_verify.sql`, compare the
   saved read-only integrity baseline and confirm both pauses are still enabled.
4. Only after that verification succeeds, with approval to restore the existing
   feed, release **publication only**:

   ```sh
   npm run internships:pipeline -- resume --write --publishing --reason "Hosted and production publication lookup repair verified; restore existing eligible feed only" --report reports/publication-performance/publication-release.json
   ```

   **Do not resume imports, configure any employer batch, or change schedules.**
5. Independently query the live Firebase site's anonymous API: exact count,
   first page, pagination beyond 1,000, search and employer application links.
   Expect the existing eligible feed, no HTTP 500/57014, unchanged Stripe checksum
   and student counts. Confirm imports remain paused. Only then report the live
   feed restored.

If verification fails, leave both pauses on. The atomic installer rolls itself
back on failure. If an already-committed repair needs reversal, the original
function is in `supabase/review/publication_lookup_rollback.sql`; that recovery
also requires owner approval and both pauses enabled. It never restores/deletes
listing or student data.

To repeat the hosted rollback test in **Applyra Test only**, run the exact SQL in
`supabase/tests/publication_lookup_performance.sql`. It refuses production. To
install the tested function in Test while preserving its committed pauses, use
`supabase/tests/publication_lookup_test_install.sql`.

## Final independent verification

The approved production transaction returned 1,191 eligible rows in 443.551 ms
for the anonymous exact-count-and-page query, 436.493 ms for authenticated count,
and 439.095 ms for the complete authorized ID/application-link comparison. Its
full row snapshots and security-definition comparisons passed. Both pauses were
retained at commit. A separate production query confirmed the new fingerprint,
all 1,191 rows, Stripe 21, accounts 4, profiles 2, bookmark 1 and RLS still enabled.

Only then was publication released through the existing backend RPC, as approved.
Importing was not resumed. Independent anonymous HTTP checks using the real
website's public bundle credentials confirmed:

- 1,191 eligible rows: Greenhouse 727, Lever 268 and Ashby 196.
- First page, deep pagination, keyword search and deadline sorting succeeded.
- Observed HTTP timings were 641 ms, 981 ms, 832 ms and 994 ms respectively.
  These include network overhead and are observations, not a latency guarantee.
- Every listing ID, external identity, source URL and application link matched
  the preserved metadata baseline. All 21 original Stripe rows remain visible.
- The rendered website showed 1,191 opportunities, page 1 of 67, and the existing
  saved Stripe bookmark. No timeout/error state was present.

The read-only status at completion of the repair confirmed importsPaused=true, publishingPaused=false,
1,191 visible rows, 690 existing enabled/verified boards and 431 safety-disabled
queued boards. No employer expansion or new import ran during this repair.

Evidence: `reports/publication-performance/production-installation.json`,
`live-public-feed.json`, `final-status.json` and `final-summary.json`.
**No remaining action is required to restore the live feed.** Refresh the
internships page to see the results. The owner subsequently authorized batch
activation, now completed with 2,000 verified boards and 1,833 live opportunities;
see [the current activation report](internship-scale-2000.md).

The production function fingerprint intentionally supersedes the original 0006
lookup fingerprint. Do not reinstall migration 0006 to verify this repair: that
would restore the old function and pause controls. Use the repair manifest and
verification SQL above. The original migration files were not rewritten.
