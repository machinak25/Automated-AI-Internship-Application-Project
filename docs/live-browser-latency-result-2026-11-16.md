# Controlled Live Browser benchmark — November 16, 2026

**Outcome: one paid attempt, stopped safely; no valid cloud latency comparison.** The native viewer did not pass visual-marker calibration. No second browser was created and the approval receipt is consumed.

## Preparation that actually passed

- 49 free Auto-Apply safety tests, including persistent single-use/replay/concurrent-consumption protection, one-create enforcement, no-submit restrictions and cleanup failures.
- Full free orchestration: native → actual Applyra embedded page → native, 20 clicks + 20 scrolls + 20 keystrokes per arm, all **180 mock-viewer actions matched**; one viewer reconnect and cleanup passed. This used mocked viewer transports and local Chrome, not a cloud stream. It took 240.68 seconds; those local timings must not be substituted for real cloud performance.
- ESLint passed. Fresh TEST isolation, verified synthetic authentication, existing beta access, provider credit and zero-active-session checks passed immediately before launch.
- Runtime source/artifact manifest: `eb8616a36874a4604ef3f61ded2216fd9764074c41d519ea34f1bf32fb18329c`. The private one-use receipt was consumed before the sole cloud create at 22:49:23 UTC.

## Paid attempt

The runner connected to the remote browser by CDP, verified the exact controlled synthetic form marker and prepared the form through the existing pilot-only worker. The native official viewer then failed to produce the known colored anchors within the instrument's 20-second first-frame calibration window. The exception triggered cleanup before any measured viewer-input arm completed.

| Requested result | Actual evidence |
| --- | --- |
| Cloud browser create attempts | **1** |
| Total runner runtime, including cleanup | **31.77 seconds** |
| Create-attempt-to-final-check elapsed time | **29.93 seconds**, a local elapsed-time proxy, not a provider session-duration field |
| Click / scroll / keyboard latency | **Unavailable — zero valid cloud samples** |
| Stream connection / reconnect latency | **Unavailable**; native marker-readiness calibration timed out, and its document-ready timestamp was not retained on this failure path |
| Frame stalls / latency uncertainty | **Unavailable**, because no calibrated stream sample series was collected |
| Native → embedded → native completion | **Not completed**; stopped during the first native arm |
| Browser charge reported by provider | **$0.001** |
| Traffic charge reported by provider | **$0** |
| Total actual provider charge | **$0.001**, below the approved $0.05 soft budget |
| Provider stopped state | **Confirmed** |
| Final active cloud sessions | **0** |

A separate process independently queried the provider's read-only account endpoint at **22:52:27 UTC** and also confirmed **zero active sessions**. The owner-only approval/consumption files remain outside Git; they are not reset or reused.

## Interpretation and limits

This is a benchmark initialization failure, not a measurement of slow scrolling or typing. We cannot determine whether the reported user-facing lag originates in Browser Use's native stream or Applyra's embedding. The failure occurred before the embedded arm, so it supplies no comparative evidence against the iframe.

The existing calibration assumes a 1280×800 page coordinate space and recognizable four-corner colors. The free mock proved the local decoding/input path; it did not prove those assumptions for the provider's actual streamed viewport, scaling, selected tab or image compression. No real-stream screenshot or viewport diagnostic was retained, so the exact cause remains unconfirmed. A client request to `www.google.com` was intercepted and **blocked** by the allowlist; the report does not establish whether that was an optional viewer asset or related to the missing stream markers. Do not infer a root cause from it.

Any future attempt needs a free-reviewed diagnostic improvement: retain actual remote viewport dimensions and safe, synthetic-only stream readiness diagnostics, and record partial document/connection milestones even when anchor detection fails. It would also need **new explicit paid approval**. This run does not authorize a retry, provider migration or deployment.

## Preserved boundaries and evidence

- TEST synthetic authentication only. TEST profile/questionnaire display data and application/session metadata were local synthetic adapters; no student consent record was forged or written to production.
- Remote fixture-only HTTP policy, blocked remote WebSockets and no-submit CSP stayed enabled through diagnostic takeover. No employer page, résumé, AI call or application submission was used.
- Recorded MAIN requests: **0**. Production `.env.local` SHA-256 unchanged: `d9a7cafd4a275edd92f3532fd5da07c1bdc29060583cb33e494de6974dd02f4d`.
- No deployment, commit, push or production write occurred.
- Safe raw report: `/private/tmp/applyra-latency-paid-result.json` (mode 600), SHA-256 `c80760998617934e496677c065ee8fedb3d70c4f967bf01b97ff0f4dc79ac00d`.
- Independent cleanup report: `/private/tmp/applyra-latency-independent-cleanup.json` (mode 600).

The configuration status was updated after the attempt to record its failure and the need for new approval; the consumed manifest describes the configuration that was actually executed.

## Follow-up: failure analysis and free repair (no paid session)

**The exact cause on the real stream is still unconfirmed**, because the failed run kept no viewport, stream or viewer diagnostics. The free analysis found defects that each could produce this failure, and one measurement distortion:

