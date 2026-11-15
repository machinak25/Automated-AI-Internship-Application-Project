# Migration 0006: test report

This report keeps three kinds of evidence apart:

| | Where | Status |
| --- | --- | --- |
| **A. Supabase test project** | The real "applyra test" project, run by the owner in the SQL Editor | **Completed, owner-reported:** 109 passed, 0 failed, approximately 2026-11-12 23:31 UTC. Raw result export is not saved in this repository. |
| **B. Local simulation** | PGlite (PostgreSQL compiled to WebAssembly) on this laptop, imitating Supabase | Run on 2026-11-12; results below |
| **C. Earlier local unit tests** | `npm run internships:test` | Passing; see section C |

Section A records the owner's report of the real Supabase run. It was not
independently witnessed or rerun by this reviewer. Sections B and C are earlier
local evidence, not hosted Supabase results. Section D records the independent
review of the current files, its checks, and its evidence limits.

## A. Supabase test project ("applyra test")

**Status: completed according to the owner**, approximately November 12, 2026,
23:31 UTC (3:31 p.m. California time). The owner identifies
`supabase/migrations/0006_pipeline_operations.sql` and the scripts in
`supabase/test-project/` as the files used. No Git commit, saved tested copy, or
checksum manifest was created at test time. The following summarizes the owner's
messages; it is not a verbatim database result export.

| Item | Result |
| --- | --- |
| Final result from `06_final_state.sql` | **109 passed, 0 failed**, owner-reported |
| Migration safety checks | **95 passed**, owner-reported |
| Concurrency checks | **7 passed**, owner-reported; raw timing/event rows not independently examined |
| Disabled employer-board batch | **11 boards registered disabled, no conflicts**, owner-reported |
| Publication state | **Publishing remained paused**, owner-reported |
| Data preservation | **Synthetic student data and legacy listings preserved**, owner-reported |
| Exact SQL Editor role, memberships and Postgres version | Raw preflight row not recorded here |
| Historical file identity | **Not independently provable:** no saved pre-test hashes/copy/commit |

## B. Local simulation of the same procedure (actual results)

The simulation ran every script in `supabase/test-project/` in the documented
order, exactly as written.

**Environment:**

- PGlite (PostgreSQL 17).
- Supabase-like roles (`anon`, `authenticated`, `service_role`).
- Supabase's default privileges, which grant new public tables and functions to
  those roles.
- Supabase's `auth.uid()` definition, plus stand-ins for `auth.users` and storage.
- Everything run as a **non-superuser** owner, like Supabase's `postgres`.

It's also kept as a repeatable test:
`scripts/internships/tests/test-project-scripts.test.mjs`.

| Step | Result |
| --- | --- |
| 0 preflight | Reported EMPTY; can act as anon, student and backend |
| 1 foundation | Created; rerun **refused** ("already has Applyra tables") |
| Seed before migrations | **Refused** ("run migrations 0001–0005 first") |
| 0001 → 0005 | Applied |
| 0004 regression test | Passed (rolled back) |
| 3 seed + snapshot | 2 approved listings, 2 bookmarks, 13 snapshot items |
| Verify before 0006 | **Refused** ("0006 is not installed yet") |
| 0006, then 0006 again | Applied twice |
| Seed after 0006 | **Refused** (pre-0006 snapshot no longer possible) |
| 6 verification suite | **95 passed, 0 failed**; repeat run also 95/0 |
| 7 disabled board batch | 11 registered, 0 enabled, 0 with permissions, 0 publishable, 0 listings; rerun discovered 0 |
| 8 concurrency | **INCONCLUSIVE**, as expected: the simulation has one connection, so the tabs can't overlap. "Nothing from the refused worker was written" and "visitors see none of the synthetic listings" passed. |
| 9 final report | 105 passed; the only 2 not passed are the two INCONCLUSIVE concurrency checks |
| Reset, then preflight | Back to EMPTY |
| Reset with a real-looking account present | **Refused**; nothing removed |
| Steps 3–9 and reset without the test marker | **All refused** |

