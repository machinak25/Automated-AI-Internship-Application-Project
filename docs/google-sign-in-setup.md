# "Continue with Google": setup you do yourself

Implemented with Supabase Auth's native Google provider (`signInWithOAuth`). No new auth system, no secret in the
website. The button appears only in builds made with `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` (TEST site:
`.env.frontend-test.local`; production: `node scripts/production/build-site.mjs --google`). If a project has not enabled
Google yet, the button explains that instead of opening an error page.

**Never paste the client secret into chat, a terminal or a file in this repo.** It goes only into the Supabase dashboard.

## 1. Google Cloud (one project, two OAuth clients)

1. https://console.cloud.google.com → create (or pick) a project, e.g. "Aplyvio".
2. **Google Auth Platform → Branding**: App name `Aplyvio`, user support email, developer contact email. App home page
   `https://aplyvio.com`. Privacy policy and terms links are needed before you **publish** the app (§4): use
   `https://aplyvio.com/privacy` and `/terms` once you have reviewed them (`src/lib/legal.ts`).
3. **Audience**: User type **External**. While the app is in **Testing**, add the Google accounts you will test with
   under *Test users* (only those can sign in until you publish).
4. **Data Access**: keep the default scopes `.../auth/userinfo.email` and `.../auth/userinfo.profile`, and add `openid`.
   Add nothing else (no sensitive scopes, so no Google security review).
5. **Clients → Create client → Web application**, twice:

| Client name | Authorized JavaScript origins | Authorized redirect URIs (exact) |
|---|---|---|
| `Aplyvio TEST` | `http://localhost:3100` | `https://fuhcepacsnnqfovlhkof.supabase.co/auth/v1/callback` |
| `Aplyvio Production` | `https://aplyvio.com`, `https://www.aplyvio.com`, `https://applyra-8a15d.web.app`, `https://applyra-8a15d.firebaseapp.com` | `https://hkwrkcaktrfwistwdclo.supabase.co/auth/v1/callback` |

   Keep each client's ID and secret for step 2 (copy them straight into Supabase). Separate clients mean a TEST secret
   can never be used for production.

The Google consent screen will mention `<project-ref>.supabase.co`, because that is where Google returns the student.
Showing `aplyvio.com` there instead needs Supabase's paid custom-domain add-on (optional).

## 2. Supabase: TEST first

1. https://supabase.com/dashboard/project/fuhcepacsnnqfovlhkof/auth/providers → **Google** → enable → Client ID and
   Client Secret from **Aplyvio TEST** → Save. Leave "Skip nonce checks" off.
2. https://supabase.com/dashboard/project/fuhcepacsnnqfovlhkof/auth/url-configuration → **Redirect URLs** → add exactly
   `http://localhost:3100/auth/callback`.
3. Do **not** turn off "Confirm email". Google accounts arrive already verified, so they skip the email step, while
   email/password sign-ups keep their confirmation.
4. Tell Claude "TEST Google is configured". It will check that the provider is enabled (public settings, no secret) and
   run the real sign-in test with you: a visible browser where you pick your Google account.

## 3. Supabase: MAIN (only after TEST passes and you approve)

1. https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/providers → **Google** → Client ID and Secret from
   **Aplyvio Production** → Save.
2. https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/url-configuration → Site URL `https://aplyvio.com`;
   Redirect URLs, add exactly: `https://aplyvio.com/auth/callback`, `https://www.aplyvio.com/auth/callback`,
   `https://applyra-8a15d.web.app/auth/callback`, `https://applyra-8a15d.firebaseapp.com/auth/callback`
   (keep the existing `/**` entries if you added them for e-mail links).
3. Then Claude builds with `--google`, deploys a Firebase preview, and after your approval deploys live.

## 4. Before inviting the public

In Google Auth Platform → **Audience**, click **Publish app** (moves from Testing to In production). With only the basic
scopes above, no Google review is needed, but publishing requires the privacy policy and home page links from §1.2.
Until then only your listed test users can sign in with Google; everyone else can still use email and password.

## How accounts behave

- **New Google user** → Supabase creates the account (email already verified by Google). Aplyvio copies only the
  name (full, first, last) into a new profile, then the student goes through normal onboarding (résumé, questions).
- **Returning user** → same account, same data; goes to the dashboard (or the allowed page they were opening).
- **Existing email/password user who clicks Google with the same address** → Supabase links the Google identity to that
  existing account (exact address match only; unconfirmed identities are removed to prevent account takeover). All
  résumés, answers, saved internships and preferences stay. Aplyvio does not merge anything else itself.
- **A different Google address** → a separate new account. The button's hint tells students to choose the Google
  account with the same email as their existing Aplyvio account.
- Résumé-extraction quotas are per account and unchanged.
