# Live Browser latency review — November 15, 2026 (Pacific)

**Latest status, November 16:** the full 180-action free rehearsal and 49 safety tests passed. The single explicitly approved paid attempt failed native visual-marker calibration, then stopped safely: **31.77 seconds total, $0.001 actual charge, zero active sessions independently confirmed**. No cloud latency comparison was obtained and no retry is authorized. See [the actual result](live-browser-latency-result-2026-11-16.md). The sections below preserve the earlier review/pre-approval protocol.

Status: local improvements implemented and free tests run. No paid session, MAIN connection, employer interaction, deployment or provider migration was performed for this review. Real cloud interaction latency remains unmeasured.

## Findings

The path is `student → Browser Use official liveUrl → managed browser → provider capture/transport → student`. The iframe directly loads the provider URL. Applyra's Node backend authorizes access and returns metadata; it does not proxy, transcode, poll screenshots or forward keystrokes. This matches the [official embedding approach](https://docs.browser-use.com/cloud/browser/live-preview).

Two latencies must be separated:

- **Input latency:** local input to the remote browser receiving/handling it, including network transit and remote event-queue contention.
- **Visual latency:** remote DOM change/paint to the student seeing it, including capture cadence, encoding, buffering, network transit and client decoding/compositing. A delayed picture can make an already-processed input look unresponsive.

The old iframe was stable during normal countdown/metadata updates: the baseline test observed zero document reloads over a heartbeat. React rerenders alone did not reset its connection. However, the visibility handler explicitly destroyed the iframe whenever the document became hidden. Returning waited for the next metadata poll and requested the private URL again. This is a proven reconnect problem, not proof of the cause of steady scrolling lag.

The previous real-employer pilot additionally read `window.scrollY` once per second until it detected student input, then waited 45 seconds without page operations. That was diagnostic polling in the private pilot adapter, not the normal production worker. The normal worker finishes filling before takeover and does not continuously type, scroll, inspect or evaluate afterward. Its network guard and cleanup connection must stay active; disconnecting CDP would sacrifice protection and is not an appropriate optimization.

Most likely remaining cause of sustained lag: provider/network capture-to-display delay, possibly compounded by a large remote screen, client decode work or RTT. This is an inference; no native-versus-embedded cloud timing has established the dominant component. The old screen dimensions were unspecified, so their actual size cannot be inferred from an API example.

## Changes

