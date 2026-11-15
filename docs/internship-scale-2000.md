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
