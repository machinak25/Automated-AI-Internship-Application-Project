# Aplyvio — Harmonic AI demo readiness (TEST environment, 2026-11-17)

Everything below was verified on the **TEST** website (`http://localhost:3100` → Supabase TEST `fuhcepacsnnqfovlhkof`)
with synthetic students and fictional résumés. MAIN and the public website were not changed.

## What works today (verified)

| Capability | Status |
|---|---|
| Sign-up page, log-in | Renders and works. TEST requires e-mail confirmation (see blockers). |
| Fill from Resume | Upload a PDF/DOCX → consent → one AI extraction (GPT-6 Luna) → review → save. Live: name, email, phone, city/state, school, degree, major, expected graduation month/year, GPA, links, skills, spoken languages, internships, jobs, projects, leadership. |
| Review safety | Existing answers are never replaced without an explicit "I approve replacing" tick (enforced in the page **and** the database). Matching answers show "Already in your profile". Stale reviews and declined questions are refused. Re-saving never duplicates entries. Eligibility, sponsorship and demographic answers are never suggested. |
| Honest messages | Save messages say exactly what changed ("Saved 1 reviewed answer and 2 new entries" / "Nothing new was saved"). |
| Onboarding | Résumé step → extraction/review → only unanswered steps → a final checklist of every required answer still missing (each linked). "Finish setup" stays disabled until all are answered; "Prefer not to answer" counts for eligibility questions; demographics stay optional. Progress persists across reloads. |
| Explore | **1,791 genuine internships/co-ops** (2026-11-17) from 380 employers' public Greenhouse/Lever/Ashby boards, ingested with MAIN's own 2,000-board config; 1,757 identical to MAIN (same links), no duplicates, no test fixtures. Keyword + location search, work arrangement, **internship/co-op**, category, newest-first/deadline sort, pagination, saving, logos, employer links. |
| Apply with Aplyvio | On every card and details page. Opens the assisted-application workspace: names the employer application, uses the saved profile/résumé, inspects questions, requires student approval for every decision and an explicit authorization, and never submits. When autofill cannot run it shows **"Continue on the employer's application page"** with the real employer link and a copy-ready application kit. |

## Verified demo script

1. Log in as the synthetic student (TEST) → dashboard.
2. Résumé → upload a fictional résumé → tick consent → **Extract my information** (≈10 s) → review: approve new items,
   see "Already in your profile" and the replacement-approval box → **Save** → accurate confirmation.
3. `/onboarding` → missing-questions checklist → answer → **Finish setup** → dashboard.
4. Explore → filter (e.g. Co-ops) → open a role → **Apply with Aplyvio** → workspace → *Find application questions*.
   In TEST this shows the honest hand-off (live autofill is switched off) with the employer link and copyable answers.

## Limitations (say these out loud in the demo)

- **Live autofill is off in TEST.** Opening and filling a real employer form uses a paid cloud browser (Browser Use) and
  `AUTO_APPLY_ALLOW_LIVE=false`. The demo shows the review-first workflow and the truthful fallback, not a filled form.
- Assisted autofill supports Greenhouse, Lever and Ashby URLs only (≈83% of TEST listings); other employers get the fallback.
- Aplyvio never submits; the student always submits on the employer's site.
- Fresh sign-ups in TEST must confirm their e-mail; demo with an already-confirmed account.
- AI extraction is good on the tested formats, not proven on scanned PDFs or unusual layouts.
- TEST and MAIN are ingested independently from the same boards, so counts drift slightly (MAIN 1,859 vs TEST 1,791 on 2026-11-17: MAIN's 21 legacy Stripe rows plus postings closed or opened since each last refresh). Compare with `node scripts/supabase-test/compare-catalogs.mjs`.

## Remaining launch blockers (need owner approval)

1. MAIN: apply migrations `0007_resume_prefill.sql` and `0011_resume_prefill_review_again.sql` (after backup).
2. MAIN: deploy `resume-prefill`, set `OPENAI_API_KEY`, `RESUME_PARSING_ENABLED`, `OPENAI_MODEL=gpt-6-luna`,
   `RESUME_ALLOWED_ORIGINS` = production origins only.
3. Public site: build with `NEXT_PUBLIC_RESUME_PREFILL_ENABLED=true` (and Auto-Apply flags if wanted), then deploy.
4. Live autofill: paid Browser Use budget + `AUTO_APPLY_ALLOW_LIVE=true` on a reviewed backend, tested on safe forms first.
5. Production e-mail confirmation (custom SMTP) for real sign-ups.

## Run the TEST website locally

```sh
cd ~/Desktop/applyra
node scripts/supabase-test/dev-test-frontend.mjs      # http://localhost:3100 (TEST only; refuses MAIN settings)
npm run auto-apply:serve                               # optional: Auto-Apply backend on :8788 (TEST env files)
```

Free test suites: `npm run resumes:test`, `npm run resumes:test:edge`, `npm run auto-apply:test`,
`npm run internships:test`, `node --test scripts/tests/*.test.mjs`, `node --test scripts/browser-use-test/real-forms/tests/*.test.mjs`,
`npx tsc --noEmit`, `npx eslint .`.
