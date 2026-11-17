# Aplyvio launch: account setup you do yourself (2026-11-17)

These steps need your accounts or credentials. Nothing here changes MAIN's data. After each section, tell Claude
"done" and it will verify what it can (DNS, settings) read-only. Migrations, production functions and the live
deploy still wait for your explicit approval (see `docs/production-deployment-plan.md`).

Current DNS for `aplyvio.com` (checked read-only): A `199.36.158.100` (Firebase), TXT `hosting-site=applyra-8a15d`,
TXT `v=spf1 -all`, `_dmarc` = `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s`, no MX, and no `www` record.
**Keep all of these.** The strict DMARC policy is fine for Resend because Resend signs with DKIM for `aplyvio.com`.
Do not add a second `_dmarc` record.

## 1. Email delivery with Resend → Supabase MAIN

Why: MAIN requires e-mail confirmation. Supabase's built-in mailer sends only 2 messages per hour, and only to your
project's team members, so real students would see "Email address not authorized".

### 1.1 Resend

1. Create an account at resend.com. The free plan covers launch volume; check resend.com/pricing for current limits.
2. **Domains → Add domain** → `aplyvio.com`. Region: **North Virginia (us-east-1)** unless most students are elsewhere.
   Keep the default return-path subdomain `send`.
3. Resend now shows three records. Their **values are unique to your domain**; copy them from Resend.

### 1.2 Squarespace DNS

Squarespace → **Domains** → `aplyvio.com` → **DNS** → **Custom records** → **Add record**, once per row:

| Type | Host (type exactly this) | Priority | Value (copy from Resend) |
|---|---|---|---|
| MX | `send` | `10` | e.g. `feedback-smtp.us-east-1.amazonses.com` |
| TXT | `send` | — | e.g. `v=spf1 include:amazonses.com ~all` |
| TXT | `resend._domainkey` | — | the long `p=…` DKIM key |

- Type only `send` or `resend._domainkey` in Host, never `send.aplyvio.com`.
- Leave TTL at the default. Do not change the existing A, TXT or `_dmarc` records, and do not add an MX record on `@`.
- Then click **Verify DNS Records** in Resend. Usually minutes, at most 72 hours.

### 1.3 Resend API key for Supabase

Resend → **API Keys** → **Create API key**: name `supabase-auth-smtp`, permission **Sending access**, domain
`aplyvio.com`. Copy it once and paste it only into Supabase in the next step. In the domain settings, keep **click and
open tracking off**, because tracking rewrites the confirmation links.

### 1.4 Supabase MAIN

1. **SMTP**: https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/smtp → enable Custom SMTP:

   | Field | Value |
   |---|---|
   | Sender email | `no-reply@aplyvio.com` |
   | Sender name | `Aplyvio` |
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the Resend API key from 1.3 |

   Keep "Minimum interval between emails" at its default.
2. **Rate limits**: https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/rate-limits. With custom SMTP the
   limit starts at 30 emails per hour. Raise it to what your Resend plan allows per day/hour (e.g. 100/hour), not higher.
3. **URL configuration**: https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/url-configuration
   - Site URL: `https://aplyvio.com`
   - Redirect URLs (add each): `https://aplyvio.com/**`, `https://www.aplyvio.com/**`,
     `https://applyra-8a15d.web.app/**`, `https://applyra-8a15d.firebaseapp.com/**`
4. **Email templates**: https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/auth/templates. In *Confirm signup*,
   *Reset password*, *Magic link*, *Change email* and *Invite*, replace any "Applyra" with "Aplyvio". Keep the
   `{{ .ConfirmationURL }}` link and keep the messages short, with no promotions. For example:
   - Confirm signup subject `Confirm your Aplyvio account`, body `Confirm your email to finish creating your Aplyvio account: <a href="{{ .ConfirmationURL }}">Confirm email</a>. If you didn't sign up, ignore this email.`
   - Reset password subject `Reset your Aplyvio password`, body `Use this link to choose a new password: <a href="{{ .ConfirmationURL }}">Reset password</a>. If you didn't ask, ignore this email.`
5. **Test**: Authentication → Users → **Invite user** (or sign up on the preview) with **your own** inbox. Check that it
   arrives from `no-reply@aplyvio.com`, is not in spam, and the link works. In Gmail, "Show original" should show
   `DKIM: PASS` and `DMARC: PASS`. This creates a real MAIN account for you; delete it afterwards if you like.

### 1.5 A contact inbox (needed by the Privacy Policy)

`aplyvio.com` cannot receive mail (no MX). Pick a mailbox provider (for example Google Workspace, or Zoho Mail's free
tier) and follow its MX/verification steps in Squarespace. If you will also *send* from that mailbox, its provider
will ask you to change the `@` SPF record from `v=spf1 -all` to include it. Follow the provider's exact value; this
does not affect Resend. Then put the address in `src/lib/legal.ts`.

## 2. Production OpenAI key and budget

