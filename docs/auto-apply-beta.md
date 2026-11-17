# Private Auto-Apply Beta

This is a local implementation, not a deployed beta. Separately approved local
pilots have now tested a real Browser Use viewer and partial factual autofill on
a real Palantir Lever form, using read-only account access and isolated local
application state. See [the real application test record](./real-application-test.md)
for evidence and limits. These pilots did not activate the production beta, submit
an application or make AI calls. The internship importer, its workflows and
migrations 0001–0009 are unchanged.

## What it does

Supported listings can show an **Apply with Applyra** button. It leads to
`/auto-apply?job=<listing id>`, where an approved, signed-in student can:

1. Choose a saved résumé (primary by default), or none if the employer allows it.
2. Have the public form inspected. Nothing about the student is entered or sent.
3. Review every question: the saved answers Applyra will enter, and the decisions
   only the student can make (legal, consent, demographic, essays).
4. Optionally request a Luna draft, then edit, approve or reject it.
5. Authorize sharing for this one application.
6. Let the backend fill the form in an isolated cloud browser.
7. Explicitly take control of that browser, review, and submit personally.

The backend never submits an application.

## Who can use it

- **Approved testers only.** Access needs a signed-in account with a verified
  email address **and** an unexpired, unrevoked entry in
  `public.auto_apply_beta_allowlist` (migration 0010). This is checked by the
  backend on every request.
- **You approve testers.** Use the statements in
  `supabase/review/auto_apply_allowlist_manage.sql` in the SQL editor. The
  backend can read the list but cannot change it.
- **There is no shared password.** The earlier shared password is retired and
  grants nothing: the unlock endpoint always answers "retired", and any stored
  hash is ignored. You can delete the `AUTO_APPLY_BETA_PASSWORD_HASH` line from
  `.env.auto-apply-password.local`. Keep `AUTO_APPLY_IP_PEPPER`.
- **No switch opens the beta to everyone.** The backend refuses to start if
  `AUTO_APPLY_DISABLE_PASSWORD=true` or `AUTO_APPLY_TRUST_PROXY=true` is set.
- **The button is hidden by default.** The website only shows it when built
  with `NEXT_PUBLIC_AUTO_APPLY_ENABLED=true`. That controls visibility only.

## Security controls

**Requests**
- Every request verifies the Supabase user with `getUser(jwt)`, then the
  allowlist, before any request body is read.
- Bodies are limited to 64 KB, or 8 MB for a cover-letter upload by an approved
  tester.
- Limits per client address apply before authentication: 300 requests a minute,
  and 30 failed sign-ins per 15 minutes. Per-user limits apply after.
- `GET /healthz` returns `{"ok":true}` and nothing else.

**Client address behind a proxy**
- Set `AUTO_APPLY_TRUSTED_PROXY_HOPS` to the number of trusted proxies directly
  in front of the backend. `0` means none, and `X-Forwarded-For` is ignored.
- With `1`, the last entry of `X-Forwarded-For` is used. That is the entry your
  platform's proxy appends. Entries supplied by the client are never trusted.
- A request that doesn't match the configured setup is refused.
- The setting is required whenever the backend listens on a non-loopback
  address. Confirm how your host's proxy writes `X-Forwarded-For` before
  choosing the number.

**The cloud browser**
- One guard covers the whole browser context: every tab, popup, frame, reload
  and redirect. Nothing in the browser is ever unguarded.
- Before the student takes control, there is exactly one tab. Any other page is
  closed at once. No form can be submitted and only reads, plus the authorized
  résumé upload, leave the browser.
- After the student explicitly takes control, the guard switches policy instead
  of being removed. Submission is allowed, in any tab and after any navigation,
  but the browser can only reach the employer's application site and its
  CAPTCHA and font hosts.
- Upload destinations are explicit host names. Greenhouse's observed storage
  host is listed. Ashby's is not confirmed yet; add it with
  `AUTO_APPLY_EXTRA_UPLOAD_HOSTS` once it has been observed.

**The live browser link**
- Browser Use's live link is a credential: anyone holding it can use the
  browser. A read-only viewer option is not a security boundary.
- The link is released only to the attempt's owner, only after their explicit
  takeover, and only on request. It is never stored, logged or included in any
  other response.
- Browsers close after 8 minutes at most, and on finish, cancel, error or
  shutdown.

**Consent records**
- Three student decisions are written to `public.auto_apply_consent_records`
  before they take effect: AI processing, sharing authorization, and taking
  control of the browser. If the record can't be written, the action doesn't
  happen.
- A record holds the student, the attempt, the employer and application, the
  time, the consent wording version and a small scope. The scope holds
  identifiers, hashes and counts only. For AI-written answers the student
  approved, it holds the question and a hash of the approved text.
