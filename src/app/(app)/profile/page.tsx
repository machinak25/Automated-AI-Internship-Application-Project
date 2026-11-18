import type { Metadata } from "next";
import { ApplicationPreferencesPanel } from "@/components/profile/application-preferences/application-preferences-panel";
import { ProfileOverview } from "@/components/profile/profile-overview";
import { ProfileApplyAuthorization } from "@/components/apply/profile-apply-authorization";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <>
      <ProfileOverview />
      <ApplicationPreferencesPanel />
      <ProfileApplyAuthorization />
    </>
  );
}