1. **Unchecked geometry assumption (code-proven defect).** The decoder required the corner anchors to be exactly 1260 × 780 px apart, i.e. a 1280×800 remote *viewport*. The run requested a 1280×800 *screen* and drove the provider's default browser context, which has no viewport emulation. The real page size was never measured. With any other viewport, the scale check (`|sx − sy| ≤ 0.05`) can never pass, however good the stream is. A free test reproduces this: with a 1280×713 remote page, the first attempt's decoder returns nothing on real JPEG screencast frames.
2. **Viewer UI in the search area.** The provider's docs confirm the viewer draws its own tabs and toolbar. The old decoder averaged every matching-colored pixel in the whole viewer screenshot, with no compactness or region check, so viewer UI colors could corrupt the anchor positions.
3. **Unverified target tab.** The run never checked that the controlled page was the visible, active remote tab.
4. **Measurement distortion (not a sufficient cause on its own).** Client WebSockets went through Playwright's `routeWebSocket` + `connectToServer`, which relays every viewer message through Node with base64 conversion. Free local measurement (120 KB at 15 fps): median 1 → 10–11 ms per message, p95 2–3 → 12–14 ms. That biases latency but would not hide the stream for 20 s.
5. **Lost diagnostics.** The arm record was created only after calibration succeeded. Closed WebSockets were never recorded. The blocked `www.google.com` request kept no type or path. (A tab favicon for the viewer's tab strip is plausible but unverified.)

The repair (`scripts/auto-apply/latency-calibration.mjs`) measures the remote viewport and marker geometry over CDP and finds the stream element in the provider frame's DOM. It accepts a mapping only when the streamed black/white ticker matches the remote page's own paint history (`window.__ticks`). Anchors remain only as a fallback, using the measured viewport inside the stream element. Each failure is classified as `viewer_load_failed`, `remote_target_not_visible`, `viewer_stream_not_connected`, `stream_not_showing_target` or `calibration_measurement_failed`. After calibration, each action reports `measured`, `stream_response_not_seen_within_2s` (a streaming problem) or `measurement_failed_input_not_received` (an input/measurement problem). Viewer sockets are no longer relayed. The client browser resolves only `localhost` and `browser-use.com`, and other socket hosts are recorded. The free rehearsal now uses a realistic mock: CDP JPEG screencast → mocked socket → letterboxed canvas/img under a toolbar with a colored status dot → forwarded CDP input, with a 1280×713 remote viewport.

Free results: full 20-sample rehearsal **180/180 actions matched**, reconnect calibrated in about 1 s. The mocked `http_500`, `no_stream` and `wrong_tab` scenarios are each classified correctly, with one mock create, a confirmed stop and zero active sessions. Auto-Apply suite 54/54, matcher/upload 31/31, general regression 50/50, viewer harness 12/12, TypeScript and ESLint passed. These are local mock timings, **not cloud latency**. Real-stream calibration, viewer transport type, WebRTC/TURN hosts and actual latency remain unverified until a newly approved paid attempt.

## Second paid attempt (owner-approved, repaired calibration) — 23:48 UTC

**Outcome: stopped safely at calibration; no latency samples.** One create attempt, 27.6 s total runtime, provider charge **$0.001** (browser $0.001, traffic $0). The provider confirmed the browser stopped, and an independent read-only account check at 23:50:29 UTC reported **0 active sessions**. Zero MAIN requests; `.env.local` unchanged.

What the new diagnostics showed (native viewer arm):

- The viewer loaded (HTTP 200, DOM ready at 135 ms) and opened one WebSocket to the provider's CDP host. It received 99 messages / 73.6 KB in 20 s. The first message arrived at 742 ms. No other socket hosts were seen.
- The stream is an `<img>` (intrinsic 1713×787, shown at 1142×525, object-fit contain). Its aspect ratio matches the remote page exactly. All four corner anchors were visible, so **the native viewer did display the controlled form**.
- The remote page was **1280×588 at device scale 2** inside a 1280×800 screen. The browser window UI takes 212 px. This confirms the first attempt's root cause: a hard-coded 1280×800 viewport assumption.
- The new failure: at 588 px tall, the probe's 10 Hz ticker (y = 685–709) is below the visible area. The visible page never changed, so the stream had nothing new to send: 4 visual changes in 88 captures. Ticker verification could not pass. The classifier reported `calibration_measurement_failed`; the precise cause is "ground-truth marker outside the remote viewport". The free rehearsal missed it because its mocked viewport (1280×713) just fit the ticker.
- The blocked `www.google.com` request was an image under `/s2`, consistent with the viewer's tab-favicon lookup. It is not needed for the stream.

Evidence: `/private/tmp/applyra-latency-paid-result-2026-11-16-run2.json` (mode 600; the provider session ID was redacted from a socket host name). The first attempt's raw result file was overwritten by this run because both used the same output path. Its summary and SHA-256 remain above. The runner now writes each paid result to a unique, never-overwritten file, and redacts session IDs from host names. A further attempt needs the probe markers to fit within a 588 px viewport (and a matching mocked rehearsal), plus new explicit approval.

## Probe fix after the second attempt (free, no paid session)

- `cloud-latency-probe.html`: the sequence and ticker markers now sit in a fixed strip at the top (y 10–34 px). Every target the benchmark needs lies within the top 307 px. The layout is identical from 1280×800 down to 640×300.
- Before any viewer opens, the runner checks on the remote page that all 4 anchors, 12 sequence cells, 8 ticker cells, the click/typing targets and the scroll target point are inside the visible viewport and not covered. Otherwise it stops with `probe_markers_outside_remote_viewport` and names the failed markers. In the free test this took 1.6 s for a too-small 1280×200 viewport.
- Stream updates are now detected per changed pixel (small markers count). A stream that shows the form but stops changing is classified `stream_not_updating`. That is a stream failure, distinct from a measurement failure. A slow but working stream (600 ms mocked frame delay) calibrates and reports its delay.
- The required rehearsal now reproduces the observed configuration: `<img>` stream, 1280×588 at device scale 2, 20 samples. Result: **180/180 actions matched**, about 6 stream updates/s, liveness gaps at a 100 ms median, 0 stalls. Smaller viewports (1280×400@2, 1024×360, 800×320, 640×300) also calibrate. These are local mock timings, not cloud measurements.
