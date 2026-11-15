import type { ComponentType } from "react";
import type { SectionKey } from "@/lib/setup";
import type { SectionFormProps } from "../use-section-form";
import { AdditionalSection } from "./additional-section";
import { ApplicationSection } from "./application-section";
import { DisclosuresSection } from "./disclosures-section";
import { EducationSection } from "./education-section";
import { ExperienceSection } from "./experience-section";
import { PersonalSection } from "./personal-section";
import { PreferencesSection } from "./preferences-section";
import { SkillsSection } from "./skills-section";

/** The editable form for each section, used by both the questionnaire and the profile page. */
export const SECTION_FORMS: Record<SectionKey, ComponentType<SectionFormProps>> = {
  personal: PersonalSection,
  education: EducationSection,
  experience: ExperienceSection,
  skills: SkillsSection,
  preferences: PreferencesSection,
  application: ApplicationSection,
  additional: AdditionalSection,
  disclosures: DisclosuresSection,
};
