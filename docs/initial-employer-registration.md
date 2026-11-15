# Initial employer preparation: keep imports and publication paused

The owner reports production migration 0006 revision 2 is installed, both pauses
are on, the original 21 Stripe internships remain active/approved/unchanged, and
accounts, profiles, bookmarks, permissions and the live site passed post-install
checks. This preparation did not query production or use backend credentials.

## Initial selection: 8 identity-confirmed boards

The 130-board directory configuration is an API-liveness selection, not proof of
every employer identity. For this initial batch, require all of:

- A successful, nonempty public-board verification in the saved checkpoint.
- `nameCheck: "official_match"` with a recorded provider-reported company name.
- A match to the pinned directory after case, spacing and punctuation normalization.
- No duplicate board identity, company collision, or Stripe identity.

This is a conservative identity check, not a grant of job-content publication
rights. It uses saved November 12 public API observations; no new API requests
were made for this preparation.

| Company | Provider | Actual board ID |
| --- | --- | --- |
| Method Co. | Greenhouse | `methodco` |
| Roblox | Greenhouse | `roblox` |
| Samsara | Greenhouse | `samsara` |
| Liftoff | Greenhouse | `liftoff` |
| NetBrain | Greenhouse | `netbrain` |
| MongoDB | Greenhouse | `mongodb` |
| fasthosts | Greenhouse | `fasthosts` |
| Pinterest | Greenhouse | `pinterest` |

All eight happen to use Greenhouse because these are the identities with the
required recorded evidence. This does not mean the excluded companies are fake;
their working boards alone do not establish the identity evidence required here.

From the 130-board configuration, **122 are held back**:

- **114** have only a directory-supplied company name (`directory_name`).
- **7** have provider-name mismatches: `greenhouse:stepstone`,
  `greenhouse:waterloocoop`, `greenhouse:mcs`, `greenhouse:sanmar`,
  `greenhouse:sandstonebaltimore`, `greenhouse:sitrepsllc`,
  `greenhouse:looneyrickskiss`.
- **1** has an unverified lowercase name: `lever:cargo-partner`.

Both Hive boards were already excluded from the original 130 as an unresolved
duplicate-name group. Stripe is also excluded. The original directory config,
verification checkpoint, migration and worker files were not changed.

## Prepared files

- `config/internship-pipeline.initial.json`: the eight board identifiers in seven
  disabled source configurations. All policies are pending; discover, API access,
  job-content storage and publication are false; `autoOnboard` is false. New
  `lastround-initial-reviewed-*` source IDs keep this selection separate from the
  broader 130-board configuration.
- `config/internship-employers.initial.feed.json`: eight company names and public
  board URLs in the existing local-preview format, with directory attribution and
  input hashes.
- `config/internship-board-policies.initial.json`: eight explicit disabled/pending
  board policy templates. **Do not configure this file before those board rows
  actually exist.** It does not create boards.
- `reports/initial-employer-registration-review.json`: selected records, recorded
  identity evidence, every excluded board and its reason, input hashes and scope
  limits. This local report is Git-ignored.

Directory attribution to LastRound AI, its study link, CC BY 4.0 license link and
our selection changes are retained in the source/feed files. That directory
license does not authorize copying employer job descriptions.

## Checks performed without credentials or production access

```sh
node scripts/internships/pipeline.mjs validate-config --config config/internship-pipeline.initial.json
node scripts/internships/pipeline.mjs validate-config --config config/internship-board-policies.initial.json
node scripts/internships/pipeline.mjs preview --feed config/internship-employers.initial.feed.json
node scripts/internships/pipeline.mjs preview --config config/internship-pipeline.initial.json
```

Expected results:

- Initial source config: valid; **7 sources, 0 board overrides, 8 allowlisted boards**.
- Board policy template: valid; **0 sources, 8 disabled board overrides**.
- Local feed preview: **8 records, 8 candidates, 0 unresolved, permissionsGranted false**.
- Disabled-source preview: **0 sources processed, 0 candidates**. This is expected:
  disabled/unapproved discovery sources are not fetched. It is not a failed
  eight-board verification.

