# Overnight progress: automated internship aggregation (2026-11-12)

Historical implementation report. For the current production step, follow
[Initial employer registration](initial-employer-registration.md). Migration 0006
has since been installed according to the owner. Keep both pauses on; the
resume/import instructions below are not instructions for the current phase.

Everything below was done on your laptop's local code. **Nothing was written to
production Supabase, nothing was deployed, pushed, scheduled or approved, and no
employer permission was granted.** All new boards are disabled and unapproved.
Your 21 Stripe internships were not touched.

## 1. What I completed

| Task | Result |
| --- | --- |
| 1. Prepare the verified employers | Audited the 43 pilot boards. Checked the directory's *other* boards for the same companies, and confirmed names with the provider where possible. Checked one application link per company. Produced a ready-to-review, **disabled** pipeline config: `config/internship-pipeline.directory.json` (130 boards in 12 sources). |
| 2. Scale discovery to all 9,935 directory rows | New read-only tool `scripts/internships/directory-verify.mjs`. It works in batches with a time limit and paces requests at least 1.2 s apart. It retries, pauses a provider that keeps rate-limiting, and stops if the network looks down. Progress is saved after every board, so the next run continues where the last stopped. It handles directory updates and duplicates, and writes a failure report. Validated on a **real** sample of 110 boards plus automated tests at full 9,935-row scale. |
| 3. Automated importing | The existing pipeline already imports, updates, dedupes, closes cautiously, keeps employer URLs and records verification times. I fixed a real gap: boards that are live but have **no** internships right now were treated as failures and backed off for up to a week. 19 of the 43 pilot boards are in that state today. They are now recorded as verified, and that path cannot touch listings. Also added a guarded `close-held` command for listings left behind on such boards. |
| 4. Automatic publishing | Source/board-level policies, decision logs and per-employer disable already existed and are covered by tests. Added a **publishing pause** that hides every pipeline-managed listing at once without touching approval flags. Stripe and other manually approved listings are unaffected (tested). |
| 5. Scheduled operations | Updated `.github/workflows/automated-internships.yml`: status/preview/run/configure/pause/resume modes, source and board limits, a run summary on the GitHub page, and a second GitHub-level pause variable. Added `.github/workflows/verify-employer-directory.yml`, which checks directory boards (read-only, progress saved between runs, **no database secrets**). Both schedules are still commented out, and a test fails if either is ever enabled by accident. |
| 6. Monitoring | Richer `status`: authorized/publishing boards, pending reviews, new internships (24h/7d), failure reasons, expiring permissions, last successful sync, pause state. Added a read-only admin page at `/dashboard/pipeline`, which shows counts only to accounts you list in a new `pipeline_admins` table. |
| 7. Tests | See section 4. |

All database changes are in one new migration: `supabase/migrations/0006_pipeline_operations.sql`.
It is **not applied anywhere**, and it installs with imports **and** publishing **paused**.
It was revised after an independent review; see the next section.

## Revision 2: fixes for the independent review (later on 2026-11-12)

Codex found four safety problems in the first draft of migration 0006. I reproduced
all four against that draft on in-memory PostgreSQL, fixed them, and re-ran the same
reproduction script: each attack is now refused.

| Finding | Reproduced on the draft | Fix |
| --- | --- | --- |
| 1. Collapsed feed → unsafe closure | A feed showing 3 of 100 jobs marked the board verified; `close_held` then closed 4 valid listings | A collapse is now an **error** (`source_count_collapsed`). It doesn't refresh the verification time and it resets evidence. Zero-match checks no longer feed automatic closure at all. `close_held` needs a streak of ≥3 reliable, baselined, non-collapsed checks over 48h+, the latest within 36h, with no failure or student roles in between. Reduced feeds on the normal refresh path can't add, mature or act on evidence. |
| 2. Pause didn't stop in-flight or direct writes | A worker holding a lease wrote listings after the pause. The service role could call the 0005 and 0004 functions directly. | The pause is checked **inside each write**, with a lock held until the write commits. Direct service-role access to both old functions is revoked. The manual importer uses a new, separate function that refuses pipeline-managed boards. A worker that hits a pause releases its lease without a failure and stops. |
| 3. Publishing not fail-closed | Defaulted to "not paused"; with the control row deleted, 4 pipeline listings were public | Publishing is **paused by default**. A missing control row means paused. Turning it on needs the exact confirmation `enable-automatic-publishing` (sent by `resume --publishing`). A rerun re-pauses any row never changed by an operator. |
| 4. Weak lease check | A null run ID against a board with no lease was accepted. The 0005 `refresh` (already in production) has the same flaw. | Every leased write (`refresh`, `record_no_matches`, `ingest`) now needs a non-null run ID and a matching, unexpired lease. The production 0005 function is only reachable through this check once 0006 is applied. |

