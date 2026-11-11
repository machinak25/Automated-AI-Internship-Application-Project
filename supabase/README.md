# Supabase setup for Applyra

The app expects tables, columns and a storage bucket that are created by the
SQL files in `supabase/migrations/`. Run them **in order**. Every file is safe
to run more than once and none of them delete or rewrite existing data.

| File | What it adds | Status |
| --- | --- | --- |
| `0001_profile_resume_questionnaire.sql` | Expanded `profiles` columns, `questionnaire_responses`, `resumes`, private `resumes` storage bucket | Already run on the shared project (2026-11-11) |
| `0002_onboarding_universal_questionnaire.sql` | Onboarding columns, `profile_entries`, `employer_answers`, `voluntary_disclosures`, more questionnaire columns | **Needs to be run** |

Until a migration has been run, signed-in pages show a "Database setup
required" notice and keep working with the data they can already read.

## How to run a migration

1. Open your project at <https://supabase.com/dashboard>.
2. In the left sidebar click **SQL Editor**, then **+** -> **Create a new snippet**.
3. Open the migration file in VS Code, select all (Cmd+A), copy (Cmd+C).
4. Paste into the SQL Editor and click **Run**.
5. You should see "Success. No rows returned".
6. Reload the site.

## Tables and who can read them

Every table has Row Level Security enabled with policies of the form
`auth.uid() = user_id`, so a signed-in user can only read and write their own
rows. Nothing is readable without signing in.

| Table | One row per | Purpose |
| --- | --- | --- |
| `profiles` | user | Identity, contact, education, preferences, onboarding progress |
| `questionnaire_responses` | user | Universal application answers (work eligibility, availability, skills, summary) |
| `profile_entries` | experience item | Work, internships, projects, leadership, activities, volunteering, accomplishments, previous schools |
| `employer_answers` | user + employer | Answers that differ per employer ("previously worked here?", "how did you hear?") |
| `voluntary_disclosures` | user | Optional self-identification answers, kept apart from everything else |
| `resumes` | uploaded file | Resume records; files live in the private `resumes` storage bucket |

## Auth redirect URLs

Email verification and password-reset links send users back to the site, and
Supabase only follows URLs you have allow-listed.

1. Dashboard -> **Authentication** -> **URL Configuration**.
2. Under **Redirect URLs** add:
   - `http://localhost:3000/**`
   - your deployed site, e.g. `https://YOUR-SITE.web.app/**`
3. Set **Site URL** to your deployed site once you have one.

## Checking the policies by hand

Dashboard -> **Authentication** -> **Policies**. Each table above should list
select / insert / update / delete policies restricted to `auth.uid() = user_id`
(`profiles` has select / insert / update from the original setup).

To test isolation: sign up a second account, and confirm it sees an empty
profile and none of the first account's resumes or answers.
