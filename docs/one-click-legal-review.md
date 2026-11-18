# Owner review: one-click application beta

Status: the owner approved the main wording and the separate Google-profile clarification in this conversation on November 17, 2026. Incorporated locally; publication is tracked separately in the rollout report. Real employers remain held before submission; each real job still requires specific owner approval.

The separate clarification below was also explicitly approved by the owner before production activation.

## Additional consistency clarification — Privacy sections 5 and 7

Proposed replacement for the blanket statements that Google account information is never shared with employers:

If you keep a Google-derived name or contact email in your saved profile and authorize an application, those profile details can be shared with Browser Use Cloud and that selected employer. We do not send Google account IDs, Google sign-in tokens or Google profile photos for applications. We do not request additional Google scopes or access Gmail, Drive or other Google services. Google sign-in information is not used for advertising, sale or model training. OpenAI receives only the text of a résumé you separately choose to process, not Google authentication metadata.

The existing section 4 description of sign-in-only Google access and section 8's no-access-to-other-Google-services commitments remain unchanged. This exception is limited to user-directed sharing of saved profile/contact details, not a new use of raw Google credentials.

## Privacy Policy section 2 — replace the current manual-submission statements

Aplyvio helps you discover opportunities, keep your profile and résumé, and prepare applications. If your account has access to Apply with Aplyvio, you can choose to authorize automated filling and submission. After you enable that authorization, clicking Apply with Aplyvio authorizes us to open that specific application, enter your saved information, attach your selected résumé and submit on your behalf when the required questions and checks are complete. We do not send applications merely because you save a listing or upload a résumé.

Automated applications run in a browser hosted by Browser Use Cloud. The provider processes the application pages, the answers entered, the résumé used and browser interactions needed to run the application. The employer and its application provider receive information as it is entered or uploaded; this can happen before the final Submit click. Their terms and privacy notices apply to information they receive.

You choose whether Aplyvio may use saved legal/eligibility answers, acknowledge required application privacy notices, certify the accuracy of your saved information, or use or decline voluntary demographic answers. We do not infer these answers. Optional marketing, SMS and talent-network opt-ins are not accepted automatically. Questions outside your saved information and permissions pause for your answer. A CAPTCHA or login may require your action. Completing a CAPTCHA can allow the already-authorized application to submit automatically without a second confirmation.

You can cancel pending applications and turn off future automated submission in In Progress or Profile. Cancellation cannot recall information already shared or a submission already received. We show Submitted only when confirmation is found; if an attempted submission cannot be confirmed, we show an uncertain result and do not automatically submit it again. Private-beta access and safety limits can restrict or hold applications even when authorization is on.

## Privacy Policy section 12 — add this provider and distinguish recipients

- **Browser Use Cloud:** hosts the browser used for applications you authorize. Application pages, answers, the selected résumé and browser interactions are processed through that service. Aplyvio requests fresh browser sessions with recording disabled and no persistent browser profile. Recording disabled is not a promise of zero provider logs or zero retention; provider terms and retention practices apply. No zero-data-retention account setting has been independently established for this beta.
- **Employers and their application providers:** receive the application information you authorize Aplyvio to enter and submit. They act under their own privacy notices and may retain it independently after you delete your Aplyvio account. They may receive entered information before submission.
- **Google and other employer verification providers:** may process browser/network information when an employer requires a verification widget. Completing a real verification remains your action.

Keep the existing Supabase, Firebase, OpenAI and email-provider disclosures. Application filling/submission in this implementation does not call an AI model. OpenAI is used separately only when the student requests résumé extraction.

## Related Privacy Policy updates needed for consistency

Section 3: add application run status, questions/answers supplied for an application, selected résumé metadata, standing permissions, authorization records and confirmation evidence to the information processed.

Section 15: disclose that application history, saved application answers, permissions and confirmation records are kept to operate the feature and show its history; operational usage-limit records and provider technical logs can have separate lifetimes. Account deletion must cover the new account-linked tables; recipient/employer copies are outside Aplyvio's deletion control. Do not promise automatic deletion of pseudonymous usage-budget keys without implementing that cleanup.

Section 17: clarify that employer application pages and verification widgets loaded in the cloud browser may use their own cookies and storage under their own policies. The existing statement about Aplyvio not running advertising or analytics does not describe those third-party pages.

## Terms — replace the manual-submission paragraph and add the authorization scope

Aplyvio helps organize your information and prepare application answers. Some accounts can use Apply with Aplyvio to fill and submit a specific application automatically after enabling standing authorization and clicking Apply for that opportunity. Other applications use an employer link and are submitted by you. Uploading a résumé or saving an opportunity does not authorize submission.

Before turning on automated submission, review your saved information and the authorization options. You are responsible for truthful, current answers and for having permission to share your résumé. Aplyvio may use only the saved facts, answers and permission categories you authorize. It asks for required unknown answers and leaves optional unknown answers blank. It does not automatically accept marketing/SMS consent, arbitration or waivers, employment agreements, or unrelated permissions. Keep eligibility and legal answers current; Aplyvio does not infer them from your résumé.

Once you click Apply, the application can continue in the background while the feature remains authorized. If it pauses for a question or CAPTCHA, supplying the missing answer or completing verification permits that same authorized application to continue and submit without another final review. Browser sessions expire and may need to refill an unsubmitted application within the usage limits. Submission is not guaranteed. A confirmation is not a guarantee of an interview or hiring outcome.

You may cancel a pending application or revoke authorization for future work. Revocation/cancellation cannot withdraw a submission or undo disclosure already made. If Aplyvio cannot confirm the outcome after a submission attempt, do not immediately reapply; check with the employer to avoid duplicates. Employer rules and terms continue to apply, and Aplyvio stops when automation is prohibited or access controls require you to act.

Update the existing AI-suggestions paragraph to distinguish résumé suggestion review from an explicitly authorized automated application. Keep the unrelated account, acceptable-use and governing-law provisions.

## Approval requested

Approve these specific changes for an **owner-only beta**, or identify edits. Approval does not enable real-employer submission and does not authorize a particular real application. An effective date, updated public pages and explicit standing permission must accompany the rollout. The owner can obtain qualified legal review; this proposal does not establish compliance in every jurisdiction.

## Sources checked

- FTC, [privacy and confidentiality commitments](https://www.ftc.gov/policy/advocacy-research/tech-at-ftc/2024/01/ai-companies-uphold-your-privacy-confidentiality-commitments): privacy representations must reflect actual handling, with clear notice and affirmative consent for materially changed uses.
- Browser Use, [security and retention controls](https://browser-use.com/security) and [zero-data-retention projects](https://browser-use.com/security/zdr): disabling recording is distinct from a configured zero-retention project.
- The local one-click worker, declaration policy, standing-permission UI, new database tables and proposed owner-only gate are the source for the product behavior above.
