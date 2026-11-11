# Supabase setup for Applyra

The app expects a few tables, columns and a storage bucket that are created by
`schema.sql` in this folder. Until it has been run, signed-in pages show a
"Database setup required" notice.

## 1. Run the schema

1. Open your project at <https://supabase.com/dashboard>.
2. In the left sidebar click **SQL Editor**, then **New query**.
3. Open `supabase/schema.sql` from this repository in VS Code, select all, copy.
4. Paste into the SQL Editor and click **Run**.
5. You should see "Success. No rows returned".

The file is safe to run more than once. It never deletes data.

What it creates:

| Object | Purpose |
| --- | --- |
| New columns on `public.profiles` | Expanded profile and opportunity preferences |
| `public.questionnaire_responses` | Universal application questionnaire answers |
| `public.resumes` | One row per uploaded resume |
| Storage bucket `resumes` (private, 5 MB, PDF/DOCX) | The resume files themselves |
| Row Level Security policies | Each user can only read and write their own rows and files |

## 2. Allow the auth redirect URLs

Email verification and password-reset links send users back to the site, and
Supabase only follows URLs you have allow-listed.

1. Dashboard -> **Authentication** -> **URL Configuration**.
2. Under **Redirect URLs** add:
   - `http://localhost:3000/**`
   - your deployed site, e.g. `https://YOUR-SITE.web.app/**`
3. Set **Site URL** to your deployed site once you have one.

## 3. Check the existing `profiles` policies (one-time)

Dashboard -> **Authentication** -> **Policies** -> `profiles`. You should see
policies that let authenticated users select, insert and update rows where
`auth.uid() = user_id`. If any are missing, add them the same way the ones in
`schema.sql` are written for `questionnaire_responses`.
