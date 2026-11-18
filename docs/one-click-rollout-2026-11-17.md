# Owner-only one-click beta rollout

Owner explicitly approved the migration, owner-only backend, 30-second worker schedule, and Firebase release on November 17, 2026 (Pacific time). The approved legal wording and Google-derived profile clarification are published. This approval does **not** authorize a real-employer submission or stand in for the student's own application permissions.

## Installed and independently checked

- MAIN migration 0012 from local commit `7d6cca5`: 57/57 installation checks and 19/19 independent verification checks passed. Existing protected rows and RLS policy fingerprints matched before commit, including all 1,865 internships, accounts, profiles, résumé metadata and bookmarks.
- `apply` and `apply-test-receiver` deployed to MAIN. All 15 managed settings matched the intended configuration by digest. The temporary plaintext deployment files were removed after verification.
- Backend scope is the owner's existing account only, with existing beta access required as well. Real-employer submission is `held`. The owner must sign in and save their own standing permissions; none were granted by the operator.
- One concurrent browser globally, eight minutes per browser, at most three browsers per run, 40 reserved minutes per user/global day, and ten applications per user day. These are operational limits, not a hard monetary cap on provider charges or traffic.
- The Vault worker secret matches the deployed secret. `aplyvio-apply-tick` runs every 30 seconds. An authenticated idle tick returned `kicked: 0`; unauthenticated access returned 401. There were zero production application runs and zero standing-permission rows at verification.
- Firebase Hosting release `1794961318776000`, version `42ca8f0678b82b90`. The eight checked public routes returned HTTP 200, including `/in-progress`, `/live-browser`, `/apply-test`, `/privacy` and `/terms`. All 11 scripts referenced by `/in-progress` matched the tested production export byte for byte. No TEST reference was present in the checked pages.

## Tests and remaining production check

TEST passed 24/24 deployed-backend checks and 6/6 website checks. These include controlled-form receipt/résumé integrity, missing-question resume, CAPTCHA flow, duplicate prevention, cancellation and confirmed browser cleanup. A real employer form was filled with synthetic TEST data and held with zero submissions. Two controlled TEST E2E runs cost $0.0043 each. Additional free receiver checks covered actual body size and bounded field metadata; the final deployed TEST receiver returned a matching synthetic résumé hash receipt.

The final free Auto-Apply suite passed 76/76 after deployment. The production public internship query returned HTTP 200 in a single 357 ms probe; that is a health check, not a performance benchmark. Browser Use independently reported zero active sessions and a balance of approximately $0.92.

The owner subsequently signed in, saved their own standing permissions and completed the required contact email and degree level. Read-only checks confirmed all required profile fields are present; the operator did not grant permissions or fill profile values. The owner then initiated Automatic submission on the controlled practice form. Independent read-only checks passed: Submitted, exactly one submit click, one browser, a fresh server receipt for the correct variant, matching original résumé hash, owned/nonempty résumé, a consent record, released browser and zero active provider sessions. Runtime was 45.8 seconds; the database's rounded browser charge was $0.0010. The private verification receipt is `reports/main-oneclick-practice-verified.json`.

The owner subsequently completed both remaining production practice cases on the website and reported that they worked flawlessly. Independent backend checks also passed:

| Controlled practice | Result | Runtime | Rounded database browser charge |
| --- | --- | --- | --- |
| Automatic | Submitted once; matching fresh résumé receipt | 45.8 seconds | $0.0010 |
| Unanswered question | One student answer saved; Submitted once; matching fresh résumé receipt | 82.8 seconds | $0.0021 |
| CAPTCHA | Server-confirmed CAPTCHA; Submitted once; matching fresh résumé receipt | 63.6 seconds | $0.0020 |

Each used one browser and released its worker browser reference. Final independent provider status reported zero active sessions. Provider balance decreased from $0.9201335328 before these practices to $0.9144334743 afterward (approximately $0.0057); the database cost figures above are rounded and can precede final provider settlement. No additional browser was launched by the verification scripts. Private receipts are saved under `reports/main-oneclick-practice-*-verified.json`.

The browser-control host was unavailable in this agent session, so signed-in UI interaction, the missing answer and CAPTCHA completion were performed by the owner. No owner's consent, answers or identity were simulated. These results cover Aplyvio's controlled forms, not a MAIN real-employer application. Real-employer submission remains held; a specific real-employer submission requires separate owner approval. No MAIN real-employer test or submission was performed during these checks.

## Backup and recovery

Verified logical archive: `backups/main-pre-0012-2026-11-17T2354Z.dump`. SHA-256: `37cd4bfc7908607c490ce2a522b8bfa971ad0a473163d746d75d19acbe95e89d`. The archive is Git-ignored with owner-only permissions; its receipt is `reports/main-backup-verified.json`. Archive readability and critical snapshot row counts were verified. No restore was attempted. The database archive contains Storage metadata, **not Storage file bytes**, and does not replace backups of platform configuration, secrets or role setup.

For an approved emergency rollback, first inspect and cancel any active owner runs through the app and independently confirm their cloud browsers stopped. `APPLY_ENABLED=false` blocks new student requests but is not an in-flight worker kill switch. Then disable new requests, remove the worker schedule with the existing cron helper, and revert Firebase through release history as needed. Preserve run/consent evidence. Do not drop the new tables or restore this archive without a separately reviewed recovery decision; the migration rollback helper refuses submitted/uncertain history by default.

No importer settings, employer-board expansion, GitHub schedule, or production internship data were changed for this rollout. Only the migration was committed; no code was pushed or merged.
