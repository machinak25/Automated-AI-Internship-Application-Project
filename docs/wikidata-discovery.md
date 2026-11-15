# Wikidata company discovery: real, read-only survey

## Actual result from this run

The real survey checked **100 distinct Wikidata company records and official-site
hostnames**. It read 60 official HTML pages and 30 explicitly linked career pages.
It verified **one ATS board**, with **6 matching internship/student opportunities
out of 29 published jobs**:

| Wikidata company | Official website | ATS | Actual board ID | Matches |
| --- | --- | --- | --- | ---: |
| Neowiz (`Q795583`) | https://www.neowiz.com/ | Lever (global) | `neowiz` | 6 |

Evidence: the official site's [career page](https://www.neowiz.com/kr/career)
explicitly linked to [the Lever board](https://jobs.lever.co/neowiz). The existing
Lever importer validated two stable paginated snapshots of the documented public
API at `https://api.lever.co/v0/postings/neowiz?mode=json`. Verification timestamp:
**2026-11-12 07:21:03 UTC**. Counts are observations at that time and may change.

The original pass stopped 14 companies at robots-file redirects. A second pass
retried only those ordinary redirect cases with safe redirect handling. It did
not retry/bypass robots denials, HTTP access blocks, or terms restrictions. Both
attempts are retained in the local results. Neowiz was found during this retry.
Its robots redirect ultimately returned 404, which is treated as unavailable/no
rules under the Robots Exclusion Protocol; this does not establish a content license.

**No internship was imported into Supabase or published.** A real pipeline intake
preview accepted the one exported candidate with `permissionsGranted: false`.
No scheduling, deployments, SQL, credentials or backend database clients were used.

The sample includes Quora, IMDb, RedDoorz, Mubi, Tubi, Hyundai Motor Company,
BlackRock, Penguin Random House, Target Corporation, Neowiz and 90 other records.
The complete table of all **100 actual names, Wikidata IDs, official website
statements, outcomes, board IDs and counts** is in the generated local report:

- `reports/wikidata-discovery.md`: readable report with all 100 companies.
- `reports/wikidata-discovery.json`: machine-readable details, page/robots
  status trails, Wikidata revisions, and earlier redirect attempts.
- `reports/wikidata-discovery.feed.json`: one technically verified candidate,
  in the existing discovery pipeline's feed format; permissions unreviewed.
- `reports/wikidata-pipeline-preview.json`: actual read-only intake result.
- `reports/wikidata-discovery-initial.json`: the initial 100-company pass.
- `reports/wikidata-entity-cache.json`: real Wikidata responses captured in this
  session, including website statements and revisions. Not synthetic test data.

These generated artifacts are Git-ignored. They contain public research metadata,
not passwords or service-role keys. Full job descriptions are not written to the
report or candidate feed.

## How companies were selected

Wikidata's SPARQL service timed out during the live attempt. The documented Action
API was reachable. Its CirrusSearch query used:

```text
haswbstatement:P31=Q783794 haswbstatement:P856
```

150 real item responses were retrieved in three paced entity batches, captured
at **2026-11-12 07:03:33 UTC**. When a subsequent request with cooperative
`maxlag=5` received a replication-lag warning, the survey reused those fresh real
responses rather than repeatedly querying the service. The run explicitly records
this cache use. It was not replaced with synthetic companies or manually chosen
known ATS customers.

The adapter kept the first 100 eligible distinct company IDs/official hostnames
in search relevance order. It required a direct company classification, an English
label, a current non-deprecated official-website statement, and no recorded
dissolution. It prefers preferred-rank website statements, HTTPS and shorter paths.
HTTP website facts are preserved in the report, but requests use HTTPS only.

This is a **convenience sample, not a representative employer sample**. Wikidata's
company classification can include associations, research bodies, subsidiaries,
legacy brands and other organizations; an item is not proof of an active hiring
business or verified corporate ownership. Website facts can also be stale.

Primary documentation:

- [Wikidata CC0 licensing](https://www.wikidata.org/wiki/Wikidata:Licensing)
- [Wikidata data access](https://www.wikidata.org/wiki/Wikidata:Data_access)
- [CirrusSearch statement queries](https://www.mediawiki.org/wiki/Help:Extension:WikibaseCirrusSearch)
- [Official website property P856](https://www.wikidata.org/wiki/Property:P856)
- [Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309.html)

## Run it again

This command does not load `.env.local` or `.env.importers.local`:

```sh
npm run internships:wikidata -- --limit 100 --report reports/wikidata-discovery.json
```

It queries Wikidata and then checks public websites. Progress appears one company
at a time. Reports are checkpointed after each company. Depending on site failures
and crawl delays, a 100-company run can take several minutes or longer.

To resume an interrupted real run without rechecking completed companies:

```sh
npm run internships:wikidata -- --resume --report reports/wikidata-discovery.json
```

Fresh successful API runs also save a `.wikidata-cache.json` alongside their
report. If Wikidata returns `maxlag`, honor the warning; wait or use a genuine
response cache no older than 24 hours. For the captured responses from this run:

```sh
npm run internships:wikidata -- --limit 100 \
  --wikidata-cache reports/wikidata-entity-cache.json \
  --report reports/wikidata-another-run.json
```

A normal `--resume` on a completed report simply regenerates artifacts from the
saved observations; it does not revalidate that old counts are still current.
Start a new report for a new live survey. `--resume --retry-redirects` performs one
additional check only for prior robots HTTP 3xx skips, keeping the previous attempt.

## Existing pipeline handoff, without a database write

The adapter exports the exact `version: 1`, `companies`, `next: null` format used
by the existing feed adapter. Explicit provider/board IDs pass the existing
candidate validator; supplied source permission claims are not accepted.

Run the existing pipeline's local intake preview without loading credentials:

```sh
node scripts/internships/pipeline.mjs preview \
  --feed reports/wikidata-discovery.feed.json \
  --report reports/wikidata-pipeline-preview.json
```

Actual output from this survey:

```json
{"dryRun":true,"records":1,"candidates":1,"unresolved":0,"permissionsGranted":false}
```

`--feed` is accepted only for preview. It cannot write to Supabase, onboard an
enabled source, or grant publication rights. No source was added to
`config/internship-pipeline.json`; the production registry was not queried.

Once there is a legitimate employer/ATS publication grant, an owner can separately
onboard this candidate using the [existing activation process](automated-internship-pipeline.md).
Wikidata's CC0 license applies to the company facts, **not employer job descriptions
or future republication**. Technical verification does not prove legal permission
or that every position on a shared parent-company board belongs to a subsidiary.
Shared/conflicting board associations are withheld from exported candidates.

## What the website checker does

- Starts only from Wikidata's supplied official website, with pinned public IPv4
  DNS and HTTPS. No guessed `/careers` paths or employer slugs.
- Reads robots first; applies bot-group and path-specific Allow/Disallow rules,
  wildcards and Crawl-delay. Handles bounded safe robots redirects. Missing robots
  (404/410) allows the bounded public check; unavailable/protected/error responses
  stop it. Crawl delays above the run budget are skipped.
- Paces public page requests at least 1.2 seconds apart within the run, with
  per-origin delays, request timeouts, body caps and redirect limits. Stops further
  requests to a page origin after HTTP 429. It never uses cookies, login sessions,
  passwords, proxies to bypass access blocks, or backend keys.
- Checks a visibly linked same-site terms page where detected. Clear
  anti-automation restrictions stop further discovery. A failed terms check is
  held rather than assumed permitted. This is a conservative technical check,
  **not comprehensive legal clearance**.
- Visits at most two explicit career links per employer and extracts literal ATS
  links/iframe URLs. Honors nofollow. Does not execute JavaScript, crawl arbitrary
  links or discover ATS URLs hidden only in runtime API calls/scripts.
- Reuses the real Greenhouse, Lever and Ashby importers for complete public API
  verification and the existing student-opportunity classifier. The reporting
  layer can record a valid nonempty board with zero matches; this does not relax
  production guards. An empty board remains unconfirmed, and failed counts are
  unknown (`null`), not fabricated zeros.

## Coverage assessment and a better next source

This survey's yield was **1 verified supported board from 100 company records**.
There were 40 official sites that could not be read under the checker rules, and
7 more cases stopped at a detected terms restriction or unavailable terms page.
Among the readable pages, many did not expose a supported board within the
bounded HTML check. This does not mean those employers have no internships.

Wikidata is useful for low-cost company facts, but this broad cohort is a weak
primary ATS-discovery feed. Better targeting could improve coverage, but that is
not demonstrated by this run. Do not extrapolate a guaranteed 1% rate to all of
Wikidata, or silently replace this cohort with hand-picked successful companies.

The strongest next source is an **authorized employer/ATS partner feed containing
explicit career-board URLs or identifiers**. It avoids guessing/crawling and can
carry the publication permission Applyra needs. Greenhouse documents a
[partner program](https://www.greenhouse.com/integration-partner); access and
coverage would require an actual agreement, not just using the public endpoint.

One concrete commercial option to evaluate is
[TheirStack's company-search API](https://theirstack.com/en/docs/api-reference/companies/search_companies_v1),
which supports technology-stack and hiring filters. This is an evaluation
recommendation, not an installed integration or a claim that it returns every ATS
board ID. Check the required fields, sample coverage, price, attribution, retention
and your account's license first. Its
[current terms](https://theirstack.com/en/docs/legal/terms-and-conditions) address
public job-post display separately from restrictions on public technographic
directories. No account, purchase, API key, dataset download or vendor integration
was created during this task.

## Tests versus real evidence

```sh
npm run internships:test
npm run lint
npx tsc --noEmit --incremental false
```

Unit tests use names such as `SYNTHETIC COMPANY FIXTURE` and never contact real
websites. They check API backoff/maxlag, statement selection, robots matching,
redirects, nofollow, explicit-link extraction, unknown/zero counts, pipeline feed
validation and credential-free execution. The `reports/wikidata-discovery.*`
artifacts come from the separate real HTTP run described above, not those tests.