**What the 95 verification checks cover:**

- **Preservation:** every student table, the Stripe-like listings, accounts, the
  resume bucket, student RLS policies and table grants are byte-for-byte identical
  before and after 0006. The pipeline registry stays empty.
- **Install state:** both pauses are on and default to on. The function privilege
  matrix is correct for anon, authenticated and service_role. Students have no
  access to control, admin, registry or audit tables. RLS is on everywhere, and
  definer functions pin `search_path`.
- **Student and visitor access (RLS):**
  - Visitors see only the 2 approved listings.
  - Each student sees only their own profile, bookmarks, resume and questionnaire.
  - A student can't edit another student's profile, can't bookmark unapproved
    listings or bookmark for someone else, and can't call any backend function.
  - Only a listed admin gets the aggregate overview, which contains no names,
    URLs or evidence.
- **Finding 3 (publishing):**
  - An authorized import is withheld by default, and that decision is audited.
  - Enabling publishing needs the exact confirmation phrase.
  - A missing control row means paused everywhere.
  - Withdrawn permission hides listings, and approval flags are never rewritten.
- **Finding 2 (pause):**
  - After a pause, leased workers can't refresh, verify or ingest, and new runs
    can't start or claim work. No listing changes.
  - A worker's lease can be released without a failure penalty.
  - The service role can't call the 0005 or 0004 functions directly.
  - The manual importer refuses pipeline boards but still refreshes the Stripe-like
    board with approvals intact, and keeps the 0004 empty-feed safeguard.
- **Finding 4 (leases):** missing, null, empty, malformed and foreign run IDs, no
  lease, a lease without expiry, expired leases and released leases are all
  refused, with nothing changed. A valid lease works.
- **Finding 1 (closure):**
  - A collapsed feed is an error: it keeps the old verification time and baseline,
    and the streak resets.
  - `close_held` refuses after a collapse, and listings stay visible.
  - Slow decay and missing baselines are caught. Streak spacing works, and a failure
    or a feed with student roles breaks the streak.
  - `close_held` refuses evidence that is too young or stale, a wrong count, and
    recently seen listings. It succeeds only with mature evidence and the exact
    count, keeping bookmarks and the Stripe-like rows.
  - Reduced feeds can't create, mature or act on evidence.
  - Control case: a stable feed still closes a listing on the third check after
    48 hours, as 0005 intends.

**Bugs this dry run found in the test scripts before they reached you** (all in my
scripts, none in migration 0006):

- A name clash in the result recording.
- A case-insensitive word check that falsely matched `boardsWithClosureEvidence`.
- Repeat-run comparisons that included data steps 7 and 8 add on purpose.

## C. Earlier local evidence

- `npm run internships:test`: all suites pass, including the 0006 database
  scenarios, worker tests and this procedure test.
- Codex's four findings were reproduced against the first draft of 0006, and are
  refused after the fixes.

## What the hosted run adds beyond the local simulation

1. **Real concurrency.** The owner reports all seven concurrency checks passed.
   The judge requires overlapping database transactions for both pause scenarios;
   it reports INCONCLUSIVE rather than guessing when the tabs do not overlap.
   The independent reviewer did not retrieve the live timing/event rows.
2. **Supabase's real roles and ownership.** Whether the SQL Editor's role can act as
   `anon`/`authenticated`/`service_role` (step 0 checks this). Also whether migration
   0006's ownership check passes on the real `postgres` role, and whether Supabase's
   actual default privileges match the simulation.
3. **Supabase's real `auth.users` and storage schemas.** The simulation uses
   stand-ins. Step 1 inserts the synthetic accounts directly into `auth.users`,
   which Supabase normally allows for the `postgres` role.
4. **Supabase platform behaviour:** SQL Editor transaction handling, statement
   timeouts and the destructive-query warning.

