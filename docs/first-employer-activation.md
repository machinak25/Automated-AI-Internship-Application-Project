# First additional employer: MongoDB

The current worker and migrations 0001–0006 can do this. No code fix, migration,
deployment, GitHub push or schedule is needed. This guide's production commands
have **not** been executed. Run them individually only after the owner approves
the relevant production writes.

Public read-only checks on 2026-11-13 at 00:44 UTC (November 12 in California):
the existing Greenhouse importer returned a complete MongoDB board with 385
published jobs and **3 internships**. The pinned directory preview returned one
MongoDB candidate, with zero unresolved entries. These are real API/directory
results, not test fixtures; availability may change.

- `reports/first-employer-mongodb-preview.json`: titles and employer application URLs.
- `reports/first-employer-mongodb-source-preview.json`: read-only discovery counts.
- `config/internship-pipeline.mongodb-source.json`: the existing source ID
  `lastround-initial-reviewed-10`, restricted to `greenhouse:mongodb`. Directory
  metadata discovery is enabled in this **local file only**, with the pinned
  directory's CC BY 4.0 evidence and attribution. `autoOnboard`, job API access,
  job storage and job publication remain false on the source.
- `config/internship-pipeline.mongodb-board.json`: one disabled, pending board
  override. It cannot authorize an import or publication as shipped.

The default config remains empty. The other six initial sources and all previous
configs are unchanged. Do not use the eight-board override file for this run:
`configure` rejects overrides for boards not yet registered. Do not replace the
directory source's discovery-only policy with a job-content permission grant.

## 1. Resolve the actual permission blocker and check the starting state

The current importer stores full employer descriptions and the UI displays them.
API liveness, the directory licence, and factual company/title/outbound-link
metadata do **not** establish permission for this full-content use. Record an
actual reviewed basis covering API access, storage and republication; do not
invent evidence or approve merely to bypass the check. Until that review is
complete, publication remains blocked. No per-internship approval is needed once
the board has a valid grant.

After that review, edit **only the MongoDB board config**:

| Field | Value after a successful review |
| --- | --- |
| `boards[0].enabled` | `true` |
| `boards[0].blocked` | `false` |
| `boards[0].policy.status` | `"approved"` |
| `boards[0].policy.scope` | `"all_records"` |
| `boards[0].policy.discover` | `false` |
| `boards[0].policy.apiAccess`, `.store`, `.publish` | all `true` |
| `boards[0].policy.evidence` | Actual basis/reference and what use it permits |
| `boards[0].policy.reviewedBy` | Actual reviewer's name |
| `boards[0].policy.expiresAt` | A future ISO timestamp appropriate to that review |

Run from the project root:

```sh
node scripts/internships/pipeline.mjs validate-config --config config/internship-pipeline.mongodb-source.json
node scripts/internships/pipeline.mjs validate-config --config config/internship-pipeline.mongodb-board.json
node scripts/internships/pipeline.mjs preview --config config/internship-pipeline.mongodb-source.json --source-limit 1
npm run internships:pipeline -- status
```

Expected: valid configs, one discovery candidate, both pauses true, seven sources,
zero authorized boards and 21 published internships. In Supabase Table Editor,
check that all seven source configs are disabled and there are no other enabled
or authorized boards. Confirm the 21 Stripe rows are active/approved. If the
starting state differs, stop and inspect it: batch limits select the next due
eligible item, **not a named board**.

The npm commands load the existing **root** `.env.importers.local`. Its
`SUPABASE_URL` and backend `SUPABASE_SERVICE_ROLE_KEY` must target the MAIN project.
Do not paste credentials into commands, chat, browser code or Git. The scripts
use the service-role-only `internship_pipeline_v2` RPC; no new database grants or
RLS changes are needed. Direct `node` validation/preview commands above do not
load that file or connect to Supabase.

## 2. Register only MongoDB's board metadata

After owner approval, run one command at a time:

```sh
npm run internships:pipeline -- configure --write --config config/internship-pipeline.mongodb-source.json
npm run internships:pipeline -- resume --imports --write --reason "MongoDB first controlled activation"
npm run internships:pipeline -- discover --write --source-limit 1
```

Expected: `configured: 1` updates the existing source, preserving the total of
seven. Discovery creates one MongoDB company and one **disabled** board, with
`discovered: 1`, `conflicts: 0`, `failures: 0`. It imports zero internships and
publishing remains paused. If already registered consistently, `discovered: 0`
is possible; inspect the actual MongoDB row before continuing. The import pause
must be lifted for metadata discovery too; this is enforced by migration 0006.
If discovery fails, pause imports using the command in step 3 and investigate.

## 3. Apply the reviewed board grant, import once, then pause imports again

Only continue with the genuine reviewed board policy from step 1:

```sh
npm run internships:pipeline -- configure --write --config config/internship-pipeline.mongodb-board.json
npm run internships:pipeline -- status
npm run internships:pipeline -- run --write --source-limit 1 --board-limit 1
npm run internships:pipeline -- pause --imports --write --reason "MongoDB first import complete; imports stay manual"
npm run internships:pipeline -- status
```

Before `run`, expect exactly one authorized board: MongoDB. The board-only
`configure` reports `configured: 0` because that number counts **sources**, not
updated board policies; it must still exit successfully. If it errors, stop.

Expect one board refreshed, no failures or closures, and approximately three
new MongoDB internships, withheld from public access by the publication pause.
The import count is the fresh API count, not a guaranteed fixed three. The
Stripe rows are not in this board's refresh scope. Both pauses should now be
true; the original 21 Stripe listings remain visible.

**Run the pause command even if the import fails.** If a write outcome is unknown,
inspect database/run metadata before retrying. Failed, incomplete, unexpectedly
empty or collapsed responses must not be treated as successful imports.

## 4. Inspect the imported rows, then release publication only

In Table Editor, filter internships to `provider = greenhouse`, `board_id = mongodb`.
Check company, titles, descriptions, outbound URLs, `is_active = true`,
`is_approved = true`, and `managed_by_pipeline = true`. Check each employer URL
still accepts applications and confirm the original Stripe count/flags remain.
Inspect other pipeline-managed active/approved rows too: the publication switch
is global. Do not release it if there are unexpected eligible rows.

After owner approval to publish:

```sh
npm run internships:pipeline -- resume --publishing --write --reason "Reviewed MongoDB first listings approved for public display"
npm run internships:pipeline -- status
```

Expected: `importsPaused: true`, `publishingPaused: false`, one publishing board,
and 24 published internships if all three new listings remain eligible and the
original 21 remain eligible. Rows were automatically approved during import
under the board grant; this command changes their RLS visibility. No second
import, individual `is_approved` edits, or frontend deployment is needed.

## 5. Check the existing live discovery page

Open `https://applyra-8a15d.web.app/internships`, clear filters and search for
MongoDB. Check the three expected cards (or the confirmed fresh import count),
details and employer links. Check Stripe still appears and a signed-in student
can save/unsave a listing. Imports remain paused and schedules remain disabled.

If the new listings must be hidden, the existing emergency command is:

```sh
npm run internships:pipeline -- pause --publishing --write --reason "Hold pipeline listings for review"
```

This hides pipeline-managed listings; it does not delete them or hide legacy
Stripe rows. Publication permissions expire, so visibility is not permanent
without a current review. Recurring imports are deliberately outside this first
activation; no GitHub workflow change is required for these local commands.

Local verification for this preparation: both target configs validated; real
directory preview returned one candidate; real MongoDB importer found three
internships; 92 existing offline tests passed with zero failures. No runtime,
migration, frontend or workflow files changed; no backend credentials were read
and no production commands were executed.
