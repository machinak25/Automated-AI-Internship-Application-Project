# Real employer application test — November 15, 2026 (Pacific)

Outcome: an owner-authorized real Palantir application was opened and partially filled through the local Applyra website. Nothing was submitted. This was a paid Browser Use Cloud session, not a simulated viewer or fictional employer form.

## Application and environment

- Employer: Palantir Technologies.
- Role: Forward Deployed Software Engineer, Internship — Commercial, New York.
- Applyra internship ID: `301712ba-75e1-4f39-b174-f265c7600e9a`.
- Real employer URL: https://jobs.lever.co/palantir/4d29249a-d7e8-4c39-880d-3b35d7b2f6f6/apply
- Local website: the existing statically exported Applyra UI on port 3200, with its authenticated Live Browser page and sidebar. This was not a Firebase deployment.
- Local backend: an isolated, single-account adapter on port 8789 reusing the existing HTTP handler, beta service, browser worker, matcher, question identities, upload verification and takeover flow. Application state and test consent receipts stayed in memory.
- MAIN access: normal authentication with the publishable key, then only the authorized owner's profile, questionnaire, supporting data and original résumé reads. No service-role credentials or SQL were used. The approved verified account email was used in memory without saving it to the profile.

MAIN's student-facing API could not find four supporting tables (`PGRST205`): `application_preferences`, `answer_library`, `work_authorizations` and `export_control_eligibility`. This test did not install or activate the normal production beta database workflow.

## Actual results

- Successful retry: 46 checks passed, zero failed.
- Six items filled: full name, verified email, phone, current location, LinkedIn, and original résumé attachment.
- The original 132,385-byte PDF retained its name, MIME type, size and SHA-256 digest in the real employer form's file input.
- Upload state was `attached_pending_submit`. No employer résumé-upload request was allowed; this is not evidence of a server-side ATS upload. Employer résumé parsing requests were blocked.
- The student explicitly took control in Applyra. Their scrolling was observed in the same cloud browser on the real employer page, proving interactive embedded Live View.
- The successful retry used one cloud browser, with no AI calls. It took 88.15 seconds including review and cleanup; the form reached review at 36.50 seconds.
- Provider cost components: browser $0.002 plus traffic $0.0006481956690549851; combined approximately $0.00265. The API helper's four-decimal total was $0.0026.
- API shutdown was confirmed. A separate account-status check found zero active cloud browsers afterward.

Required employer-specific questions remained, including language skills, work authorization, sponsorship, high-school/university details, discovery source, seasonal plans, role confirmation and AI-notetaker consent. Essays and voluntary disclosures were not generated or answered. The ambiguous school fields were withheld rather than treating the single saved school as both high school and university.

## Bug found and fixed

The first real-employer session stopped with `employer_questions_changed`, cost $0.001, and was confirmed stopped. A free local diagnosis reproduced the cause while all browser requests were blocked before selecting the original file: Lever inserts the selected filename into a wrapping `<label>`, which the inventory reader incorrectly included in its question group.

`inventoryInPage()` now prefers the explicit `.application-label` or legend over a wrapping label. It still fingerprints the actual wording, control identity, required state and options. The added synthetic regression verifies that file-display changes preserve the exact approved signature, but actual wording and consent-option changes invalidate it. The full Auto-Apply suite passed 43 tests; matcher/upload/replica suites passed 31. TypeScript and ESLint passed.

The successful retry required separate explicit approval. Combined real-employer attempt cost was approximately $0.00365. No further sessions are authorized by those consumed approvals.

## Safety and remaining limits

The adapter permanently blocked submission, restricted navigation to the approved posting, blocked WebSockets, and disabled downloads and service workers. Those restrictions remained after student takeover. It also withheld EEO-signature fields and ambiguous education answers. It used the fresh provider-visible context; this does not establish equivalent behavior for every normal backend context or ATS.

No MAIN profile, questionnaire, résumé, storage or other application-data writes occurred. Normal sign-in requests were used. Production `.env.local` and the original generated `out/` export were preserved. There was no migration, deployment, commit, push, importer change or scheduler activation.

This verifies partial factual autofill, original-file attachment and student control on this real Lever form. It does not establish a complete application, successful submission, production readiness, Greenhouse/Ashby behavior, CAPTCHA handling, employer-side upload success or general correctness for every employer question.

Credential-free evidence is stored outside Git:

- `/private/tmp/applyra-personal-pilot/real-cloud-report.json` — initial stopped attempt.
- `/private/tmp/applyra-personal-pilot/real-retry-cloud-report.json` — successful retry and independent cleanup check.
- `/private/tmp/applyra-personal-pilot/upload-diagnosis.json` — free reproduction of the filename-label issue.

No résumé contents, response values, passwords, tokens or private viewer URLs are included in those reports.
