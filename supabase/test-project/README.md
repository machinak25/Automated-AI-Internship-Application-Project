# Testing migration 0006 in the "applyra test" Supabase project

These scripts set up the **empty test project**, apply migrations 0001–0006, and test
0006 with **synthetic data only**. Nothing here touches production, uses production
credentials, or copies real student information.

**Safety built into every script:**

- **Step 1 refuses to run** if the project already has Applyra tables (production does).
- **Steps 3–9 refuse to run** unless the private `applyra_test` marker created in
  step 1 exists.
- **The optional reset script** refuses if the project has any account that isn't
  one of the three synthetic `@applyra-test.invalid` accounts.
- **Automatic publishing is never turned on**, except inside tests that are
  immediately rolled back.

## How to run a step

1. Open <https://supabase.com/dashboard> and select the **applyra test** project.
   Check the project name at the top left. Its URL is different from production's.
2. Click **SQL Editor → + → Create a new snippet**.
3. In VS Code, open the file named in the step, then select all (Cmd+A) and copy (Cmd+C).
4. Paste it into the SQL Editor (Cmd+V) and click **Run**.
5. Compare what you see with **Expected**. The editor shows only the last result,
   which is what each script is designed to show.

If Supabase warns that a query is destructive, click **Run this query** only when the
project at the top left is **applyra test**.

If any result says **STOP**, or anything doesn't match **Expected**, don't continue.
Send me the result row.

## The steps

| Step | File | Expected |
| --- | --- | --- |
| 0 | `supabase/test-project/00_preflight.sql` (read-only) | `verdict` starts with **EMPTY**. `can_act_as_anon`, `can_act_as_student` and `can_act_as_backend` are all **true**. Send me this row. |
| 1 | `supabase/test-project/01_foundation.sql` | **STEP 1 DONE**: 3 synthetic profiles and 3 synthetic accounts. |
| 2a | `supabase/migrations/0001_profile_resume_questionnaire.sql` | *Success. No rows returned* |
| 2b | `supabase/migrations/0002_onboarding_universal_questionnaire.sql` | *Success. No rows returned* |
| 2c | `supabase/migrations/0003_internship_discovery.sql` | *Success. No rows returned* |
| 2d | `supabase/migrations/0004_importer_safety.sql` | *Success. No rows returned* |
| 2e | `supabase/migrations/0005_automated_internship_pipeline.sql` | *Success. No rows returned* |
| 2f | `supabase/tests/importer_safety.sql` (recommended; it rolls itself back and **must** run before 0006) | *Success. No rows returned* |
| 3 | `supabase/test-project/02_seed_before_0006.sql` | **STEP 3 DONE**: 2 approved listings, 2 bookmarks, 13 snapshot items. |
| 4 | `supabase/migrations/0006_pipeline_operations.sql` | *Success. No rows returned* |
| 5 | `supabase/migrations/0006_pipeline_operations.sql` **again** (proves it can be rerun) | *Success. No rows returned* |
| 6 | `supabase/test-project/03_verify_0006.sql` | `summary` says **… passed, 0 failed**. The `report` cell lists each check. |
| 7 | `supabase/test-project/04_disabled_board_batch.sql` | `verdict` = **STEP 7 PASSED**: 11 boards, all disabled, no permissions, both pauses on. Running it again shows `"discovered": 0` (no duplicates). |
| 8 | Concurrency test: see below | |
| 9 | `supabase/test-project/06_final_state.sql` | Copy the **summary**, **report** and **step7_directory_batch** cells and send them to me. |
| 10 | `supabase/test-project/07_full_descriptions.sql` (optional, any time after step 6; keeps nothing) | `summary` says **9 passed, 0 failed**: full descriptions are stored, updated and cleared in place, and Stripe rows, bookmarks, profiles and the pause switches are unchanged. |
| 11 | `supabase/test-project/08_check_resume_autofill_readiness.sql` (**read-only**, any time) | `verdict` says whether 0007, the current 0008 (with résumé authorization) and the private `resumes` bucket are ready. Send the `verdict`, `summary` and `report` cells. It changes nothing; it says **STOP** if run outside the test project. |

### Step 8: concurrency test (two tabs at once)

This checks that a pause and an in-flight import can't both "win." You need two SQL
Editor tabs, called **Tab A** and **Tab B** here. Open each with **+ → Create a new
snippet**, then paste the matching file into each tab *before* clicking Run.

**Scenario 1: a worker is mid-write when a pause arrives.**

1. In any tab, run `05a_concurrency_prepare.sql`. Expected: **READY**. Imports are
   resumed for the test, and publishing stays paused.
2. Paste `05b_scenario1_tab_A_worker.sql` into **Tab A** and
   `05c_scenario1_tab_B_pause.sql` into **Tab B**.
3. Click **Run in Tab A**, then within **20 seconds** click **Run in Tab B**.
4. Expected: Tab B keeps showing "Running…" until Tab A finishes (about 20 s), then
   both finish.

**Scenario 2: a pause is being committed when a worker arrives.**

1. Run `05a_concurrency_prepare.sql` again. Expected: **READY**.
2. Paste `05d_scenario2_tab_B_pause_hold.sql` into **Tab B** and
   `05e_scenario2_tab_A_worker.sql` into **Tab A**.
3. Click **Run in Tab B first**, then within **20 seconds** click **Run in Tab A**.
4. Expected: Tab A waits until Tab B finishes, then shows an event starting with
   `A_refresh_refused: Pipeline imports are paused`.

**Judge both scenarios:** run `05f_concurrency_results.sql`.

- Each scenario should **PASS**.
- **INCONCLUSIVE** means the tabs didn't overlap, for example Tab B was started too
  late. Rerun that scenario from its `05a` step.
- If it's INCONCLUSIVE again, send me the result; the editor may not run the tabs
  simultaneously.

Step 9 pauses imports again and switches the synthetic board off.

## What the tests use

Everything is synthetic:

- **Accounts:** 3 synthetic accounts with no password (they can't sign in),
  using `@applyra-test.invalid` emails.
- **Student data:** profiles, a questionnaire, a resume *record* (no file), an
  experience entry, an employer answer, voluntary disclosures, and 2 bookmarks.
- **Listings:** 3 Stripe-like listings with example.com links. Two are approved and
  one is unapproved, mirroring production's manually approved Stripe rows.
- **Pipeline boards:** synthetic Ashby boards with TEST-ONLY permissions.

Step 7 additionally registers 11 **real, already live-verified** directory boards
(names and board IDs only, from the CC BY 4.0 LastRound AI directory) as disabled
metadata. No job is fetched, stored or published. That file is generated from
`config/internship-pipeline.directory.json` by `generate-board-batch.mjs`.

## Starting over

`99_teardown_test_project.sql` (test project only) removes everything steps 1–9
created, so you can begin again at step 0.

## What this does not cover

- **The website.** The GitHub workflows and the Node worker are not run against
  the test project. That would need the test project's backend key in
  `.env.importers.local`, and that file may currently hold production credentials.
  Doing it is a separate, explicit step you'd approve.
- **Real ATS listing imports.** Step 7 registers boards; it never fetches jobs.