**Regression tests added:**

- 8 new database scenarios: install and preservation, plus each finding with every
  sub-case (null, missing, malformed, wrong, expired and released leases;
  missing control row; leased workers; direct old functions; the manual path;
  collapse; slow decay; no baseline; spacing; staleness; exact count; recently seen
  listings; reduced feeds). A control case shows a stable feed still closes a
  listing exactly as 0005 intends.
- A full privilege matrix for anon, authenticated and service_role.
- Worker tests for pause-mid-run and collapse counting.
- Manual-importer fallback tests.
- Backend path-guard tests.

**What this was tested on:**

- **Local engine, not Supabase:** in-memory PostgreSQL (PGlite) with stand-ins for
  Supabase's auth and storage. **No Supabase test project was available**, so
  nothing has been tested on Supabase itself.
- **The in-flight pause guarantee wasn't exercised with two real simultaneous
  connections.** PGlite is single-connection, and running a downloaded PostgreSQL
  server was (reasonably) blocked. It relies on PostgreSQL's documented row-lock
  behaviour: writes hold a share lock on the control row, and pausing needs an
  exclusive one.

**Results after the fixes:**

| Check | Result |
| --- | --- |
| Importer and pipeline tests | 114/114 |
| TypeScript | clean |
| ESLint | clean |
| Production build | clean |
| Browser: internships | 85/85 (the 3 card tests fixed, same strictness, plus one new date check) |
| Browser: onboarding and profile | 100/100 |
| Browser: admin page | 15/15 |
| Registration rehearsal | 130 boards, all disabled, 0 publishable; publishing stayed paused after resuming imports; Stripe rows unchanged |

## 2. What is now working (on this laptop)

- **Directory verification:** `npm run internships:directory:verify -- --batch 200`
  checks the next 200 boards and updates `reports/directory-verification/summary.md`.
  Run it again to continue.
- **Downloading the directory:** `npm run internships:directory:download`
  re-downloads the directory and refuses any file whose SHA-256 has changed.
- **Pipeline worker (after 0006 is applied):** `npm run internships:pipeline -- pause|resume|control|status|close-held|run …`
- **Admin page:** `/dashboard/pipeline` (after 0006 is applied, and once you add
  yourself to `pipeline_admins`; see step 9 below).

## 3. What was actually verified

All figures come from live, read-only public API calls on 2026-11-12. The 50 pilot boards were checked full detail (07:48–07:56 UTC) and the 110 new ones with a lighter check (09:11–09:13 UTC).

| | Count |
| --- | ---: |
| Directory boards checked so far | **156 of 9,935** (50 pilot + 106 new; 4 pilot boards rechecked for names) |
| Live (verified) boards | **132** (43 pilot + 89 new) |
| Distinct companies on live boards | **131** |
| Boards with internship/co-op/student roles right now | **44** (27 pilot + 17 new) |
| Internship / co-op / student roles on live boards | **337 / 38 / 2** |
| Not found (HTTP 404) | 8 |
| Live board but no published jobs (unconfirmed) | 16 |
| Ready to register (disabled) | **130** |
| Never requested: unsupported dotted IDs / existing Stripe board | 31 / 1 |
| Not yet checked | 9,747 |

Counting notes:

