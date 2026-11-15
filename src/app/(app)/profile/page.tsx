import type { Metadata } from "next";
import { ApplicationPreferencesPanel } from "@/components/profile/application-preferences/application-preferences-panel";
import { ProfileOverview } from "@/components/profile/profile-overview";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <>
      <ProfileOverview />
      <ApplicationPreferencesPanel />
    </>
  );
}
