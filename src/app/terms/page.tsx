import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  robots: LEGAL.reviewed ? undefined : { index: false, follow: false },
  title: "Terms of Service",
  description: "The terms for using Aplyvio.",
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      summary={`These terms are an agreement between you and ${LEGAL.operator} ("we", "us") for your use of Aplyvio at aplyvio.com. By creating an account or using Aplyvio you agree to them and to our Privacy Policy. If you do not agree, please do not use Aplyvio.`}
    >
      <LegalSection title="Your account">
        <ul>
          <li>You must be at least {LEGAL.minimumAge} years old, and old enough to agree to these terms where you live, or have a parent or guardian’s permission.</li>
          <li>You can sign in with an email and password or with Google. If you use Google, Google’s own terms apply to your Google account.</li>
          <li>Keep your sign-in details secure. You are responsible for activity on your account; tell us at {LEGAL.contactEmail} if you think someone else has accessed it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="What Aplyvio does and does not do">
        <ul>
          <li>Aplyvio shows internship and co-op listings gathered from employers’ public career boards. We do not create, verify or guarantee listings, and roles may close or change at any time.</li>
          <li>Aplyvio helps organize your information and prepare application answers. Some accounts can use Apply with Aplyvio to fill and submit a specific application automatically after enabling standing authorization and clicking Apply for that opportunity. Other applications use an employer link and are submitted by you. Uploading a résumé or saving an opportunity does not authorize submission.</li>
          <li>We do not guarantee interviews, offers or any hiring outcome, and we are not an employer, recruiter or employment agency.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Automated application authorization">
        <p>Before turning on automated submission, review your saved information and the authorization options. You are responsible for truthful, current answers and for having permission to share your résumé. Aplyvio may use only the saved facts, answers and permission categories you authorize. It asks for required unknown answers and leaves optional unknown answers blank. It does not automatically accept marketing/SMS consent, arbitration or waivers, employment agreements, or unrelated permissions. Keep eligibility and legal answers current; Aplyvio does not infer them from your résumé.</p>
        <p>Once you click Apply, the application can continue in the background while the feature remains authorized. If it pauses for a question or CAPTCHA, supplying the missing answer or completing verification permits that same authorized application to continue and submit without another final review. Browser sessions expire and may need to refill an unsubmitted application within the usage limits. Submission is not guaranteed. A confirmation is not a guarantee of an interview or hiring outcome.</p>
        <p>You may cancel a pending application or revoke authorization for future work. Revocation/cancellation cannot withdraw a submission or undo disclosure already made. If Aplyvio cannot confirm the outcome after a submission attempt, do not immediately reapply; check with the employer to avoid duplicates. Employer rules and terms continue to apply, and Aplyvio stops when automation is prohibited or access controls require you to act.</p>
      </LegalSection>

      <LegalSection title="Your information and AI suggestions">
        <p>You keep ownership of the information and files you add. You give us permission to store and process them only to provide Aplyvio to you, as described in our <Link href="/privacy" className="font-medium text-brand-700 underline">Privacy Policy</Link>.</p>
        <p>AI suggestions, for example from Fill from Resume, can be wrong or incomplete. Review every suggestion before saving it. For automated applications, review your saved information and standing permissions before enabling them and keep them current; the application may submit without a separate final review after you click Apply. You are responsible for the accuracy of the information you authorize. Eligibility, legal, consent and demographic answers come only from your own answers and permissions.</p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <ul>
          <li>Provide truthful information, and only upload content you have the right to use.</li>
          <li>Do not misuse Aplyvio: no scraping or automated bulk access, no attempts to break security, get around usage limits or access other people’s data, and no use that harms employers or other users.</li>
          <li>Do not use Aplyvio to submit false, misleading or spam applications.</li>
          <li>Do not upload or share sexual or intimate images of any person without their consent, or any content that sexualizes minors. Aplyvio does not generate images, audio or video. Its AI features suggest profile answers from a résumé you choose and transcribe optional voice onboarding answers you record, always for your review before anything is saved.</li>
        </ul>
        <p>We may suspend or close accounts that break these terms or put Aplyvio or others at risk.</p>
      </LegalSection>

      <LegalSection title="Third-party sites and services">
        <p>Listings link to employer websites and application systems that we do not control, and their own terms and privacy policies apply when you use them.</p>
      </LegalSection>

      <LegalSection title="Changes, availability and closing your account">
        <p>Aplyvio may change, and features may be added, limited or removed. We may update these terms; we will post the new version here with a new effective date and tell you about significant changes. Continuing to use Aplyvio after changes take effect means you accept them. You can stop using Aplyvio at any time and ask us to delete your account by emailing {LEGAL.contactEmail}.</p>
      </LegalSection>

      <LegalSection title="Disclaimers and limitation of liability">
        <p>Aplyvio is provided “as is” and “as available”, without warranties of any kind, to the extent permitted by law. To the extent permitted by law, we are not liable for indirect, incidental or consequential damages, or for lost opportunities, arising from your use of Aplyvio, listings or third-party sites. Nothing in these terms limits rights you have under laws that cannot be waived.</p>
      </LegalSection>

      <LegalSection title="Governing law and contact">
        <p>These terms are governed by the laws of {LEGAL.governingLaw}, without regard to conflict-of-law rules. Questions about these terms: {LEGAL.contactEmail}.</p>
      </LegalSection>
    </LegalPage>
  );
}