- **Pilot boards** use the importer's full counts (264 internships, 34 co-ops).
- **The 89 new boards** use a lighter title check: one request per board, with no
  job details fetched. That check uses the same title rule the importer applies
  first, but counts can still differ slightly when the importer re-checks each job.
- **Failed boards** have *unknown* counts, not zero.

Task 1 details:

- **Duplicates:** none by board ID. One company name appears on two live boards
  (*Hive*: `greenhouse:hive` with 10 jobs, `lever:hive` with 72). I can't prove
  they're the same employer, so **both are held back** until you decide. That's
  why 43 pilot boards became 42 in the prepared config.
- **Recovered pilot gaps:** the pilot's failures had working boards elsewhere in
  the directory. Airtable is on Greenhouse (its Ashby board was empty), Anyscale
  is on Ashby (Lever returned 404) and Vercel is on Greenhouse.
  `greenhouse:appliedintuition` returns 404, so Applied Intuition stays on Ashby.
- **Company names:** 7 lowercase directory names were corrected *only* where
  Greenhouse's own board name matches apart from capitalization or spacing
  (`roblox` → Roblox, `mongodb` → MongoDB, `pinterest` → Pinterest,
  `samsara` → Samsara, and 3 others). The code refuses any real rename.
  7 genuine mismatches are listed for you, not changed. For example,
  `waterloocoop` is "PlayStation Waterloo Co-Op" according to Greenhouse.
  Lever and Ashby offer no name lookup, so their lowercase names are flagged too.
- **Application URLs:** all 298 pilot links are HTTPS across 12 hosts, with no
  duplicates. One link per company opened with HTTP 200 for 26 of 27 companies.
  Pinterest's careers site returned 403 to an automated check, which usually means
  bot protection, not a broken link. Check it in your browser.
- **Stripe:** excluded from the directory config. In a full rehearsal its listing
  values were byte-for-byte unchanged.

Full lists: `reports/directory-verification/summary.md` (git-ignored, local only).

## 4. Tested vs. only prepared

**Tested:**

- **Importer and pipeline suite:** `npm run internships:test` → **113 passed, 0 failed** at the time (114 after revision 2),
  up from 79.
- **Migration 0006 on real in-memory PostgreSQL (10 checks):**
  - It installs paused and can be re-run.
  - A pause hands out no work, and the publishing pause hides only pipeline
    listings, reversibly.
  - Zero-match boards are verified without changing any listing.
  - Bad or collapsed zero-match payloads are rejected or ignored.
  - `close-held` refuses immature evidence and wrong counts, and never touches
    legacy rows or bookmarks.
  - The 0005 safeguards still apply, and status fields are correct.
  - Students and anonymous visitors can't call anything; only listed admins get
    counts, and those counts contain no names, URLs or evidence.
- **Full registration rehearsal** (real CSV, real prepared config, real worker code,
  in-memory database): 12 sources configured, nothing done while paused, then 130
  boards and 130 companies registered, all disabled. Zero job boards were fetched,
  a re-run added 0 duplicates, and the Stripe listing was unchanged.
- **Real-world sample:** 110 live boards checked without a single rate limit.
- **Real download** of the pinned directory: checksums matched.
- **Browser (real Chrome, simulated Supabase):**
  - Admin page: **15 of 15** passed (admin, non-admin, migration missing, signed out).
  - Onboarding/profile suite: **100 of 100**.
  - Internships suite: 81 of 84. The 3 failures check old card wording. The cards
    were redesigned yesterday at 21:43, before this session (uppercase company
    names, "Posted 5 days ago"), and all the information is still present. I did
    not change that design.
- **Website checks:** TypeScript clean, ESLint clean, `npm run build` clean
  (16 static pages, including `/dashboard/pipeline`). The exported site contains
  no secrets or backend function names.
- **Workflow shell logic:** simulated every mode. It found and I fixed one bug:
  "resume both" didn't stop by itself.

**Only prepared, not run:**

- Migration 0006 on any real Supabase project.
- Any `configure`, `discover`, `run` or `pause` against a real database.
- GitHub Actions on GitHub itself.
- The admin page against real Supabase.
- Checking the remaining 9,747 directory boards.

