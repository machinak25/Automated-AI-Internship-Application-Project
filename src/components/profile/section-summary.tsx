"use client";

import { useSession } from "@/components/app/session-provider";
import {
  ENTRY_META,
  EXPERIENCE_TYPES,
  formatEntryDates,
  sortEntries,
  type EntryType,
  type ProfileEntry,
} from "@/lib/entries";
import {
  ACADEMIC_YEARS,
  AVAILABILITY,
  DEGREE_LEVELS,
  ETHNICITY_OPTIONS,
  FIELDS_OF_INTEREST,
  GENDER_OPTIONS,
  MONTHS,
  OPPORTUNITY_TYPES,
  PHONE_TYPES,
  VETERAN_OPTIONS,
  WORK_MODES,
  labelFor,
  labelsFor,
} from "@/lib/options";
import { fullNameOf } from "@/lib/profile";
import type { QuestionKey, Questionnaire } from "@/lib/questionnaire";
import type { AccountData, SectionKey } from "@/lib/setup";

type Row = { label: string; value: string; wide?: boolean };

function yesNo(value: boolean | null | undefined) {
  return value == null ? "" : value ? "Yes" : "No";
}

function tri(q: Questionnaire | null, key: QuestionKey) {
  if (q?.declined_questions.includes(key)) return "Prefer not to answer";
  return yesNo(q?.[key] as boolean | null | undefined);
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${MONTHS[month - 1]?.label ?? ""} ${day}, ${year}`;
}

function rowsFor(key: SectionKey, data: AccountData, email: string): Row[] {
  const { profile: p, questionnaire: q, disclosures: d } = data;

  switch (key) {
    case "personal":
      return [
        { label: "Legal name", value: fullNameOf(p) },
        { label: "Preferred name", value: p?.preferred_name ?? "" },
        { label: "Email", value: email },
        ...(p?.contact_email ? [{ label: "Resume contact email", value: p.contact_email }] : []),
        {
          label: "Phone",
          value: p?.phone
            ? [
                p.phone_country_code,
                p.phone,
                p.phone_type ? `(${labelFor(PHONE_TYPES, p.phone_type)})` : "",
              ]
                .filter(Boolean)
                .join(" ")
            : "",
        },
        {
          label: "Address",
          value: [
            p?.address_line1,
            [p?.city, p?.state].filter(Boolean).join(", "),
            p?.postal_code,
            p?.country,
          ]
            .filter(Boolean)
            .join(" · "),
          wide: true,
        },
        { label: "Age", value: p?.age?.toString() ?? "" },
        { label: "LinkedIn", value: p?.linkedin_url ?? "" },
        { label: "GitHub", value: p?.github_url ?? "" },
        { label: "Website", value: p?.portfolio_url ?? "" },
      ];

    case "education":
      return [
        { label: "University", value: p?.school ?? "" },
        { label: "Degree", value: labelFor(DEGREE_LEVELS, p?.degree_level) },
        { label: "Major", value: p?.major ?? "" },
        { label: "Minor", value: p?.minor ?? "" },
        { label: "Academic standing", value: labelFor(ACADEMIC_YEARS, p?.academic_year) },
        {
          label: "Expected graduation",
          value: p?.graduation_year
            ? [p.graduation_month ? MONTHS[p.graduation_month - 1]?.label : "", p.graduation_year]
                .filter(Boolean)
                .join(" ")
            : "",
        },
        { label: "GPA", value: p?.gpa?.toString() ?? "" },
      ];

    case "skills":
      return [
        { label: "Technical and professional", value: q?.technical_skills ?? "", wide: true },
        { label: "Programming languages", value: q?.programming_languages ?? "", wide: true },
        { label: "Software and tools", value: q?.software_tools ?? "", wide: true },
        { label: "Certifications", value: q?.certifications ?? "", wide: true },
        { label: "Languages spoken", value: q?.languages_spoken ?? "", wide: true },
      ];

    case "preferences":
      return [
        {
          label: "Looking for",
          value: labelsFor(OPPORTUNITY_TYPES, p?.opportunity_types ?? []).join(", "),
          wide: true,
        },
        {
          label: "Fields of interest",
          value: [
            ...labelsFor(
              FIELDS_OF_INTEREST,
              (p?.fields_of_interest ?? []).filter((field) => field !== "other")
            ),
            p?.fields_of_interest.includes("other")
              ? p.fields_of_interest_other || "Other"
              : "",
          ]
            .filter(Boolean)
            .join(", "),
          wide: true,
        },
        { label: "Preferred locations", value: p?.preferred_locations ?? "" },
        { label: "Work style", value: labelsFor(WORK_MODES, p?.work_modes ?? []).join(", ") },
        { label: "Available", value: labelsFor(AVAILABILITY, p?.availability ?? []).join(", ") },
        {
          label: "Paid only",
          value: p?.paid_only == null ? "" : p.paid_only ? "Paid only" : "Paid or unpaid",
        },
        { label: "Industries and roles", value: p?.target_roles ?? "", wide: true },
        { label: "Other preferences", value: p?.additional_preferences ?? "", wide: true },
      ];

    case "application":
      return [
        { label: "Authorized to work in the U.S.", value: tri(q, "authorized_to_work_us") },
        { label: "Requires sponsorship", value: tri(q, "requires_sponsorship") },
        { label: "Willing to relocate", value: tri(q, "willing_to_relocate") },
        { label: "Available to start", value: formatDate(q?.earliest_start_date) },
        { label: "Hours per week", value: q?.hours_per_week?.toString() ?? "" },
        { label: "Full internship term", value: yesNo(q?.available_full_term) },
        { label: "Currently enrolled", value: yesNo(q?.currently_enrolled) },
        {
          label: "Needs to be paid",
          value: q?.prefers_paid == null ? "" : q.prefers_paid ? "Yes" : "Either",
        },
        { label: "Work authorization notes", value: q?.work_authorization_notes ?? "", wide: true },
        {
          label: "Employer-specific answers",
          value:
            data.employerAnswers.length > 0
              ? data.employerAnswers.map((answer) => answer.employer_name).join(", ")
              : "",
          wide: true,
        },
      ];

    case "additional":
      return [
        { label: "Professional summary", value: q?.professional_summary ?? "", wide: true },
        { label: "Career interests", value: q?.career_interests ?? "", wide: true },
        { label: "Research interests", value: p?.research_interests ?? "", wide: true },
        { label: "Research experience", value: yesNo(q?.has_research_experience) },
        { label: "Research summary", value: q?.research_experience_summary ?? "", wide: true },
        { label: "Lab techniques", value: q?.lab_techniques ?? "", wide: true },
        { label: "Other information", value: q?.additional_notes ?? "", wide: true },
      ];

    case "disclosures":
      return [
        { label: "Gender", value: labelFor(GENDER_OPTIONS, d?.gender) },
        { label: "Race / ethnicity", value: labelFor(ETHNICITY_OPTIONS, d?.ethnicity) },
        { label: "Veteran status", value: labelFor(VETERAN_OPTIONS, d?.veteran_status), wide: true },
      ];

    case "experience":
      return [];
  }
}

function EntryList({ types, entries }: { types: EntryType[]; entries: ProfileEntry[] }) {
  const groups = types
    .map((type) => ({
      type,
      items: sortEntries(entries.filter((entry) => entry.entry_type === type)),
    }))
    .filter((group) => group.items.length > 0);

  if (groups.length === 0) return null;

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.type}>
          <p className="text-[12px] font-medium uppercase tracking-wide text-slate-400">
            {ENTRY_META[group.type].plural}
          </p>
          <ul className="mt-1.5 space-y-2">
            {group.items.map((entry) => {
              const dates = formatEntryDates(entry);
              return (
                <li key={entry.id} className="text-sm">
                  <span className="font-medium text-navy-900">{entry.title}</span>
                  {entry.organization && (
                    <span className="text-slate-600"> · {entry.organization}</span>
                  )}
                  {dates && <span className="text-slate-400"> · {dates}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Read-only view of everything saved in one section. */
export function SectionSummary({ sectionKey }: { sectionKey: SectionKey }) {
  const session = useSession();
  const rows = rowsFor(sectionKey, session, session.email);

  const entryTypes: EntryType[] =
    sectionKey === "experience" ? EXPERIENCE_TYPES : sectionKey === "education" ? ["education"] : [];
  const hasEntries = session.entries.some((entry) => entryTypes.includes(entry.entry_type));

  const nothingSaved = rows.every((row) => !row.value) && !hasEntries;
  if (nothingSaved) {
    return <p className="text-sm text-slate-400">Nothing added yet.</p>;
  }

  return (
    <div className="space-y-5">
      {rows.length > 0 && (
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className={row.wide ? "sm:col-span-2" : undefined}>
              <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{row.label}</dt>
              <dd className="mt-1.5 whitespace-pre-line break-words text-sm text-navy-900">
                {row.value || <span className="text-slate-400">Not provided</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {hasEntries && <EntryList types={entryTypes} entries={session.entries} />}
    </div>
  );
}