1. platform.openai.com → **Create project** "Aplyvio Production" (separate from TEST).
2. Project settings → **Limits** (if the project restricts models, make sure `gpt-6-luna` is allowed; the function
   refuses any other model) → **Spend** → **Edit spend limit** → `$20` per month → **Enforce a hard limit** → Save. Add notification thresholds (e.g. $5 and $10) if offered.
   Enforcement can lag slightly, so spend may slightly exceed the limit. Once reached, extraction shows "The AI service
   is unavailable… continue manually". No retries; logged as `openai_spend_limit_reached`.
3. Project → **API keys** → create a key. If restricted permissions are offered, allow only what the Responses API
   needs and nothing else. (Menu names may differ slightly from this guide; the spend-limit steps are from OpenAI's
   current Spend limits guide.)
4. Paste it only at https://supabase.com/dashboard/project/hkwrkcaktrfwistwdclo/functions/secrets → **Add new secret**
   → name `OPENAI_API_KEY`. Do not reuse the TEST key; never paste it into chat or a terminal.

Cost: TEST extractions measured 988 in / 1,318 out tokens = $0.000758 and 901 / 890 = $0.000535. Built-in caps:

| Control | Where | Effect |
|---|---|---|
| One model, `gpt-6-luna`, no fallback | `_shared/openai-model.ts` | No silent switch to a pricier model |
| ≤ 10,000 output tokens, reasoning off | `resume-prefill/model.ts` | Max ≈ $0.005 output per call |
| ≤ 40,000 characters / 12 pages / 5 MB | `_shared/resume-contract.ts`, `extract.ts` | Bounded input (≈ $0.001) |
| One request per job, no automatic retries | `model.ts` | A failure never multiplies spend |
| Same file within 7 days reuses the saved result | `claim_resume_parse` (0007) | Re-clicking Extract is free |
| 3 extractions per student per 24 h, 100 per day overall, 30 s spacing | `claim_resume_parse` (0007) | Worst case ≈ 100 × $0.006 ≈ $0.60/day ≈ $18/month |
| Explicit consent per résumé | website + function | Nothing is sent without it |

A $20 hard limit sits above the worst case the caps allow. Note: the global cap of 100 extractions a day also
limits a launch-day surge; students beyond it see "processing limit, try again tomorrow" and can fill in manually.

## 3. Recoverable MAIN backup (do before any migration)

1. Plan check: Dashboard → **Settings → Billing**. On **Pro** or higher, open **Database → Backups** and confirm a
   daily backup from the last 24 h (optionally enable Point-in-Time Recovery). The Free plan has no dashboard backups.
2. Logical backup either way (works on every plan, verified locally, nothing written to MAIN):
   - Dashboard → **Connect** → *Session pooler* → copy the URI. Replace `[YOUR-PASSWORD]` with the database password
     (Database → Settings; resetting it is safe for the website and the import pipeline, which use API keys).
   - In Terminal:
     ```sh
     cd ~/Desktop/applyra
     printf 'MAIN_DATABASE_URL=%s\n' '<paste the URI>' > .env.supabase-main-admin.local && chmod 600 .env.supabase-main-admin.local
     ```
     (Git-ignored; `pg_dump` is already installed via Homebrew `libpq`.)
   - Tell Claude "backup file ready". It runs `node scripts/production/backup-main.mjs`, which takes the dump from
     one read-only snapshot and confirms row counts for accounts, profiles, answers, résumés, entries, bookmarks,
     disclosures, listings and storage metadata. The identical procedure was rehearsed on TEST: 11/11 tables matched.
   - Afterwards: copy `backups/main-*.dump` into an encrypted location (e.g. an encrypted disk image), and delete
     `.env.supabase-main-admin.local` once the launch is done.
3. Résumé files: database backups (dashboard or dump) do **not** contain Storage files. The launch migrations do not
   touch them. If you want a copy anyway, download the `resumes` bucket from Dashboard → Storage and keep it encrypted.
4. Restoring: for a full restore use the dashboard backup (Pro) or ask Claude to prepare a targeted `pg_restore` of
   specific tables. Never restore over MAIN without a fresh backup of its current state.

## 4. Privacy Policy and Terms (drafts on the `legal-review` preview)

- Review https://applyra-8a15d--legal-review-n78xweeh.web.app/privacy and `/terms` (expire 2026-11-23). The pages
  describe what the product actually does today; have them checked by a lawyer if you can.
- Fill in `src/lib/legal.ts`: operator legal name, contact e-mail (section 1.5), governing law, effective date. Then
  set `reviewed: true`, which removes the draft banner.
- Account deletion is by e-mail request (there is no in-app delete yet). Procedure: Dashboard → Storage → `resumes` →
  delete the folder named with the student's user ID, then Authentication → Users → delete the user. Every profile,
  answer, entry and bookmark row is removed with the account (`on delete cascade`).
- If students outside the U.S. will use Aplyvio, ask your reviewer about GDPR/UK requirements (lawful basis, data
  transfers).
