import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  robots: LEGAL.reviewed ? undefined : { index: false, follow: false },
  title: "Privacy Policy",
  description: "How Aplyvio collects, uses, stores and protects your information.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary="Aplyvio helps students find internships and prepare applications. This policy explains what we collect, why, which service providers process it for us, how long we keep it, and the choices you have. We do not sell your personal information, and we do not use it for advertising."
    >
      <LegalSection title="Accounts and sign-in">
        <p>Accounts are managed by our authentication provider, <strong>Supabase</strong>. You can sign in in two ways:</p>
        <ul>
          <li><strong>Email and password.</strong> We store your email address; your password is stored only as a secure hash. We send a link to confirm your email address before your first sign-in.</li>
          <li><strong>Continue with Google.</strong> Google shares your name, email address, profile photo link and Google account ID with us, and confirms that your email address is verified. We use your name and email to create your account and copy only your name into your profile. We do not request access to your Gmail, Google Drive, contacts or calendar, and we never see your Google password.</li>
        </ul>
        <p>If you sign in with Google using the same email address as an existing Aplyvio account, both sign-in methods open that one account. A different email address creates a separate account.</p>
        <p>We use the information we receive from Google only to create your account, sign you in and show your name in your profile. We do not sell it, use it for advertising, share it with employers, send it to OpenAI or use it to train or improve AI models. You can remove Aplyvio’s access at any time in your Google Account under <a href="https://myaccount.google.com/connections" className="font-medium text-brand-700 underline" rel="noopener noreferrer" target="_blank">Third-party apps &amp; services</a>; your Aplyvio account remains until you ask us to delete it.</p>
        <p>To keep you signed in, your browser stores a sign-in session for this website. We do not use advertising or analytics cookies or tracking.</p>
      </LegalSection>

      <LegalSection title="Information you give us">
        <ul>
          <li><strong>Profile:</strong> name, contact details, school, degree, major, graduation date, GPA, links, skills, experience, projects and preferences you enter or approve.</li>
          <li><strong>Résumés:</strong> files you upload (PDF or Word), stored privately in your account.</li>
          <li><strong>Questionnaire and application preferences:</strong> optional answers such as availability, work authorization, sponsorship, expected pay and reusable answers. You can decline these questions.</li>
          <li><strong>Voluntary self-identification:</strong> optional demographic answers (for example gender, ethnicity or veteran status). They are never required, never inferred by AI and never used to rank or filter opportunities.</li>
          <li><strong>Saved internships</strong> you add to your shortlist.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Fill from Resume (AI), only with your consent">
        <p>If you tick the consent box for a specific résumé and choose <em>Extract my information</em>, we send the text of that résumé, including any contact details in it, to <strong>OpenAI</strong> to suggest profile answers. We do not send your other profile answers, eligibility answers or demographic answers. OpenAI does not use data sent through its API to train its models by default, and may keep it for up to 30 days for abuse monitoring.</p>
        <p>We do not store the extracted résumé text. The suggested answers are kept privately in your account for 7 days so you can review them, then removed. Nothing is added to your profile until you approve it, and existing answers are only replaced when you explicitly approve each replacement. We keep a short record of each extraction (time, status, a fingerprint of the file and your consent) to honour your consent and our daily usage limits. You can always fill in your profile manually instead.</p>
      </LegalSection>

      <LegalSection title="How we use information">
        <ul>
          <li>To run your account, show internships, keep your shortlist and prepare application answers you review.</li>
          <li>To send account emails, such as email confirmation and password-reset messages.</li>
          <li>To protect the service, prevent abuse (including usage limits) and fix problems.</li>
        </ul>
        <p>Internship listings come from employers’ public career boards. Aplyvio does not send your information to employers and does not submit applications for you: you review your answers and apply on the employer’s own website.</p>
      </LegalSection>

      <LegalSection title="Service providers">
        <ul>
          <li><strong>Supabase</strong>: database, authentication, private file storage and server functions. Hosted in {LEGAL.hostingRegion}.</li>
          <li><strong>Google</strong>: Firebase Hosting delivers the website; Google Sign-In if you choose it.</li>
          <li><strong>OpenAI</strong>: résumé text, only when you request Fill from Resume.</li>
          <li><strong>{LEGAL.emailProvider}</strong>: delivers account emails.</li>
        </ul>
        <p>These providers process information on our behalf under their own terms and security practices, and may process it in the United States and other countries where they operate. We may also disclose information if required by law, or to protect the rights and safety of our users.</p>
      </LegalSection>

      <LegalSection title="Security and retention">
        <p>Your records and résumé files are private to your account and protected by access rules in our database; connections use HTTPS. No system is perfectly secure, so please use a strong, unique password.</p>
        <ul>
          <li>We keep your account information while your account exists.</li>
          <li>AI suggestions are removed after 7 days; the extracted résumé text is never stored.</li>
          <li>Résumé files stay until you delete them or your account is deleted.</li>
          <li>When your account is deleted, we delete your profile, answers, résumés, saved internships and extraction records. Copies in our database backups are removed when those backups are deleted, within {LEGAL.backupRetentionDays} days. Our providers’ technical logs expire on their own schedules. We keep limited records only where the law requires.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Your choices and rights">
        <ul>
          <li>View and edit your profile, questionnaire and preferences at any time in your account.</li>
          <li>Delete uploaded résumés from the Résumé page.</li>
          <li>Decline optional questions, including all demographic questions.</li>
          <li>Ask for a copy of your information or for your account to be deleted by emailing {LEGAL.contactEmail}. We will complete verified requests within {LEGAL.requestResponseDays} days.</li>
        </ul>
        <p>Depending on where you live, you may have additional rights, such as to access, correct or delete your data or object to certain processing. We will respond to verified requests as required by applicable law.</p>
      </LegalSection>

      <LegalSection title="Children">
        <p>Aplyvio is not intended for anyone under {LEGAL.minimumAge}, and we do not knowingly collect their information. If you believe someone under {LEGAL.minimumAge} has created an account, contact us and we will delete it.</p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>We will post updates on this page and change the effective date. For significant changes we will notify you by email or in the app. See also our <Link href="/terms" className="font-medium text-brand-700 underline">Terms of Service</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