## Not covered by either

- **The Node worker, GitHub workflows and website against the test project.** This
  needs that project's backend key, and `.env.importers.local` may hold production
  credentials. It's a separate step for you to approve.
- **Fetching real ATS job listings.**

## D. Independent production-readiness review of the current files

The reviewer read the entire current 459-line migration and the related worker,
manual importer, backend credential transport, workflows, and test procedures.
**No SQL was executed, no production connection was made, and no credentials were
read.** The hosted results above remain owner-reported evidence.

Independently completed against the current local code:

- **90 non-database tests passed, 0 failed.** Database test files were deliberately
  excluded to respect the instruction not to execute SQL, including local SQL.
- TypeScript (`npx tsc --noEmit --incremental false`) and ESLint passed.
- All 163 source/config/test/build-configuration files inspected, including this
  report before editing, had modification timestamps before the approximate
  23:31 UTC test completion. The migration was last modified at 18:58:55 UTC;
  the worker, runner and backend transport at 18:59:32 UTC. No later runtime-code
  edit was observed. This review changes only documentation and checksum manifests.
- Git HEAD is `38cf1f0`, committed November 11. There is no post-test commit.
  Pipeline files are untracked, so Git cannot provide a tested-version diff for
  them. Modification timestamps are supporting evidence, not proof of byte identity.

### Current-version fingerprints

[`migration-0006-current.sha256`](migration-0006-current.sha256) is a SHA-256
manifest of the current application, pipeline, migration, test, configuration and
workflow files. [`migration-0006-current-manifest.json`](migration-0006-current-manifest.json)
records their sizes/timestamps, Git tracking state, function-body fingerprints,
and evidence limits. These are **post-test review snapshots**, not reconstructed
historical test manifests. The report and manifests themselves are excluded to
avoid self-referential checksums.

From the repository root, check that these current files have not changed since
this review with:

```sh
shasum -a 256 -c docs/migration-0006-current.sha256
```

Current migration SHA-256:
`e91fb9cccc73550833870df444bdd2894654f6a9c3073a3002b8c3562f996265`.

### Decision and remaining version check

**Conditional GO for a paused, migration-only installation of the reviewed
revision 2 after the preflight below. This is not approval to activate imports,
publication, scheduled jobs, or an older worker.** The earlier pause, lease and
collapsed-feed findings are addressed in the current migration. No migration-time
student/listing changes or new student access to private tables were found.

Because a historical tested file copy/hash is unavailable, first compare the
current function fingerprints with the **test project's installed functions**.
This establishes current local/test function-body parity; it does not retroactively
prove that no one edited the test database after its successful run. The Node
worker and website were not exercised against real Supabase by the SQL procedure;
their current mock/static checks are separate evidence.

In the **test project only**, this SELECT is read-only. The reviewer has not run it:

```sql
select p.proname as function_name,
       oidvectortypes(p.proargtypes) as argument_types,
       md5(p.prosrc) as body_md5,
       p.prosecdef as security_definer,
       p.proconfig as function_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'pipeline_can_publish', 'pipeline_policy_expiring',
    'internship_pipeline_v2', 'manual_refresh_internship_board',
    'pipeline_admin_overview'
  )
order by p.proname, argument_types;
```

Expect exactly these five identities/bodies, with empty `search_path` settings.
Body MD5 is a built-in PostgreSQL equality check, not a security signature; the
file manifest uses SHA-256.

| Function | Argument types | Body MD5 | SECURITY DEFINER |
| --- | --- | --- | --- |
| `internship_pipeline_v2` | `text, jsonb` | `a5d0b9d86b8a3a00add78861260d4de5` | true |
| `manual_refresh_internship_board` | `text, text, text, timestamp with time zone, jsonb` | `3bc87c1acd40000e5832ac6a8c271f03` | true |
| `pipeline_admin_overview` | no arguments | `273aa86e7e9ccb6d4d19cfe3f47d79eb` | true |
| `pipeline_can_publish` | `text, text` | `ed1771880d823364a4df1169d8b0490b` | true |
| `pipeline_policy_expiring` | `jsonb` | `cd61354c0859558d1f27b7b87f97188f` | false |