- No answers, résumé contents, tokens or browser links are stored.
- Records can't be edited by anyone. Students can read their own. They are
  deleted with the account, or after 24 months by backend maintenance. Change
  the retention period in migration 0010 before applying it if you want a
  different one.

**Answers**
- Every saved answer Applyra will enter is shown before authorization, and only
  exactly that answer is entered. A changed profile needs a new authorization.
- Legal, consent and demographic questions are entered only from the student's
  explicit answer for that application. AI is never used for them.
- AI drafts are never entered before the student approves the exact text.

**Reliability**
- A refused browser start uses no quota. The three browser quotas move together
  or not at all.
- Attempts interrupted by a crash, restart or lost browser are returned to the
  student as "needs attention" instead of staying locked.
- An expired lease that still records a cloud browser is not taken over until
  that browser is confirmed stopped.
- Logs are structured and contain a fixed set of short fields: event, route,
  status, duration, error code and a pseudonymous user reference. No addresses,
  bodies, answers, tokens or links.

## Known limits

- **Pause-and-resume for CAPTCHA or login is not built.** A bot wall during
  inspection or fill still stops the attempt. The student can use the employer
  link instead. Building the full handoff is a separate milestone.
- **The 8-minute browser lifetime includes fill time.** It cannot be extended.
- **Normal production operation remains unverified.** A restricted local adapter
  verified partial filling and the provider-visible context on one real Lever
  form. CAPTCHA recovery, the normal backend's context selection, Ashby submission
  after blocked autosave, and Ashby's upload host remain unverified. No real
  application submission was tested.
- **One instance only.** Jobs, uploaded cover letters and browser handles live
  in the process's memory.
- **The service-role key is on the backend host.** Code limits it to the beta
  control tables, but the host must be treated as sensitive.
- **Board IDs are matched case-sensitively,** so some Ashby listings are
  reported as unsupported.
- **Cover-letter PDFs** generated from text support one page of ASCII.

## Local checks (no credentials or paid calls)

Use Node 24 or newer and local Chrome.

```sh
npm ci
npm run auto-apply:test
node --test scripts/tests/*.test.mjs scripts/browser-use-test/real-forms/tests/*.test.mjs
npm run internships:test
npx tsc --noEmit
npm run lint
npm run build
```

## Activating in TEST (owner action required)

1. Confirm the TEST project and that migrations 0001–0008 are installed there.
2. In the TEST SQL editor, run `0009_private_auto_apply_beta.sql`, then
   `0010_auto_apply_access_and_consent.sql`.
3. Run `supabase/review/auto_apply_beta_verify.sql` and
   `supabase/review/auto_apply_0010_verify.sql`, and compare with the expected
   results written in each file.
4. Approve a synthetic test student with statement A in
   `supabase/review/auto_apply_allowlist_manage.sql`. The account needs a
   verified email.
5. Copy the example and fill in **TEST** values in your editor:

   ```sh
   cp config/auto-apply.env.example .env.auto-apply.local
   chmod 600 .env.auto-apply.local
   ```

   Set `AUTO_APPLY_ENABLED=true` and keep `AUTO_APPLY_ALLOW_LIVE=false`.
6. Start the backend with `npm run auto-apply:serve`.
7. For the local website, add to a Git-ignored frontend env file, then restart
   `npm run dev`:

   ```
   NEXT_PUBLIC_AUTO_APPLY_ENABLED=true
   NEXT_PUBLIC_AUTO_APPLY_API_URL=http://localhost:8788
   ```

8. Sign in as the synthetic student and check: an unapproved account is
   refused, résumé choice, saved-answer list, drafts, authorization. Real
   employer access stays off while `AUTO_APPLY_ALLOW_LIVE=false`.

## Hosting later (separate approvals)

- One always-on Node instance behind the platform's HTTPS, never autoscaled.
- Set `AUTO_APPLY_HOST=0.0.0.0`, `AUTO_APPLY_TRUSTED_PROXY_HOPS`, and HTTPS-only
  `AUTO_APPLY_ALLOWED_ORIGINS`. The backend refuses to start otherwise.
- Point the platform's health check at `/healthz`.
- Keep secrets in the host's secret manager and set provider spend limits.
- Rebuild the website with the two `NEXT_PUBLIC_` values and deploy it only
  after approval.

## Costs

- Luna: $0.10 per million input tokens and $0.50 per million output tokens
  (checked 15 November 2026). An essay draft is well under a cent.
- Browser Use: about $0.001 per minute at the rate observed in testing. Quotas
  cap usage at 20 browser starts a day, each 8 minutes at most.
- Hosting is not priced or provisioned.

## In-app Live Browser

The authenticated `/live-browser` page embeds the existing browser after explicit student takeover. See [Live Browser](./live-browser.md) for access controls, lifecycle handling, free local verification and remaining cloud-pilot limitations.
