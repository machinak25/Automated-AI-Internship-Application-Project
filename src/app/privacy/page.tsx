import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { robots: LEGAL.reviewed ? undefined : { index: false, follow: false }, title: "Privacy Policy", description: "How Aplyvio collects, uses and protects your information." };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary="Aplyvio helps students find internships and prepare applications. This policy explains what information we collect, why, who processes it for us, and the choices you have. We do not sell your personal information."
    >
      <LegalSection title="Information you give us">
        <ul>
          <li><strong>Account:</strong> your email address and password (stored as a secure hash by our authentication provider).</li>
          <li><strong>Profile:</strong> name, contact details, school, degree, major, graduation date, GPA, links, skills, experience, projects and preferences you enter or approve.</li>
          <li><strong>Résumés:</strong> files you upload, stored privately in your account.</li>
          <li><strong>Questionnaire and application preferences:</strong> answers you choose to save, such as availability, work authorization or sponsorship, and expected pay. These are optional and you can decline them.</li>
          <li><strong>Voluntary self-identification:</strong> optional demographic answers (for example gender, ethnicity or veteran status). These are never required, never inferred by AI and never used to rank or filter opportunities.</li>
          <li><strong>Saved internships</strong> and notes about the roles you track.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Information collected automatically">
        <p>Our hosting and database providers process technical data such as IP address, browser type and request times to deliver the site and keep it secure. Your browser stores a sign-in session so you stay logged in. We do not use advertising or analytics cookies.</p>
      </LegalSection>

      <LegalSection title="Fill from Resume (AI)">
        <p>Only if you tick the consent box for a specific résumé, we send the text of that résumé, including contact details, to OpenAI to suggest profile answers. We do not send your other profile answers, eligibility or demographic answers. OpenAI does not use API data to train its models by default and may keep it for up to 30 days for abuse monitoring. Suggestions are kept privately in your account for 7 days so you can review them. Nothing is saved to your profile until you approve it, and existing answers are only replaced with your explicit approval. You can always fill in your profile manually instead.</p>
      </LegalSection>

      <LegalSection title="How we use information">
        <ul>
          <li>To run your account, show internships, keep your shortlist and prepare application answers you review.</li>
          <li>To send account emails such as confirmation and password-reset messages.</li>
          <li>To protect the service, prevent abuse and fix problems.</li>
        </ul>
        <p>Internship listings come from employers’ public career boards. Aplyvio does not submit applications for you: you review your answers and apply on the employer’s own website.</p>
      </LegalSection>

      <LegalSection title="Who processes information for us">
        <ul>
          <li><strong>Supabase</strong>: database, authentication, private file storage and server functions.</li>
          <li><strong>Google Firebase Hosting</strong>: delivers the website.</li>
          <li><strong>OpenAI</strong>: résumé text, only when you request Fill from Resume.</li>
          <li><strong>Resend</strong>: delivers account emails.</li>
        </ul>
        <p>These providers process information on our behalf under their own terms and security practices. Data may be processed in [hosting region] and other countries where they operate. We may also disclose information if required by law or to protect the rights and safety of users.</p>
      </LegalSection>

      <LegalSection title="Security and retention">
        <p>Your records and résumé files are private to your account and protected by access rules in our database; connections use HTTPS. No system is perfectly secure, so please use a strong, unique password. We keep your information while your account is active. AI suggestions are cleared after 7 days. When you ask us to delete your account, we delete your profile, answers, résumés and saved internships, except where we must keep limited records by law.</p>
      </LegalSection>

      <LegalSection title="Your choices and rights">
        <ul>
          <li>View and edit your profile, questionnaire and preferences at any time in your account.</li>
          <li>Delete uploaded résumés from the Résumé page.</li>
          <li>Decline optional questions, including all demographic questions.</li>
          <li>Ask for a copy of your information or for your account to be deleted by emailing {LEGAL.contactEmail}.</li>
        </ul>
        <p>Depending on where you live, you may have additional rights, such as to access, correct or delete your data or object to certain processing. We will respond to verified requests as required by applicable law.</p>
      </LegalSection>

      <LegalSection title="Children">
        <p>Aplyvio is not intended for children under 13, and we do not knowingly collect their information. If you believe a child has created an account, contact us and we will delete it.</p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>We will post updates on this page and change the effective date. For significant changes we will notify you by email or in the app. See also our <Link href="/terms" className="font-medium text-brand-700 underline">Terms of Service</Link>.</p>
      </LegalSection>
    </LegalPage>
  );
}