If a function is missing, extra overloads appear, a body differs, or permissions
and schema differ from the tested setup, **hold production installation** and
review the difference. The version response `{"version":6,"revision":2}` alone
does not establish identical function bodies.

### Permissions, Stripe compatibility and pause semantics

- Both new tables (`internship_pipeline_control`, `pipeline_admins`) have RLS and
  revoke all privileges from PUBLIC, anon and authenticated. Backend access is
  explicitly granted. Authenticated users can call the admin overview, but its
  membership check refuses anyone not listed in `pipeline_admins`.
- The pipeline and manual refresh wrappers are SECURITY DEFINER, pin an empty
  search path, use qualified objects and are executable only by `service_role`.
  Installation checks that its role owns the original 0004/0005 functions.
- Both pauses default to true; missing control means paused. Leased writes take
  a shared control-row lock, so a pause waits for existing writes and blocks
  subsequent writes. Null/expired/foreign leases are rejected.
- Publication is hidden through RLS while paused; policy authorization is still
  required, and publication resume requires an explicit confirmation value.
- The migration revokes direct service-role execution of the original
  `internship_pipeline` and `refresh_internship_board` functions. **Old workers
  or old manual importer copies will fail after installation.** Use the current
  runner, which calls `manual_refresh_internship_board` and falls back to the old
  RPC only on a function-not-found response before 0006 exists. It does not retry
  an unconfirmed write or bypass a permission/validation rejection.
- Stripe can still use that manual wrapper while the pipeline is paused, provided
  its registry board is not enabled and its rows remain unmanaged. This is an
  intentional legacy path, not a global stop for all database writes. Installation
  does not fetch or update Stripe, change its approvals, or change student data.
- Administrative operations such as configuration, bookkeeping and explicitly
  confirmed `close_held` remain available while imports are paused; the pause
  specifically prevents automatic pipeline work. No such operation runs at install.

### Production preflight and installation (owner actions, not executed)

1. Complete the test-project fingerprint check above and verify the current SHA-256
   manifest. Do not change runtime code between verification and installation.
2. Have a fresh, verified **pre-0006** database backup outside Git. It must contain
   the current 0005 schema, permissions and student/listing data. The earlier
   pre-0005 archive is not a current production snapshot; its helper's verification
   assumptions should not be reused unchanged for this stage.
3. Leave all workflow schedules disabled, ensure no manual import is running, and
   do not start an old worker during the change. Check the Supabase dashboard's
   selected project is the main Applyra project, then SQL Editor's role is
   `postgres` (the owner of 0004/0005). Never run the test-project setup, seed,
   verification, concurrency or teardown scripts against production.
4. Run this **read-only production preflight** yourself, saving its result rows
   privately for before/after comparison:

   ```sql
   select current_user as installation_role;

   select p.proname, pg_get_userbyid(p.proowner) as owner
   from pg_proc p
   where p.oid in (
     to_regprocedure('public.internship_pipeline(text,jsonb)'),
     to_regprocedure('public.refresh_internship_board(text,text,text,timestamptz,jsonb)')
   );

   select to_regclass('public.internship_pipeline_control') as control_table,
          to_regclass('public.pipeline_admins') as admin_table,
          to_regprocedure('public.internship_pipeline_v2(text,jsonb)') as v2_rpc,
          to_regclass('applyra_test.environment') as test_marker;

   select count(*) as stripe_total,
          count(*) filter (where is_active and is_approved) as stripe_visible,
          count(*) filter (where managed_by_pipeline) as stripe_managed,
          md5(string_agg(to_jsonb(i)::text, E'\n' order by id)) as stripe_fingerprint
   from public.internships i
   where provider = 'greenhouse' and board_id = 'stripe';

   select (select count(*) from auth.users) as accounts,
          (select count(*) from public.profiles) as profiles,
          (select count(*) from public.saved_internships) as bookmarks;

   select public.internship_pipeline('status', '{}'::jsonb);
   ```

   Expect both original functions to exist and their owner to equal the installation
   role; all four object/marker checks null; Stripe 21 total, 21 visible, 0 managed.
   Other counts are the actual production baseline, not the synthetic test counts.
   If these expectations differ, stop and review rather than applying blindly.