An offline CLI check with a synthetic backend confirmed `configure` invokes only
`version` and `configure`: no start, claim, ingest, refresh, import, resume or
publication operation. It did not contact any database.

## What the current commands actually register

**There is no existing CLI command that creates these company/board rows while
the import pause remains on.** Migration 0006 intentionally blocks `start`, claims
and `ingest` when paused. `discover --write` returns a paused/no-work result.

`configure --write` is an administrative operation allowed while paused. It stores
the disabled **source configurations**, including their eight allowlisted board
identifiers. It does **not** create `employer_companies` or `employer_boards` rows.
Its `boards` configuration field applies overrides only to already-discovered
boards, so it cannot be used to insert these missing rows either.

Do not run the older guide's `resume --imports` recipe for this phase. The test
project batch also temporarily resumes imports; do not copy that test script into
production. Do not call old RPCs, change grants, or edit 0006 to bypass its pause.

Actual board-row creation while keeping both pauses on requires a separately
reviewed administrative metadata-registration path. Such a path has **not** been
implemented or executed in this preparation. No unsupported command is being
presented as a working board-registration operation.

## ONE safe next action: store only the disabled source configurations

Before the command, privately confirm that the root `.env.importers.local` points
to **MAIN Applyra**, not the test project, and that no inherited `SUPABASE_URL` or
`SUPABASE_SERVICE_ROLE_KEY` overrides that file. Do not paste credentials into chat
or command arguments. The root importer file is backend-only and Git-ignored.

When you choose to perform the source-configuration write yourself, from the
Applyra repository run:

```sh
npm run internships:pipeline -- configure --write --config config/internship-pipeline.initial.json
```

**This production-write command was not run by the agent.**

Expect `{"configured":7}`. Starting from an empty registry, the resulting state is:

| Item | Expected |
| --- | --- |
| Source configurations | 7, all disabled and pending |
| Allowlisted board identifiers inside those configurations | 8 |
| Actual company rows | 0 |
| Actual board rows | 0 |
| New internships imported/published | 0 |
| Imports paused / publishing paused | true / true |
| Original Stripe internships | 21, still active and approved |
| Pipeline run started by configuration | none |

If there are unrelated pre-existing registry records, their counts remain as
before; the command does not clear the registry. The new source-ID namespace
avoids overwriting the broader directory source configurations.

To verify afterward, these commands are read-only:

```sh
npm run internships:pipeline -- control
npm run internships:pipeline -- status
```

In the production SQL Editor, these optional SELECTs inspect the exact new sources
without changing anything. The agent has not run them:

```sql
select id,
       config->>'enabled' as enabled,
       config->>'autoOnboard' as auto_onboard,
       config->'policy'->>'status' as permission_status,
       config->'policy'->>'discover' as discover_allowed,
       config->'policy'->>'apiAccess' as job_api_allowed,
       config->'policy'->>'store' as job_storage_allowed,
       config->'policy'->>'publish' as publication_allowed,
       jsonb_array_length(config->'boardAllowlist') as allowlisted_boards
from public.employer_discovery_sources
where id in (
  'lastround-initial-reviewed-01', 'lastround-initial-reviewed-04',
  'lastround-initial-reviewed-06', 'lastround-initial-reviewed-09',
  'lastround-initial-reviewed-10', 'lastround-initial-reviewed-11',
  'lastround-initial-reviewed-12'
)
order by id;

select public.internship_pipeline_v2('control_status', '{}'::jsonb);
select public.internship_pipeline_v2('status', '{}'::jsonb);

select count(*) as stripe_total,
       count(*) filter (where is_active and is_approved) as stripe_visible,
       count(*) filter (where managed_by_pipeline) as stripe_managed
from public.internships
where provider = 'greenhouse' and board_id = 'stripe';
```

All source permission booleans should be false, policies pending, allowlist sizes
sum to eight, both pauses true, and Stripe 21/21/0. Existing student data is outside
the configuration code's write paths. No API fetch, job import, publication,
schedule, deployment or push is triggered by storing this configuration.
