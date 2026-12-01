# Applyra: 2,000-board activation completed

Owner-authorized production activation completed 2026-11-14T00:12:52.887Z. The public-feed SQL repair was already installed and independently verified before this activation.

| Check | Verified result |
| --- | ---: |
| Connected, enabled and production-verified boards | 2,000 |
| Greenhouse / Lever / Ashby boards | 931 / 457 / 612 |
| Live public opportunities | 1,833 |
| Newly added public opportunities | 642 |
| Previously live listing IDs still visible | 1,191 |
| Employers with current visible opportunities | 391 |
| Original Stripe listings, unchanged full-row checksum | 21 |
| Accounts / profiles / bookmarks | 4 / 2 / 1 |
| Duplicate listing identities / unsafe links / stored pipeline descriptions | 0 / 0 / 0 |
| Failed boards / imports paused / publishing paused | 0 / false / false |

Counts are real production/public API observations, not simulated test fixtures. Opportunities include internships, co-ops and other student roles; the stored type counts are {"internship":1663,"co-op":125,"student":45}. A connected employer board can have no current student roles and still be checked for future postings.

## What ran

The existing protected pipeline configured all 15 prepared metadata sources together from `config/internship-pipeline.scale-2000.json`. This preserved all existing source IDs, all seven disabled discovery sources, and the original enabled employers; re-enabled 431 safety-held boards whose erroneous overrides had already been cleared; and registered the remaining 879 boards. Stripe was excluded from re-registration. No individual policy overrides were introduced.

Imports were resumed using the existing control RPC. 13 bounded local worker runs processed 1,260 boards with shared API pacing, pagination, retries, leases and complete-snapshot safeguards. The existing scheduled cloud worker also processed boards during activation. Every completed local run saved a checkpoint and checked Stripe, student counts, listing IDs, duplicates, links, descriptions and anonymous website queries. No listings were closed by these local runs.

Final anonymous reads used the credentials already shipped in Firebase's public website bundle. All 1,833 public IDs match active approved database rows; all 1,191 earlier public IDs remain visible. Existing application/source link changes: 0. Stripe's full-row SHA-256 stayed `691538849820ae8aeefd0d5047ce4e31dc5ab783ca914186da13ada16e64e5fe`.

## Permissions and automation

Existing metadata-only policies and their internal re-review deadlines were preserved exactly. These policies record the owner's attestation, not independently supplied provider contracts. No permission scope was extended and no full descriptions were stored. Existing source/publishing restrictions and RLS remain enforced by the unchanged pipeline.

The existing GitHub workflow remains enabled, with an hourly cron and a committed limit of 50 boards per run. A scheduled run succeeded during this activation: [cloud run](https://github.com/machinak25/applyra/actions/runs/43529405414). No workflow push, schedule change, deployment, migration or direct SQL was performed for this activation.

**Capacity limitation:** 50 boards per hourly run is nominally 1,200 checks/day, before delays or failures. This does not guarantee daily refreshes of all 2,000 boards. The existing local 100-board capacity patch remains unpushed; no new push authorization was inferred. GitHub scheduled runs can also be delayed.

## Evidence and recovery

Local reports are Git-ignored under `reports/remaining-activation/`: `state.json`, `final-verification.json`, `final-public-verification.json`, `final-registry-verification.json`, `public-employer-counts.json`, and the saved baseline. These include actual employer names, board IDs and opportunity counts. No credentials are printed or committed. The pre-activation guide is retained there as `previous-scale-guide.md` for history.

If a future operational problem occurs, use the existing protected pause control; do not delete boards or listings. Pause imports first while investigating. The completed [public-feed repair](publication-performance-repair.md) remains installed; do not rerun its historical installation wrapper against the changed listing baseline.

## November 30 repair — prepared locally, not activated

Read-only checks confirmed the November 29 7:38 PM Pacific failure was a partial run: 105 listings refreshed, three zero-match source reductions held, and two `refresh` operations mislabeled `database_outcome_unknown`. The later November 30 7:55 AM successful job refreshed 147 listings and reported 2,102 public listings, 2,000 connected boards, 130 failed boards and 1,133 stale boards. **Stale here means not verified for seven days**, not simply due for the daily check. Those figures are snapshots from the workflow, not a claim about the current website count.

The two affected boards were Inversion (`greenhouse:inversionspace`, source total 84 → 52, seven current student roles) and Co-Ops at New York ISO (`greenhouse:nyisocoops`, 7 → 4, four current roles). Read-only calls through the existing importers confirmed both current complete public feeds. Both reductions cross the unchanged 25% source-count guard. The original SQL raises a known `P0001` exception and rolls back that refresh. No production write was replayed to diagnose it.

The prepared worker recognizes **only that exact SQLSTATE/message/action combination** as `source_count_collapsed`. Genuine unknown writes, timeouts, malformed responses and unrelated SQL exceptions still require operator attention, and writes are never retried automatically. Since 0005's board-error allowlist predates this category, the individual board receives its existing `validation_failed` category; the run summary/log preserve the exact source-count hold reason. No SQL or RLS changes are needed. The two feeds remain held: this repair does not lower baselines, invent closure evidence or override the safeguard. Reviewing a legitimate new baseline is a separate operator decision.

The production default branch still has 50 boards per hourly job, nominally 1,200 daily checks at perfect delivery. The prepared workflow reuses the same cron, permission gates, protected environment and concurrency group. It prepares 100-board sequential chunks, up to ten chunks sharing one 20-minute work budget. Manual dispatch defaults to one chunk. A completed chunk is checkpointed before continuing; an empty queue, a pause, an uncertain write/systemic failure or the shared deadline stops catch-up. Request pacing, bounded source retries, leases, publication permissions and metadata-only rules remain unchanged. There is no additional schedule or parallel worker.

The configured maximum is 1,000 boards per delivered job, **not measured production capacity**. The time budget can stop earlier, and a board already in flight can take its bounded request time to finish. Busy jobs can use more GitHub Actions minutes; empty queues exit early. GitHub explicitly documents that scheduled jobs can be delayed or dropped under load: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule . Daily refresh of all employers must be checked from actual completed board counts after activation, not assumed from cron syntax.

Offline tests reproduce both real count reductions in an isolated PostgreSQL engine with over 2,000 synthetic listings, preserve all 21 Stripe fixtures, student/profile/bookmark rows, IDs, application links and RLS, and continue healthy-board work. Separate tests exercise 1,000 synthetic board checks across ten sequential batches, per-batch checkpoints, the shared deadline, pause and unknown-write stops, CLI bounds and unchanged schedule gates. Synthetic test counts are not new production imports.

Activation remains approval-gated: push only the tested importer/workflow repair to `main` without the voice/frontend branch, run one explicit 100-board verification batch, and compare fresh protected-data/public-feed checks. The existing hourly schedule would then use the bounded catch-up settings. Do not clear held-board errors or change source baselines, grant permissions, run a historical migration or deploy Firebase as part of this repair.