5. Open **only** `supabase/migrations/0006_pipeline_operations.sql`, copy its complete
   contents into a new production SQL Editor snippet, and run as the same owner.
   Execute the whole `BEGIN`–`COMMIT` file, not a selection. If the editor flags
   RLS, choose **Run without RLS**: the migration itself enables it on both new
   tables inside its transaction. Its UPDATE/DELETE statements inside functions
   describe future operations; they do not run just because functions are defined.
6. After success, run these **read-only checks** yourself:

   ```sql
   select public.internship_pipeline_v2('version', '{}'::jsonb);
   select public.internship_pipeline_v2('control_status', '{}'::jsonb);
   select public.internship_pipeline_v2('status', '{}'::jsonb);

   select tablename, rowsecurity
   from pg_tables
   where schemaname = 'public'
     and tablename in ('internship_pipeline_control', 'pipeline_admins');

   select
     has_function_privilege('service_role', 'public.internship_pipeline_v2(text,jsonb)', 'EXECUTE') as backend_v2,
     has_function_privilege('service_role', 'public.manual_refresh_internship_board(text,text,text,timestamptz,jsonb)', 'EXECUTE') as backend_manual,
     has_function_privilege('service_role', 'public.internship_pipeline(text,jsonb)', 'EXECUTE') as backend_old_pipeline,
     has_function_privilege('service_role', 'public.refresh_internship_board(text,text,text,timestamptz,jsonb)', 'EXECUTE') as backend_old_refresh,
     has_function_privilege('anon', 'public.internship_pipeline_v2(text,jsonb)', 'EXECUTE') as anon_v2,
     has_function_privilege('authenticated', 'public.internship_pipeline_v2(text,jsonb)', 'EXECUTE') as student_v2;
   ```

   Expect version 6/revision 2; `importsPaused`, `publishingPaused` and
   `controlRowPresent` all true; both RLS flags true; privilege results
   true/true/false/false/false/false. Repeat the Stripe and student count queries
   from preflight: Stripe fingerprint/flags and counts should match (allow for
   legitimate unrelated student activity). Registry counts should match preflight;
   with no sources registered they remain zero. No pipeline run should have been
   started by installation.
7. Confirm the production website still displays the existing Stripe listings and
   existing login/profile/bookmark flows work. Keep both pauses on. Do not run
   `configure`, `discover`, `run`, `resume`, or `close-held`, activate a workflow,
   register employers or enable publication as part of this installation.

### Rollback and recovery

- A SQL error before COMMIT rolls back the migration transaction. A client timeout
  can leave the commit outcome uncertain: inspect version, control and baseline
  checks before retrying; do not assume failure or restore automatically.
- There is **no reviewed down migration**. After a successful install, leave
  imports and publishing paused and prefer a tested forward fix if a problem is
  found. Existing student functionality does not need the new worker to run.
- Do not reapply 0004/0005 as a shortcut rollback: they regrant the older RPCs and
  can remove the new publication-pause behavior. Do not drop pipeline tables or
  restore a whole backup over live student data as an automatic response.
- Restoring the backup is a separate, explicitly approved recovery procedure,
  preferably rehearsed in another isolated project. A full restore can discard
  legitimate data created since the backup; archive validation alone is not a
  successful restoration rehearsal.