## 5. What is still blocked, and why

1. **Publication permission. This is the real blocker.** Zero employers have a
   documented permission to store and republish their listings. Until at least one
   does, the pipeline can register and verify boards but will publish nothing new.
   The directory's CC BY 4.0 licence covers the company list, not employers' job
   descriptions. A public API alone isn't permission either.
2. **Migration 0006 is not applied.** The updated worker refuses to run
   writes until it is. `status` still works.
3. **Not pushed.** GitHub Actions only sees code you push. The GitHub environment
   `internship-imports` and its secrets need you.
4. **Duplicate and name decisions.** The Hive pair, plus 7 name mismatches, are
   waiting for you.

## 6. Security and publishing concerns

- **No secrets are in the website code.** The admin page uses your normal sign-in
  and a database function that returns counts only to listed admins. The
  directory-verification workflow has no database secrets at all.
- **The service-role key is very powerful.** Keep it only in
  `.env.importers.local` (git-ignored) and the protected GitHub environment.
- **Some directory employers may not suit students.** The random sample included,
  for example, a cannabis company and an addiction-treatment provider. Registration
  is harmless (disabled), but choose deliberately which employers you seek
  permission from.
- **Listings can be held.** Listings on a board that drops to zero student roles
  stay visible until `close-held` is run with evidence. This is the price of never
  closing jobs by mistake.
- **Prepared config files are harmless.** `config/internship-pipeline.directory.json`
  and `config/internship-directory-source.json` contain no secrets. Committing them
  is fine.

## 7. Can the whole system safely run automatically?

**Technically, it is ready to be tested; it should not run automatically yet.**

- **Safe already:** it is paused by default, needs explicit permission per employer
  or source, and has rate limits, batch limits, leases, audit logs and an emergency
  publishing stop.
- **Still missing:**
  - a test-project run of 0006;
  - one employer with documented permission;
  - a supervised first batch;
  - your explicit go-ahead to enable the schedule.

## 8. Exact steps to activate (in order)

Commands run in Terminal from `/Users/karthikmachina/Desktop/applyra`. Never paste
keys into commands, chat or files other than `.env.importers.local`.

1. **Read the results.** Open `reports/directory-verification/summary.md`. Decide on
   Hive: if one board belongs to the company you mean, add it to
   `config/internship-directory-resolutions.json` (the file shows the format).
2. **Test project first.** In a *separate* Supabase test project's SQL Editor, run
   migrations `0003` → `0006` in order.
