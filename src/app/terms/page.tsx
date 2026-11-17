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
          <li>Aplyvio helps you organize your information and prepare application answers. <strong>You submit applications yourself</strong> on the employer’s website; Aplyvio does not submit them for you.</li>
          <li>We do not guarantee interviews, offers or any hiring outcome, and we are not an employer, recruiter or employment agency.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Your information and AI suggestions">
        <p>You keep ownership of the information and files you add. You give us permission to store and process them only to provide Aplyvio to you, as described in our <Link href="/privacy" className="font-medium text-brand-700 underline">Privacy Policy</Link>.</p>
        <p>AI suggestions, for example from Fill from Resume, can be wrong or incomplete. Review every suggestion before saving it, and check every answer before you submit it to an employer. You are responsible for the accuracy of what you submit. Eligibility, legal, consent and demographic questions are always yours to answer.</p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <ul>
          <li>Provide truthful information, and only upload content you have the right to use.</li>
          <li>Do not misuse Aplyvio: no scraping or automated bulk access, no attempts to break security, get around usage limits or access other people’s data, and no use that harms employers or other users.</li>
          <li>Do not use Aplyvio to submit false, misleading or spam applications.</li>
          <li>Do not upload or share sexual or intimate images of any person without their consent, or any content that sexualizes minors. Aplyvio does not generate images, audio or video, and its only AI feature suggests profile answers from a résumé you choose.</li>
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
