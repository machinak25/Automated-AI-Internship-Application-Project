import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  robots: LEGAL.reviewed ? undefined : { index: false, follow: false },
  title: { absolute: "Aplyvio Privacy Policy" },
  description: "How Aplyvio collects, uses, stores, shares and protects your information, including Google Sign-In data.",
  alternates: { canonical: "https://aplyvio.com/privacy" },
};

const a = "font-medium text-brand-700 underline";

/**
 * Every statement here is checked against the code and configuration (Supabase Auth with Google scopes `email profile`,
 * no offline access, no use of the Google photo or access token, RLS on all student tables, private résumé bucket,
 * consent-gated OpenAI call, MAIN hosted in AWS us-east-2). Legal details come from src/lib/legal.ts.
 */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Aplyvio Privacy Policy"
      summary="This Privacy Policy explains what information Aplyvio collects, how we use, store and share it, how long we keep it, and the choices and rights you have. We do not sell your personal information, and we do not use it for advertising."
    >
      <LegalSection title="1. Who we are and how to contact us">
        <p>Aplyvio (<a href="https://aplyvio.com" className={a}>aplyvio.com</a>) is operated by {LEGAL.operator}. For any privacy question or request, email <strong>{LEGAL.contactEmail}</strong>.</p>
      </LegalSection>

      <LegalSection title="2. What Aplyvio does">
        <p>Aplyvio helps you discover opportunities, keep your profile and résumé, and prepare applications. If your account has access to Apply with Aplyvio, you can choose to authorize automated filling and submission. After you enable that authorization, clicking Apply with Aplyvio authorizes us to open that specific application, enter your saved information, attach your selected résumé and submit on your behalf when the required questions and checks are complete. We do not send applications merely because you save a listing or upload a résumé.</p>
        <p>Automated applications run in a browser hosted by Browser Use Cloud. The provider processes the application pages, the answers entered, the résumé used and browser interactions needed to run the application. The employer and its application provider receive information as it is entered or uploaded; this can happen before the final Submit click. Their terms and privacy notices apply to information they receive.</p>
        <p>You choose whether Aplyvio may use saved legal/eligibility answers, acknowledge required application privacy notices, certify the accuracy of your saved information, or use or decline voluntary demographic answers. We do not infer these answers. Optional marketing, SMS and talent-network opt-ins are not accepted automatically. Questions outside your saved information and permissions pause for your answer. A CAPTCHA or login may require your action. Completing a CAPTCHA can allow the already-authorized application to submit automatically without a second confirmation.</p>
        <p>You can cancel pending applications and turn off future automated submission in In Progress or Profile. Cancellation cannot recall information already shared or a submission already received. We show Submitted only when confirmation is found; if an attempted submission cannot be confirmed, we show an uncertain result and do not automatically submit it again. Private-beta access and safety limits can restrict or hold applications even when authorization is on.</p>
      </LegalSection>

      <LegalSection title="3. Information you provide when you sign up and use Aplyvio">
        <ul>
          <li><strong>Account:</strong> your email address, and a password if you sign up with email (stored only as a secure hash by our authentication provider), or the Google account information described in section 4.</li>
          <li><strong>Onboarding and profile:</strong> name, optional age, phone, city, school, degree, major, minor, graduation date, GPA, links, skills, experience, projects, the opportunities you are looking for, fields of interest and preferences.</li>
          <li><strong>Questionnaire and application preferences:</strong> optional answers such as availability, start date, work authorization, sponsorship, expected pay and reusable written answers. You can decline these questions.</li>
          <li><strong>Voluntary self-identification:</strong> optional demographic answers (for example gender, ethnicity or veteran status). They are never required, never inferred by AI and never used to rank or filter opportunities.</li>
          <li><strong>Résumés and saved internships:</strong> see section 10.</li>
          <li><strong>Applications:</strong> application run status, questions and answers supplied for an application, selected résumé metadata, standing permissions, authorization records and confirmation evidence.</li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Google Sign-In: what Google account information we receive">
        <p>If you choose <strong>Continue with Google</strong>, Aplyvio uses Google Sign-In <strong>only to authenticate you</strong> (create your account and sign you in). We request only Google’s basic <code>email</code> and <code>profile</code> permissions, and through them receive:</p>
        <ul>
          <li>your name (full, first and last name),</li>
          <li>your email address and whether Google has verified it,</li>
          <li>a link to your Google profile photo, and</li>
          <li>your Google account ID.</li>
        </ul>
        <p>Google also issues a short-lived access token limited to these permissions. Aplyvio does not use or keep it, and we never request offline access to your Google account. We never see your Google password.</p>
      </LegalSection>

      <LegalSection title="5. How we use Google account information">
        <ul>
          <li>to create your Aplyvio account and sign you in;</li>
          <li>to recognise you when you sign in again, and to open your existing Aplyvio account when its email address exactly matches your Google email;</li>
          <li>to fill in your name in a new profile, which you can edit at any time; and</li>
          <li>to send you account-related emails at that address.</li>
        </ul>
        <p>If you keep a Google-derived name or contact email in your saved profile and authorize an application, those profile details can be shared with Browser Use Cloud and that selected employer. We do not send Google account IDs, Google sign-in tokens or Google profile photos for applications. We do not request additional Google permissions or access Gmail, Drive or other Google services. Google sign-in information is not used for advertising, sale or model training. OpenAI receives only the text of a résumé you separately choose to process, not Google authentication metadata.</p>
      </LegalSection>

      <LegalSection title="6. Whether and where Google account information is stored">
        <p>Your Google name, email address, profile photo link and Google account ID are stored with your account by our authentication provider, Supabase, in {LEGAL.hostingRegion}. Your name is also copied into your Aplyvio profile. We keep this information while your account exists and delete it when your account is deleted (see section 16).</p>
      </LegalSection>

      <LegalSection title="7. How Google account information is shared">
        <p>Google sends your account information directly to <strong>Supabase</strong>, which runs Aplyvio’s sign-in and database on our behalf. The saved profile/contact details you choose to use for an application may be shared with Browser Use Cloud and the selected employer as described above. We do not share Google account IDs, Google sign-in tokens or Google profile photos for applications, and do not sell Google sign-in information or provide it to advertisers, data brokers or AI services. We may disclose information where required by law.</p>
      </LegalSection>

      <LegalSection title="8. Google information we do not access">
        <p>Aplyvio does not request or access your Gmail, Google Drive, Google Contacts, Google Calendar, YouTube, Google Photos or any other Google service or data beyond the sign-in information listed in section 4.</p>
      </LegalSection>

      <LegalSection title="9. How to revoke Google Sign-In access">
        <p>You can remove Aplyvio’s access at any time in your Google Account under <a href="https://myaccount.google.com/connections" className={a} rel="noopener noreferrer" target="_blank">Security → Third-party apps &amp; services</a>. Revoking access stops future Google sign-ins but does not delete your Aplyvio account or data; to delete them, email {LEGAL.contactEmail} (section 17).</p>
      </LegalSection>

      <LegalSection title="10. Résumés, profiles, questionnaire answers and saved internships">
        <p>Résumés you upload (PDF or Word) are stored in a private storage area that only your account can access. Your profile, questionnaire answers, application preferences and saved internships are stored in our database and are visible only to your account. You can edit your answers and delete résumés at any time in the app.</p>
      </LegalSection>

      <LegalSection title="11. Optional AI résumé processing (OpenAI), only with your consent">
        <p>Fill from Resume is optional. Only if you tick the consent box for a specific résumé and choose <em>Extract my information</em>, we send the text of that résumé, including any contact details in it, to <strong>OpenAI</strong> to suggest profile answers. We do not send your Google account information, your other profile answers, eligibility answers or demographic answers. OpenAI does not use data sent through its API to train its models by default, and may keep it for up to 30 days for abuse monitoring.</p>
        <p>We do not store the extracted résumé text. Suggested answers are kept privately in your account for 7 days so you can review them, then removed. Nothing is added to your profile until you approve it, and existing answers are replaced only when you explicitly approve each replacement. We keep a short record of each extraction (time, status, a fingerprint of the file and your consent) to honour your consent and our daily usage limits. You can always fill in your profile manually instead.</p>
      </LegalSection>

      <LegalSection title="12. Optional voice answers (speech transcription), only with your consent">
        <p>During onboarding and on your questionnaire you can answer by voice instead of typing — either one question at a time, or by speaking freely about yourself (“Tell Aplyvio about yourself”). This is optional and off by default. Only after you tick the consent box and choose to send a recording, Aplyvio sends that audio to <strong>OpenAI</strong> to convert it to text (transcription) and to suggest which of your profile and questionnaire answers it matches; for a free-form recording it also suggests education, skills, interests and experience, project or leadership items you describe. We send only the recording you choose; we do not send it with your name, résumé, eligibility, demographic or Google information. Aplyvio does <strong>not</strong> intentionally retain your recording or the transcript in permanent storage — they stay in your browser tab and in the one request to OpenAI. OpenAI does not use data sent through its API to train its models by default, and may keep it for up to 30 days for abuse monitoring. Your microphone turns on only when you click record and turns off when you stop. Nothing is saved until you review each suggestion and choose to save it; the details you approve are then saved to your profile, questionnaire or experience list like any other answer, and Aplyvio may reuse your approved professional information to help prepare future internship applications. Suggestions you do not confirm are never saved or treated as verified. Eligibility, sponsorship, relocation and any legal, consent or demographic questions are never answered by voice or AI — you answer those with direct choices. You can always choose <em>Type instead</em> or use the standard questionnaire.</p>
      </LegalSection>

      <LegalSection title="13. Third-party services that process student data">
        <ul>
          <li><strong>Browser Use Cloud:</strong> hosts the browser used for applications you authorize. Application pages, answers, the selected résumé and browser interactions are processed through that service. Aplyvio requests fresh browser sessions with recording disabled and no persistent browser profile. Recording disabled is not a promise of zero provider logs or zero retention; provider terms and retention practices apply. No zero-data-retention account setting has been independently established for this beta.</li>
          <li><strong>Employers and their application providers:</strong> receive the application information you authorize Aplyvio to enter and submit. They act under their own privacy notices and may retain it independently after you delete your Aplyvio account. They may receive entered information before submission.</li>
          <li><strong>Employer verification providers:</strong> Google and other providers may process browser/network information when an employer requires a verification widget. Completing a real verification remains your action.</li>
          <li><strong>Supabase</strong>: authentication (including Google Sign-In), database, private résumé storage and server functions.</li>
          <li><strong>Google</strong>: Google Sign-In, if you choose it, and Firebase Hosting, which delivers the website.</li>
          <li><strong>OpenAI</strong>: the text of a résumé you choose, only when you request Fill from Resume; and the audio of a voice answer you choose, only when you use optional voice onboarding.</li>
          <li><strong>{LEGAL.emailProvider}</strong>: sends account emails such as email confirmation and password reset.</li>
        </ul>
        <p>Application filling and submission do not call an AI model in this implementation. OpenAI is used only when you request résumé extraction or use optional voice onboarding.</p>
        <p>Our service providers process information on our behalf under their terms and security practices. Employers and their application providers receive your information under their own privacy notices. We may disclose information if required by law, or to protect the rights and safety of our users. We do not sell personal information.</p>
      </LegalSection>

      <LegalSection title="14. Security and access controls">
        <ul>
          <li>Database access rules (row-level security) let each signed-in student read and change only their own records.</li>
          <li>Résumé files are kept in private storage that only the owning account can access.</li>
          <li>Passwords are stored only as secure hashes; connections to Aplyvio use HTTPS.</li>
          <li>Service keys, including the OpenAI key, are kept on the server and are never sent to your browser.</li>
          <li>AI résumé processing has per-student and daily limits.</li>
        </ul>
        <p>No system is perfectly secure, so please use a strong, unique password.</p>
      </LegalSection>

      <LegalSection title="15. Where data is stored">
        <p>Aplyvio’s database and résumé files are hosted by Supabase in {LEGAL.hostingRegion}. The website itself is delivered by Firebase Hosting. Our providers may process information in the United States and other countries where they operate.</p>
      </LegalSection>

      <LegalSection title="16. Retention and deletion">
        <p>Application history, saved application answers, permissions and confirmation records are kept to operate the feature and show its history. Operational usage-limit records and provider technical logs can have separate lifetimes. Deletion of account-linked application records does not delete recipient or employer copies. Pseudonymous operational usage-budget keys may remain after account deletion to enforce security and usage limits.</p>
        <ul>
          <li>Account information, including Google account information, is kept while your account exists.</li>
          <li>Résumé files are kept until you delete them or your account is deleted.</li>
          <li>AI suggestions are removed after 7 days; the extracted résumé text is never stored.</li>
          <li>When your account is deleted, we delete your account and Google sign-in information, profile, answers, résumés, saved internships and extraction records.</li>
          <li>Copies in database backups are removed when those backups are deleted, within {LEGAL.backupRetentionDays} days. Our providers’ technical logs expire on their own schedules. We keep limited records only where the law requires.</li>
        </ul>
      </LegalSection>

      <LegalSection title="17. Your rights: access, correction, export and deletion">
        <ul>
          <li><strong>Access and correction:</strong> view and edit your profile, questionnaire and preferences at any time in your account.</li>
          <li><strong>Deletion of files:</strong> delete uploaded résumés from the Résumé page.</li>
          <li><strong>Export or account deletion:</strong> email {LEGAL.contactEmail}. We will complete verified requests within {LEGAL.requestResponseDays} days.</li>
          <li><strong>Optional questions:</strong> you can decline any optional question, including all demographic questions.</li>
        </ul>
        <p>Depending on where you live, you may have additional rights, such as to object to certain processing. We will respond to verified requests as required by applicable law.</p>
      </LegalSection>

      <LegalSection title="18. Cookies, sign-in sessions, analytics and advertising">
        <p>To keep you signed in, your browser stores a sign-in session for aplyvio.com. Aplyvio does not use analytics, advertising or tracking cookies, does not run third-party advertising, and does not track you across other websites.</p>
        <p>Employer application pages and verification widgets loaded in the cloud browser may use their own cookies and storage under their own policies. The statement above about Aplyvio not running advertising or analytics does not describe those third-party pages.</p>
      </LegalSection>

      <LegalSection title="19. Children’s privacy and minimum age">
        <p>Aplyvio is not intended for anyone under {LEGAL.minimumAge}, and we do not knowingly collect their information. If you believe someone under {LEGAL.minimumAge} has created an account, email {LEGAL.contactEmail} and we will delete it.</p>
      </LegalSection>

      <LegalSection title="20. Changes to this policy and contact">
        <p>This policy is effective {LEGAL.effectiveDate}. We will post any update on this page with a new effective date, and tell you about significant changes by email or in the app. Questions: {LEGAL.contactEmail}. See also our <Link href="/terms" className={a}>Terms of Service</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
