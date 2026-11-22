# Voice onboarding

Implemented locally; not deployed or enabled in production. No production database writes, paid API tests, migrations, commits or pushes were performed for this feature.

## Student experience

On `/onboarding`, students must upload a résumé (or use their own already saved résumé) before continuing. The existing extraction flow asks permission, extracts facts, and shows a review before saving. Extraction does not run silently: a student who does not consent can explicitly continue without extraction after providing the required file.

When the voice feature flag is enabled, Aplyvio asks only the required questions that have no saved answer. Each question is shown individually. **Hear the question** enables browser read-aloud, including subsequent questions; this uses the browser's speech synthesis rather than a paid Aplyvio speech-generation API. If read-aloud is unavailable, the question remains visible.

For ordinary questions, choose **Answer by voice**, record a short answer, listen back, agree to processing, and choose **Review my answer**. Each guided recording is limited to 30 seconds by server-validated WAV samples; the recorder stops around 25 seconds to allow for encoding timing. The transcript and interpreted answer are shown. Students can correct the answer before pressing **Confirm my answer**. That is the only action that saves the field and advances to the next question. An AI response alone cannot save anything. A failed save retains the draft. Resume-confirmed answers and other existing answers are skipped.

Eligibility and sponsorship use direct Yes/No/Prefer not to answer choices with the same confirmation button, with no AI inference or microphone upload for those questions. Relocation uses direct choices too. There is no guessing or automated demographic/consent answer. **Type instead**, accessible form controls and the existing manual questionnaire remain available when voice is unavailable or unwanted. The usual form path is used when the voice flag is off, but a saved résumé is still required for onboarding. Completion is a separate explicit action and remains blocked until the resume and required answers are present.

Microphone tracks stop after recording or unmount. Aplyvio stores neither recordings nor full transcripts; confirmed answer values use the existing own-row profile/questionnaire persistence and RLS. No new student-data tables or migrations are needed.

## Architecture and cost controls

- Static Next.js client using MediaRecorder and Web Audio; no Next.js server routes.
- Audio converted locally to mono 16 kHz 16-bit PCM WAV. The edge function validates the actual header, data length and sample count, rather than trusting duration or Content-Length.
- New `voice-onboarding` Supabase Edge Function verifies an authenticated, email-confirmed non-anonymous student, an existing own résumé, and an allowed browser origin.
- Transcription: `gpt-4o-mini-transcribe`. This is an explicit speech-only exception to the existing text-model policy. Structured answer matching remains `gpt-6-luna`, with no fallback. The existing résumé and application models are unchanged.
- One transcription and one structured extraction request per spoken answer attempt, bounded timeouts/output, no automatic paid retry.
- Existing backend-only `reserve_auto_apply_limits` RPC: guided answers allow 25 attempts per student per rolling day and six per minute; the retained general-introduction API mode allows three per day and one per minute; 1,000 attempts globally per rolling day and ten per minute. Missing/erroring RPC fails closed. These limits bound usage, not dollar charges. They count attempted provider processing even when the provider fails.
- Audio, transcripts and suggestions remain in request/tab memory. There are no new Storage objects, parse tables or student-data writes on the server. Only rate-limit counters are updated. Provider retention is governed by the API account's data controls; this is not a zero-retention guarantee. Text extraction sets `store:false`.
- Backend credentials never enter the browser. No raw audio, transcript, model response or raw provider errors are logged by the implementation.

## Free validation

```sh
node --test scripts/tests/guided-onboarding.test.mjs scripts/tests/voice-onboarding*.test.mjs
node --test scripts/tests/*.test.mjs
npx tsc --noEmit
npx eslint
node_modules/.bin/deno check --config supabase/functions/voice-onboarding/deno.json supabase/functions/voice-onboarding/index.ts
node scripts/production/build-site.mjs out-voice-review --target test --voice-onboarding
node scripts/tests/voice-onboarding-browser.mjs
```

The last command launches a free local Chrome browser with synthetic microphone audio, fake authentication and intercepted API/database requests. It does not contact Supabase, OpenAI or employers. It tests the required résumé gate, skipping already reviewed facts, read-aloud orchestration, real browser recording/conversion, explicit answer confirmation, direct legal choices and mobile layout. It does **not** prove actual transcription quality or that device speakers produce audible speech. Local Chrome must be installed at the existing project test path.

The isolated builder reads only the separate public TEST settings file; it never reads `.env.local`. It preserves `out/` and existing production settings.

## Latest free checks

116 regression tests passed, including required-resume and confirmation gates, question selection, declined/false answers, date/number/enum validation, microphone cleanup and scoped extraction. TypeScript, Deno checks and a voice-enabled TEST static export passed. ESLint has no errors and one pre-existing warning in `scripts/production/apply-costs.mjs`. Real paid speech recognition and provider quality have not been exercised.

On recheck, the free browser test was strengthened to execute the actual voice handler and model connector in process, mocking the external OpenAI responses and Supabase persistence. It passed provider-failure/explicit-retry, save-failure/explicit-retry, confirmation, corrections, refresh persistence and mobile-width checks. Browser speech calls were checked through instrumentation; audio capture/conversion used Chrome's synthetic microphone. The mobile answer-review screenshot was inspected. No external AI or student-data calls occurred. A separate read-only OPTIONS probe of the TEST function returned `404 NOT_FOUND`, confirming that real TEST speech processing is not activated. These results are local integration evidence, not a deployed or paid end-to-end speech-recognition pass.

## Activation after review

1. Review the new audio-processing disclosure/privacy policy implications before a public launch. The feature is hidden unless `NEXT_PUBLIC_VOICE_ONBOARDING_ENABLED=true`; the backend independently defaults to disabled.
2. In TEST first, confirm the existing `reserve_auto_apply_limits(text[],integer[],integer[])` backend-only RPC is installed. No new migration is needed in the current installation. Keep its existing permissions unchanged.
3. Configure backend-only secrets in that project: existing `OPENAI_API_KEY`, `OPENAI_MODEL=gpt-6-luna`, `VOICE_ONBOARDING_ENABLED=true`, and `VOICE_ALLOWED_ORIGINS` as an explicit comma-separated list of permitted frontend origins. For local testing, use `http://localhost:3100`; localhost microphone recording needs a browser permission grant. Do not put API keys in `NEXT_PUBLIC_*`, source files or chat.
4. Deploy **only** the new function to the explicitly selected TEST project using the existing CLI convention, after approval:
   `npx -y supabase@3.2.0 functions deploy voice-onboarding --remote=fuhcepacsnnqfovlhkof --yes --no-verify-jwt --use-api`
   The function performs its own user verification; `--no-verify-jwt` does not make paid processing anonymous.
5. Serve the separate TEST export at the configured origin and run a short, explicitly approved paid synthetic recording. Check transcript accuracy, individual answer confirmation, preservation of existing résumé facts, denied microphone behavior, discard, limits and questionnaire completion. Do not claim this paid test passed from mocked results.
6. After TEST approval, configure/deploy the same function against MAIN with the exact live origins, and build the frontend with `--voice-onboarding` plus the currently required launch flags. Deploy only with the owner's approval. There is no scheduling to activate.

To disable, set `VOICE_ONBOARDING_ENABLED=false` on the backend and omit `--voice-onboarding` from the frontend build. The usual onboarding remains available. Disabling new requests does not cancel provider processing already underway.
