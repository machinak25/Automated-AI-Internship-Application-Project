# Live Browser inside Applyra

The authenticated **Live Browser** navigation item opens `/live-browser` inside the existing Applyra shell. A completed autofill's **Open Live Browser** link opens `/live-browser?session=<application UUID>` in the same website. The sidebar, branding and Return to application control stay visible.

This page never creates a browser, inspects a form, fills fields, generates an AI draft, or submits an application. It only views an existing attempt. No migration or Firebase server route is needed: the route is a statically exported page and calls the existing standalone backend.

## Access and lifecycle

- The app's SessionProvider requires login and preserves a restricted internal return link.
- `GET /sessions/active` locates only the authenticated student's existing lease. `GET /sessions/:id` checks ownership before returning an opaque browser reference, connection state and expiration. Neither response contains a raw cloud identifier, live-view URL or CDP URL.
- All backend requests retain the existing origin, authentication, verified-email, beta-allowlist and rate-limit checks.
- A ready session initially shows an unchecked takeover checkbox. Clicking **Take control of browser** calls the existing `manual-review` endpoint. That endpoint must persist the consent receipt before switching controls. The page then requests the existing `live` endpoint. A previously authorized `manual_review` attempt can be reopened without pretending the student consented again.
- The private URL is accepted only on `https://live.browser-use.com` and held only in component memory/the frame source. It is never placed in the website URL, localStorage, sessionStorage, profile, logs or an external link. The sandbox prevents popups and top-level navigation; referrers are suppressed.
- Metadata is checked every five seconds, subject to background browser throttling. Loss of access or backend connectivity removes the frame and requires a retry. Visibility changes preserve the same frame while hiding it and disabling input; returning revalidates access before controls resume. **Check connection** keeps the stream mounted; **Reload viewer** deliberately reloads it after validation. Neither starts another browser.
- An isolated one-second countdown uses the worker's actual shutdown deadline, capped by any earlier provider deadline and the attempt lifetime. Expiry, cancellation, closed/disconnected browsers, account changes and application changes remove the viewer. A viewer-load timeout gives a retry option.
- **Close browser** calls the existing cancellation/cleanup operation, hiding the frame first. Navigating back to the application leaves the existing bounded browser alive for the student. Existing network restrictions and manual-submission safeguards remain in force.

## Free local checks

Start the existing TEST frontend and TEST backend with `AUTO_APPLY_ALLOW_LIVE=false`, OpenAI/Browser Use keys disabled, and the backend pinned to TEST. Keep the production `.env.local` unchanged.

```sh
node scripts/supabase-test/dev-test-frontend.mjs
```

The existing secure TEST backend launcher/configuration must serve `http://localhost:8788` and allow `http://localhost:3100`. Then run:

```sh
npm run auto-apply:test
node scripts/supabase-test/check-live-browser-ui.mjs
npx tsc --noEmit
npm run lint
npm run build
```

The UI check reads only the existing synthetic TEST login from Git-ignored configuration. It refuses a non-TEST frontend configuration and blocks production, employer, OpenAI and actual Browser Use traffic. It performs real TEST authentication and a read-only active-session lookup. Takeover, embedded viewer, revocation, expiry and cancellation responses are **simulated locally**; no application or consent rows are written by this UI check. Separate backend tests exercise real handler/service code with synthetic stores, including ownership, durable consent failure and reuse of an existing browser. Local Playwright worker tests use a mocked cloud API.

The UI check writes a credential-free result to `/private/tmp/applyra-live-browser-ui-verification.json`, with desktop/mobile screenshots alongside it. No paid cloud browser or AI call is part of these checks.

## Cloud verification and remaining limits

On November 15, 2026 (Pacific), separately approved single-account pilots verified an actual Browser Use Cloud viewer in this page, including student input on a controlled form and student scrolling on a real Palantir Lever application. The real application test attached the owner's original résumé and filled approved basic facts without submitting. See [the real application test record](./real-application-test.md) for exact results, costs, the label-reader correction and limitations.

Those pilots used isolated local application state and a restricted adapter that reused the provider-visible context. They do not establish production readiness, every ATS's upload behavior, or every normal backend context. A frame `load` event is reported as **Viewer loaded**, not proof that a remote browser is connected; the pilot separately verified student interaction in the remote page. Backend CDP connection state is checked separately.

For now live employer access stays disabled. No production config, deployment, scheduled job, importer, Supabase schema or production data is changed. When a paid pilot is approved, use its controlled synthetic form and one existing browser session; opening this page must not increase browser-create counts.

Implementation references: [Browser Use live preview and iframe guidance](https://docs.browser-use.com/cloud/browser/live-preview) and [browser session response / timeoutAt](https://docs.browser-use.com/cloud/api-v4/browsers/create-browser-session). The iframe permits autoplay for the stream; this does not start a browser.

See [the latency review](./live-browser-latency.md) for the free wrapper measurements, takeover/viewport safeguards, provider comparison and the unexecuted cloud A/B protocol. Local timing proxies do not establish real stream latency.
