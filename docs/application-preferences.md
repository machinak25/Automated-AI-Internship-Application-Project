# Application preferences and the answer library

Students can now save the extra details employers ask for in a new
**Application preferences** area at the bottom of the Profile page. The autofill
engine uses those details to answer more questions, without guessing.

Onboarding is unchanged and stays short. Everything here is optional, and each
question can be skipped.

## What a student can save

| Area | What it holds | Where it's stored |
|---|---|---|
| Timing | Internship terms (e.g. Summer 2027) and the latest end date | `application_preferences` |
| Work style | Full-time or part-time, and whether they're comfortable on site five days a week, with the locations they've confirmed | `application_preferences` |
| Expected pay | Amount, currency, how often, and whether it's negotiable | `application_preferences` |
| Name | How to pronounce it | `application_preferences` |
| Story material | Career goals, motivations, and a challenge they overcame | `application_preferences` |
| Work authorization outside the U.S. | Each country: authorized to work, needs sponsorship | `work_authorizations` |
| Export control (optional) | U.S. citizen, permanent resident, refugee, asylee or none | `export_control_eligibility` |
| Saved answers | Approved answers to employer questions, with where they apply, where they came from and when they were last confirmed | `answer_library` |
| Each application | Permission to autofill, how they found the job, confirmations, consent decisions, and permission to share demographics | `application_autofill_sessions` |

**Existing fields are reused, not copied.** The section shows them for reference:

- **Profile:** preferred name, work modes and seasons.
- **Questionnaire:** earliest start date, hours per week, relocation, and U.S. work authorization and sponsorship.
- **Experience:** current employer and role, projects, leadership and accomplishments.
- **Voluntary disclosures:** gender, ethnicity and veteran status.
- **Employer-specific answers:** "how did you hear" for a particular employer.

## The rules the autofill engine follows

1. **It never guesses.** A missing answer is left for the student, as is one they
   marked "Prefer not to answer".
2. **Legal answers are always confirmed for each application.** This covers work
   authorization, sponsorship and export control, which are matched to the job's
   country. One never stands in for another.
3. **Consent and opt-ins are the student's decision.** Text messages, AI
   notetakers and future contact always wait for the student's own Yes or No for
   that employer. They're never saved for reuse.
4. **Demographic questions need permission.** They're answered only from saved
   voluntary answers, and only when the student allows sharing for that
   application. A missing answer is never inferred: for example, choosing "Asian"
   doesn't imply "not Hispanic".
5. **"How did you hear about us?"** uses the true source.
   - If Applyra is listed, it's chosen.
   - "Other" is used only when no listed option could describe Applyra.
   - Otherwise, for example when only "Job Board" fits, the student confirms.
6. **Saved answers are checked before anything is left for AI.** A saved answer is
   reused only when all of these hold:
   - the question is equivalent after normalisation;
   - it applies to this employer or country;
   - the facts it depended on haven't changed (for example, the internship term);
   - it was confirmed within the last 365 days.
7. **Autofill needs permission first.** Some systems (Greenhouse, Ashby) send
   typed or attached data before Submit. Nothing is ever submitted.

## Applying the migration (not applied yet)

`supabase/migrations/0008_application_preferences.sql` only adds tables, and each
table is private to its owner through row-level security. To apply it:

1. Run it in the **test** Supabase project, after 0001–0007.
2. Check the Profile page against the test project.
3. Then, with approval, run it in production.

Until it's applied, the new section shows a "set up in the database" notice, and
the rest of the profile keeps working.

## Tests

- `node --test scripts/tests/application-preferences-database.test.mjs`
  - Runs in PGlite: each student sees only their own rows, signed-out visitors get nothing, and the constraints hold.
  - It's safe to run twice, and existing tables and policies stay unchanged.
- `node --test scripts/browser-use-test/real-forms/tests/` covers four things:
  - the matching rules;
  - the expected answers for all 51 real questions;
  - the local Chrome fixture (the question-bank form);
  - replicas of the 24 questions that couldn't be answered before (Chrome tests are skipped if Chrome isn't installed).

## Coordination with Codex

- **Codex's résumé pre-fill (migration 0007) is untouched.** It still fills only its own list of fields.
- **Profile files Codex is working on were left alone:** `profile.ts`, `profile-draft.ts`, `setup.ts`, the session provider and the onboarding flow.
- **The new section is self-contained.** The only shared file edited is `src/app/(app)/profile/page.tsx`, which gained one added component.
- **Migration number:** if Codex also plans a migration numbered 0008, one of them needs renumbering before either is applied.