- The provider iframe is a memoized component with stable callbacks. A one-second countdown updates its own small component, not the entire page.
- Metadata equality ignores unused answer/draft revisions while retaining application identity, browser identity, connection state, expiry, status and target changes. Security checks still run every five seconds; their results are not in the input/stream path.
- Hidden/visible transitions retain the same iframe and URL. The frame is hidden and inert while the page is hidden or access is being revalidated. On return, an older request is aborted and a fresh ownership/access check runs before input is enabled. Background checks continue subject to browser timer throttling.
- **Check connection** revalidates the existing session without navigating the viewer. **Reload viewer** is a separate, intentional document reload, allowed only after fresh access validation. Neither creates a browser.
- Obsolete requests are aborted and metadata/viewer-link requests have an eight-second deadline instead of inheriting the two-minute action timeout. Revocation, auth errors, expiry, cancellation, account changes and browser changes still remove the frame. No automatic new-session retry was added.
- New browser requests explicitly select a fixed 1280×800 screen; newly created Playwright contexts use the same viewport at device scale 1. Existing explicit pilot settings are preserved. There is no resizing during human control. The [API documents screen dimensions and `allowResizing`](https://docs.browser-use.com/cloud/api-v4/browsers/create-browser-session).
- The worker rejects inspection and autofill for an attempt already in manual takeover. Repeated takeover is a no-op, with no repeated page evaluation. The auth, consent, network and API-stop paths remain intact.

These remove avoidable local work and reconnects. They do not change Browser Use's encoder, frame rate, buffering or network transport, and cannot promise native-browser responsiveness.

## Free measurements

`node scripts/auto-apply/check-viewer-performance.mjs --label=after --assert-improved`

The harness runs the actual static Applyra page in local Chrome. Auth, backend and provider transports are fully mocked. It uses no env credentials, real accounts, Supabase connections or paid API. Native here means the **local probe document opened directly**, not Browser Use's real native stream.

Recorded before/final-after results:

| Measurement | Before | After |
| --- | --- | --- |
| Iframe reloads during a steady heartbeat/countdown | 0 | 0 |
| Iframe reloads across three simulated visibility returns | 3 | 0 |
| Resume-to-mock-ready per visibility return | about 4.0–5.0 s | about 0.19–0.20 s |
| Typed probe text retained across visibility transitions | No | Yes |
| Viewer reload from a routine connection check | 1 | 0 |
| Local click event → paint-opportunity median, embedded | 30.7 ms | 30.3 ms |
| Local typing event → paint-opportunity median, embedded | 22.6 ms | 23.1 ms |
| Local scroll event → paint-opportunity median, embedded | 16.8 ms | 16.8 ms |

The after-run direct probe medians were 32.1/24.2/16.8 ms for click/typing/scroll. Each category had eight samples. These are event-to-two-animation-frame timing proxies, not screen-photon measurements or remote input latency. Small differences and tail outliers are not evidence that embedding speeds up the stream. The resume measurement includes a 150 ms settling allowance and simulates the visibility event; it does not model browser background throttling or provider reconnection. Fresh reruns will vary.

Reports are outside Git: `/private/tmp/applyra-viewer-performance-before.json` and `/private/tmp/applyra-viewer-performance-after.json`. The harness also verifies revocation and expiry remove the frame and explicit reload is deliberate. It never stores viewer URLs, tokens or user data in reports.

Still requiring a paid experiment: actual cloud click/scroll/key response, first streamed frame, capture rate, buffering/stalls, real network reconnects, remote viewport dimensions, and region/network effects. The earlier 36.5-second Palantir autofill-ready time is workflow setup time, not interaction latency.

## Controlled same-session native/embedded experiment

The non-executing specification is `config/live-browser-latency-pilot.json`; its paid approval is **false**. This is a design and probe, not an executable paid runner. Do not run the old personal-account pilot as a substitute: it accesses MAIN, uses personal data and polls CDP.

1. Run the free preflight below, then obtain explicit approval for one synthetic-only session, maximum eight minutes, proposed $0.05 budget, no purchases, AI, recording, MAIN or employer access. The free read-only account endpoint checks key validity, available credit and active-session count; it does not create a browser or independently establish an account-specific billing rate. Consume one create attempt before the request; an ambiguous failure must not create a replacement or be retried by restarting the runner.
2. Serve `scripts/auto-apply/tests/cloud-latency-probe.html` through the existing controlled-form routing boundary. The older `viewer-probe.html` remains a local DOM/mock probe only. Use one fresh browser and fixed 1280×800 screen, no proxy, same machine/network/client zoom throughout. Keep all remote requests restricted to the probe; preserve the context guard and API timeout/cleanup.
3. Obtain explicit student takeover through the existing authenticated consent path. Pause remote Playwright mutations. Diagnostic instrumentation is separately scoped: passive event timestamps/counters and either student inputs or explicitly authorized client-viewer inputs; never simultaneous automation and human control.
4. Compare **A native → B embedded → A native**, sequentially using the **same cloud browser and official URL**. Close the inactive viewer client before connecting another; never stop/recreate the cloud browser between arms. This avoids duplicate screencasts, input competition and visibility-return confounding. Use a temporary browser context and keep private URLs in memory. The native window is a diagnostic exception, not a change to the student flow.
5. After warm-up, collect 20 clicks, 20 scroll actions and 20 keystrokes per arm, with sequence markers in the synthetic probe. Match the remote viewport and device scale. Use the same action cadence. Record browser/client versions, actual dimensions, network/VPN conditions and client/remote RTT.
6. Separate local input timestamp, remote handler timestamp and first client-visible matching marker. Calibrate the two clocks with minimum-RTT samples and report offset uncertainty. Record both remote event-queue time and total input-to-visible-response. A document `load` event is **not** first-stream-frame readiness.
7. Observe visible frame transitions in a cropped synthetic-only region. Report median/p95 latency and intervals/stalls, with sampling-rate error bounds. Do not infer provider buffer depth from sparse screenshots. Capture cadence and decode timing remain unknown unless the provider exposes supported metrics. Any screenshot sampling overhead must be the same in both arms and reported. No HAR, traces, omnibox screenshots or credential-bearing URLs may be saved.
8. Test a deliberate viewer reconnect once, separating session/auth-check time from document readiness and first visible stream frame. Keep the same cloud session. Test lower resolution or another region/provider only in a separately approved experiment; do not change several variables at once.
9. Stop by API in `finally`, including failures. Verify provider stopped state and report final billed cost. Do not submit anything or keep an idle paid browser open for further analysis.

If native and embedded are similarly slow while remote event handling is fast, investigate provider capture/transport/decoding. If only embedding is slow, investigate focus, client layout/compositing, viewport scaling and connection churn. If remote events themselves arrive late, investigate RTT/input transport and remote resource contention. No result is assumed in advance.

## Supported settings and alternatives

The public Browser Use viewer guide documents embedding and UI/read-only controls; the create API documents dimensions. No documented public low-latency/FPS/quality/codec flag was found in the reviewed pages. Hiding toolbar UI is not a demonstrated streaming optimization. Faster agent models do not accelerate this manual viewer path. Do not add undocumented query parameters.

[Browser Use regional docs](https://docs.browser-use.com/cloud/eu-deployment) distinguish US and Frankfurt endpoints and regional keys. Proxy exit country does not select browser compute location. No region or credentials were changed. The fixed smaller capture may trade detail for reduced work; readability and actual stream latency still require a cloud test. Choose a browser near the **student** for manual interaction and co-locate the automation worker for automation RTT; measure both paths.

The following are documentation-based candidates, not measured comparisons. No provider's responsiveness, uptime or SLA has been independently established here.

| Option | Integration / direct interaction | Security, reliability and latency considerations | Published cost basis |
| --- | --- | --- | --- |
| Browser Use (current) | Existing CDP worker and direct official iframe | Lowest migration risk. Current viewer URL is a control credential; documented read-only UI is not server authorization. First run the same-session A/B test. | Account-specific browser-hour rate plus applicable traffic. Use actual account billing; previous pilot totals are not a universal price quote. |
| Browserbase | Documented interactive iframe and CDP; selectable US West/East, Frankfurt and Singapore regions | Good next comparison because iframe embedding and regions are explicit. Retain backend ownership, URL secrecy, consent and network guards. Desktop input is documented; mobile keyboard requires additional handling. No measured latency win is claimed. | Free: 1 browser hour; Developer $20/month includes 100 hours, then $0.12/hour; proxy/additional feature charges apply. [Live View](https://docs.browserbase.com/platform/browser/observability/session-live-view), [regions](https://docs.browserbase.com/optimizations/latency/multi-region), [pricing](https://www.browserbase.com/pricing). |
| Cloudflare Browser Run Live View | CDP/Playwright plus generated hosted `tab` viewer URLs | Candidate, not a drop-in iframe replacement. Verify embedding/CSP, input behavior and signed-URL authorization before adopting. Live View is marked beta; global infrastructure alone does not prove lower student latency. URLs have a connection-start expiry distinct from session duration. | Free: 10 browser minutes/day, 3 concurrent sessions. Paid includes 10 hours/month, then $0.09/hour, with concurrency and Workers-plan costs. [Live View](https://developers.cloudflare.com/browser-run/features/live-view/), [pricing](https://developers.cloudflare.com/browser-run/pricing/). |
| Kernel | Documented iframe and CDP; scoped read/control viewer links with TTL and playback-state messages | Worth a later trial for connection/playing/failure telemetry and explicit viewer scopes. URLs remain credentials and have documented revocation limits. Validate image/version, region availability and input path; do not assume vendor speed claims apply. | Free base plan with $5 monthly credits, then memory-time usage at $0.0000166667/GB-second (about $0.06 per billable GB-hour); region/GPU capabilities may require higher tiers. [Viewer](https://www.kernel.sh/docs/browsers/live-view), [pricing](https://www.kernel.sh/pricing). |
| Student-local extension | Native input in the student's employer tab, with an Applyra side panel or controlled extension bridge | Avoids remote capture/stream latency. Requires installation, narrow per-site permissions, secure account binding, safe file handling, store distribution and browser-specific maintenance. A normal website cannot assume an employer permits iframe embedding; this is a different UX, not an implemented inside-page viewer. | No cloud-browser time for manual browsing; substantial implementation, support and security-review cost; the student’s machine must be online. This is an architecture assessment, not a benchmark or proposed migration. |

Recommendation: validate the improved current integration natively versus embedded first. If the provider path remains the bottleneck, trial Browserbase next with the same controlled probe, then consider Kernel's observability and Cloudflare's economics. Do not migrate or purchase services based on unmeasured latency claims.

## November 16 controlled-pilot preflight and approval scope

**At this pre-approval checkpoint, no paid execution had taken place.** `paidExecutionApproved` remains false as the safe default. The JSON is a specification, not a paid launcher; the preflight scripts cannot launch a cloud browser. The later runner uses a separate one-use owner approval receipt and requires a successful same-code free orchestration report. That one paid attempt is now completed and failed calibration; see the latest result above. Do not substitute an old personal-account runner or reset the consumed receipt.

Free preparation commands:

```sh
node scripts/auto-apply/latency-preflight.mjs
npm run auto-apply:test
node --test scripts/browser-use-test/real-forms/tests/*.test.mjs
node scripts/auto-apply/check-viewer-performance.mjs --label=approval-preflight --assert-improved
npx tsc --noEmit
npx eslint scripts/auto-apply/latency-preflight.mjs scripts/auto-apply/tests/latency-pilot.test.mjs
```

The preflight pins both public and backend configuration to TEST, verifies the existing fictional TEST student using the publishable key, independently verifies that user's token, and reads the existing beta-access decision. That single read-only `STABLE` RPC uses the TEST-bound backend credential because the function is intentionally unavailable to students. It does not read profiles or files, grant access or write application data. Login itself can update TEST Auth sign-in metadata/audit logs. The misleading personal `TEST_STUDENT_*` credentials are never used. The script never parses production `.env.local`; it only hashes the file. Cloud-key file permissions are restricted to owner-only and all credential files must be ignored and untracked. Report: `/private/tmp/applyra-latency-preflight.json`, mode 600, with safe checks and source fingerprints only.

The free cloud check is **GET billing/account only**. No POST /browsers, agent tasks, OpenAI calls or paid sessions are made. The normal TEST backend remains `AUTO_APPLY_ALLOW_LIVE=false` with disabled paid credentials. After approval, only an isolated pilot process may receive the cloud key. Use the real TEST login/access gate plus an in-memory pilot application/session and local consent receipt; do not enable ordinary employer endpoints or write MAIN. Consent must come from the student's actual unchecked takeover control, not a forged click receipt. Diagnostic client-viewer input is a separate part of the requested approval.

### Exact paid scope after approval

- One create **attempt**, including ambiguous errors, no replacement. Fixed 1280×800, device scale 1, no proxy, persistent profile, CAPTCHA solving, extensions, recording, résumé or AI. The marker must match `APPLYRA-LATENCY-SYNTHETIC-V1` before input.
- Remote fixture served by Playwright's existing permanent pilot boundary at `https://latency.applyra-test.invalid/synthetic-form`, without an external web server. Only the exact fixture GET may be fulfilled. No upload is authorized; all other HTTP destinations/methods and remote WebSockets remain blocked after takeover. The form also has `connect-src 'none'` and `form-action 'none'`, no submit button or submission endpoint. Provider infrastructure necessarily carries the synthetic stream; this is not an offline test.
- Preliminary embedded authentication/takeover warm-up is excluded from measurements. Close that viewer client, then measure **native A1 → embedded B → native A2**, using the same existing private official viewer URL and cloud browser. A native diagnostic window is the only exception to the normal inside-Applyra experience. Close each viewer before opening the next; never stop/recreate the cloud browser between arms. Keep local dimensions/zoom/network constant and record the actual iframe bounds and any scaling. Do not automatically approve takeover on the student's behalf.
- Target 20 clicks, 20 scroll gestures and 20 typed characters per arm, spaced at least 500 ms apart; total up to 180 actions. Inputs go through the local native/embedded viewer, never remote `page.click/fill/scroll` during takeover. Use synthetic characters only. Test one deliberate viewer reconnect on the same cloud browser. Finish data collection by 440 seconds, request stop no later than 470 seconds, with the provider timeout set to eight minutes. Do not extend time to collect missing samples; report partial/censored samples.
- Keep the known provider ID separately in memory as soon as creation returns. `finally` and SIGINT/SIGTERM cleanup must PATCH STOP and independently GET stopped status, with bounded retries, including CDP failures. The existing driver retries STOP three times, but removes its active handle after an unconfirmed stop; retain the ID so `stopOrphan` can retry independently. Do not rely on the generic helper's best-effort `stop()` as proof. A process kill or ambiguous create failure with no returned ID can leave only the provider's eight-minute timeout as protection. Never claim cleanup confirmed in that case.
- A process-level create limit does not survive restarting a script. Before the eventual paid create, consume a private single-use attempt receipt outside Git, keyed to this approval. If that receipt exists or a browser is already active, stop rather than retry/create. This is an execution gate still to be wired into the measurement orchestration, not a feature of the existing JSON file.

### Measurement interpretation

The new probe emits passive sequence IDs and event-handler timestamps without storing typed values, plus a 12-bit black/white response marker, four fixed colored anchors and a 10 Hz alternating liveness square. Measure the **streamed marker in the local viewer**, not just the DOM over CDP. Cropped synthetic-only screenshots may be decoded in memory; never save viewer URLs, omnibox screenshots, videos, HARs, traces, tokens or session identifiers in the report.

Use a monotonic local timestamp immediately before dispatching each viewer input. Record start/end times of each captured client crop; target 20 Hz, but report the actual cadence and capture overhead. The last nonmatching and first matching frame bracket the visible response. Report interval bounds and median/p95 only for matched samples; timeouts are censored, not zero. The achievable precision is limited by screenshot capture/compositor timing. These are client-dispatch-to-visible-frame proxies, not physical keyboard-to-photon measurements.

Calibrate client and remote clocks with multiple read-only timestamp/RTT samples before each arm, using the minimum RTT and its uncertainty. Read the remote passive samples after each arm, rather than polling every second during input. Separate input-to-remote-event and remote-event-to-visible-frame only when clock uncertainty permits it. Two `requestAnimationFrame` callbacks indicate a remote paint opportunity, not that a frame reached the viewer. Count observed liveness gaps over 500 ms as stalls with capture uncertainty; do not infer true encoder FPS or buffer depth. Record document-load, first visible marker, and reconnect-to-first-marker separately. Record subjective feel/stuttering in a separate column and use “not observed” if no human observation was made.

The marker decoding, clock calibration and paid A-B-A orchestration are not yet a completed executable runner. Before creating the approved browser, free-test those pieces against the local probe and recheck this manifest, account activity and isolation. If any of those fail, do not spend credit. The existing free wrapper timings must never be presented as cloud measurements.

### Pricing and limits checked November 16

The current [public pricing](https://browser-use.com/pricing) is **$0.06/browser-hour + $0.20/GB direct traffic**; no paid agent is needed. The [create API](https://docs.browser-use.com/cloud/api-v4/browsers/create-browser-session) says the account rate governs billing, time is charged upfront then unused time refunded on stop, with minute rounding, a one-minute minimum and a four-hour maximum. Our requested timeout is eight minutes, far below that provider limit. This pilot permits one active session regardless of account concurrency allowance.

At the public rate, eight minutes of browser time is **$0.008**. With 10 MB billed direct traffic the estimate is **$0.010**; with 100 MB it is **$0.028**, using decimal GB. A proposed **$0.05 soft budget** leaves $0.042 for traffic (about 210 MB) at that rate. This is **not a guaranteed maximum charge**: the API has no documented per-session dollar cap, traffic volume/billing timing is uncertain, and a private account rate could differ. No auto-top-up or purchase is authorized. Confirm the account's billing-page rate before execution if it cannot be established from the account response; stop on any discrepancy. Report actual numeric browserCost + proxyCost after confirmed stop, without rounding away small charges; if billing is delayed, report pending.

### Free preflight results, November 16

- Real TEST synthetic authentication, independent token verification and existing beta-access check passed. No personal account, profile, résumé or MAIN credentials were used.
- Cloud key authenticated through the free billing endpoint; available credit covers the proposed budget and active-session count was zero at check time. No paid request was made. This endpoint did not establish an account-specific hourly quote.
- Credential files are ignored and untracked, with owner-only permissions. The cloud-key file was tightened from mode 644 to 600 without changing its contents. Production `.env.local` SHA-256 remained `d9a7cafd4a275edd92f3532fd5da07c1bdc29060583cb33e494de6974dd02f4d`.
- Static artifact scan: 124 text assets checked; TEST reference present, MAIN reference absent. No frontend or deployment configuration was changed for this preparation; no new production build was needed.
- Auto-Apply suite: **47 passed**, including three new free pilot safety tests (local Chrome/mocked cloud); matcher/upload suite: **31 passed**; actual static wrapper/mocked viewer lifecycle harness: **12 checks passed**. TypeScript and full ESLint passed.
- The new free pilot test verified one browser reused across inspection/fill/takeover, sequence/event timing markers, persistent submission/network restrictions, expiry and API STOP confirmation. Separate tests verified no retry after ambiguous creation and independent cleanup via a retained ID when CDP/STOP confirmation fails. These do not establish real provider cleanup latency or real-stream marker readability.
- Fresh mock-wrapper measurements: zero steady-state/visibility-return iframe reloads; mock visibility recovery approximately 190–203 ms. These are local mocks, **not cloud streaming benchmarks**. No real cloud click, scroll, typing, connection or stall timing is claimed.

Approval is still required for the single session, synthetic diagnostic inputs, native diagnostic viewer and proposed soft budget. After approval, complete/free-test the measurement orchestration and single-use receipt before the sole paid create; if those checks fail, do not launch. Provider embedding behavior, visual marker decoding under compression, clock drift, account-specific pricing and unconfirmed cleanup after total process/network failure remain experiment risks.

## Validation in this revision

- Auto-Apply regression suite: **44 passed** (synthetic stores/cloud APIs and local Chrome).
- Matcher/upload/replica suite: **31 passed**.
- Final wrapper lifecycle/performance harness: **12 checks passed**, including a late credential response after access revocation, expiry, explicit reload and visibility preservation. All transport/auth state was mocked; no real student approval was fabricated.
- TypeScript, ESLint, Next.js static build and existing export/CSS check passed. The build used TEST public configuration, with paid/privileged environment credentials removed; the runtime probe contacted no TEST or MAIN database.
- Production `.env.local` retained its previously verified SHA-256; no credential values were printed. No deployment, commit, push, migration, scheduler change, MAIN access or paid API request occurred.