3. **Point the scripts at the test project.** Put the test project's
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.importers.local`, then:
   ```sh
   npm run internships:pipeline -- status
   ```
   Expect `"migration0006":true`, `"importsPaused":true` and `"publishingPaused":true`.
4. **Record your review of the directory licence** for metadata discovery only. Use
   your own name and an expiry date within a year:
   ```sh
   npm run internships:directory:verify -- --prepare-only --export-config config/internship-pipeline.directory.approved.json --approve-discovery-by "Your Name" --discovery-expires 2027-05-12
   npm run internships:pipeline -- validate-config --config config/internship-pipeline.directory.approved.json
   ```
5. **Register the boards (metadata only).** Every board stays disabled:
   ```sh
   npm run internships:pipeline -- configure --write --config config/internship-pipeline.directory.approved.json
   npm run internships:pipeline -- resume --imports --write --reason "Test: register directory boards (all disabled)"
   npm run internships:pipeline -- discover --write --source-limit 12
   npm run internships:pipeline -- status
   ```
   Expect 130 boards and 0 authorized boards.
6. **Authorize one employer you have written permission from.** Create
   `config/internship-board-policies.json`:
   ```json
   {"version":1,"sources":[],"boards":[{"provider":"ashby","boardId":"BOARD_ID","enabled":true,"blocked":false,
    "policy":{"status":"approved","scope":"all_records","discover":false,"apiAccess":true,"store":true,"publish":true,
    "evidence":"Where the written permission is kept","reviewedBy":"Your Name","expiresAt":"2027-05-12T00:00:00Z"}}]}
   ```
   Then run:
   ```sh
   npm run internships:pipeline -- configure --write --config config/internship-board-policies.json
   npm run internships:pipeline -- run --write --board-limit 1
   ```
   The listings are now stored but **not shown**, because publishing is still
   paused (the run summary reports them as `withheld`). After checking them in the
   Table Editor, turn publishing on (an explicit, recorded action):
   ```sh
   npm run internships:pipeline -- resume --publishing --write --reason "Reviewed first batch"
   ```
   Then check the test site's `/internships` page.
7. **Try the emergency stop:**
   ```sh
   npm run internships:pipeline -- pause --publishing --write --reason "Test emergency stop"
   ```
   The new listings should disappear and Stripe should stay. Turn it back on with
   `resume --publishing --write --reason "..."`.
8. **Production (with a fresh backup):** run `0006` in the production SQL Editor,
   switch `.env.importers.local` to production, and repeat steps 3–6.
9. **Admin page:** in the SQL Editor, run the line below (replace `YOUR_EMAIL`),
   then open `/dashboard/pipeline`:
   ```sql
   insert into public.pipeline_admins(user_id, note) select id, 'founder' from auth.users where email = 'YOUR_EMAIL';
   ```
10. **GitHub (when ready):**
    - Commit and push to your feature branch.
    - In GitHub → Settings → Environments, create `internship-imports` with the
      secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
    - Run **Automated internship pipeline** with mode `status`.
11. **Only with your explicit approval:**
    - Uncomment the two `schedule` lines in `.github/workflows/automated-internships.yml`.
    - Set the repository variable `APPLYRA_PIPELINE_ENABLED=true`.
    - To stop at any time: set `APPLYRA_PIPELINE_PAUSED=true`, or run mode `pause`.
12. **Optional:** the same approval process applies to unattended directory checks,
    using `.github/workflows/verify-employer-directory.yml` and the variable
    `APPLYRA_DIRECTORY_VERIFY_ENABLED=true`.

## 9. The one most important next action

**Get documented permission to republish listings from your first one to three
employers.** Good candidates are among the 44 boards with student roles today,
for example the pilot companies in `reports/ats-directory-pilot.md`.

Everything else (migration 0006, configuration, scheduling) is ready, or can be
done in under an hour. Without at least one permission, the automation can verify
employers but will never publish a single new internship. While you wait on
replies, do steps 2–5 in a Supabase **test** project.

---

### Files added or changed this session

- **New code and tests:**
  - `scripts/internships/directory-verify.mjs`
  - `scripts/internships/directory-source.mjs`
  - `scripts/internships/pipeline-summary.mjs`
  - `scripts/internships/tests/directory-verify.test.mjs`
  - `scripts/internships/tests/pipeline-ops-db.test.mjs`
  - `scripts/internships/tests/operations.test.mjs`
  - `supabase/migrations/0006_pipeline_operations.sql`
  - `src/app/(app)/dashboard/pipeline/page.tsx`
  - `src/components/admin/pipeline-overview.tsx`
  - `.github/workflows/verify-employer-directory.yml`
- **New config:**
  - `config/internship-pipeline.directory.json`
  - `config/internship-directory-source.json`
  - `config/internship-directory-resolutions.json`
- **Changed:**
  - `scripts/internships/pipeline.mjs` (0006 entry point, pause, zero-match path,
    new commands, status, exit rule)
  - `scripts/internships/backend.mjs` (allows the one new RPC path)
  - `scripts/internships/directory.mjs` and `scripts/internships/source-policy.mjs`
    (allowlist cap 100 → 1,000; display names may only change case or spacing)
  - `scripts/internships/tests/pipeline.test.mjs`
  - `.github/workflows/automated-internships.yml`
  - `package.json` (three npm scripts)
  - `supabase/README.md`
  - `docs/automated-internship-pipeline.md`
- **Untouched:** migrations 0001–0005, the Greenhouse/Lever/Ashby importers, the
  internships page and every other existing website page.
