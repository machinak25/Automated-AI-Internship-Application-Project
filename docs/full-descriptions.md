# Full internship descriptions

Applyra can show an employer's complete job description (responsibilities,
qualifications, requirements and benefits) for Greenhouse, Lever and Ashby
listings. It appears in the same layout as the Stripe listings.

**Metadata-only is the default.** A board gets full descriptions only while it
has a current, approved grant in
[`config/internship-description-permissions.json`](../config/internship-description-permissions.json).
That file ships with **no grants**, so nothing changes until you add one.

## How it works

1. **Each scheduled run checks every board.** The worker looks the board up in
   the permission file. The grant has to be approved, unexpired, and match the
   board's provider, board ID and company name.
2. **With a grant,** the worker fetches each internship's full posting and
   converts it to **plain text**. Every HTML tag is removed, including scripts,
   event handlers, links, frames, styles and comments. The website then renders
   that text as text, never as HTML.
3. **Without a grant,** the worker stores facts and links only, as it does today.
   This still applies even if a provider happens to send description text.
4. **The database updates listings in place.** It uses the same rows and IDs,
   with no duplicates, and saved internships and application links are untouched.
   When an employer edits a posting, the next refresh updates the text.
5. **Removing or expiring a grant clears the text.** The next refresh stores
   metadata only, which clears that board's descriptions in place.

**Stripe isn't affected.** Its listings are kept up to date by the manual
importer, and it can't be listed in this file.

No database migration is needed: migrations 0005/0006 already store and update
descriptions. The GitHub Actions workflow needs no change either: its scheduled
`run` reads the committed permission file.

## Enabling full descriptions for an employer

1. **Record the permission you hold.** For example, an email from the employer
   or a content licence. A public posting is not permission.
2. **Add a grant to `grants`.** Copy the `example` block in the file and fill in
   the board's `provider`, `boardId` and `company` exactly as the pipeline shows
   them. Also fill in `evidenceType`, `evidence` (what the permission is and
   where it is filed), `reviewedBy`, `reviewedAt` and `expiresAt`.
3. **Validate the file.** Run
   `npm run internships:pipeline -- validate-config` and check that it reports
   `boardsWithFullDescriptions`.
4. **Test it against the test project first.** Run step 10 of
   `supabase/test-project/README.md`, or run the worker with the test project's
   key.
5. **Commit and push the file.** From the next scheduled run on, that board's
   listings show their full description. To see it sooner, run the workflow
   manually.

To stop showing a board's descriptions, delete its grant or set `status` to
`"revoked"`, then commit.
