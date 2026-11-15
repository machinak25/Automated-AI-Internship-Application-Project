# Company logo assets

These assets are stored locally so listing cards do not contact an external
logo service. The curated registry is in `src/lib/company-logos.ts`; the expanded board and
company-name mappings are in `src/lib/company-logos.generated.json`. Both use
local files. Unknown future employers retain an initial-letter fallback.

The current cards use original-color artwork, without CSS color inversion:

- `stripe-wordmark.svg`: blurple wordmark extracted from the [official Stripe logo kit](https://stripe.com/newsroom/information).
- `nvidia-official.png`: [NVIDIA Newsroom square logo](https://nvidianews.nvidia.com/multimedia/corporate/nvidia-logos).
- `airbnb-full.svg`, `figma-full.svg`, `shopify-full.svg`, `microsoft.svg`: original logo files from Wikimedia Commons.
- `*-site.png`: downloaded website favicon images for the corresponding company
  domains (Coinbase, Notion, Cloudflare, Databricks, DoorDash, Uber), retrieved
  through Google's favicon cache. They are served locally, never looked up from
  a student's browser.

Older Simple Icons files are retained as existing assets but are not the image
sources used by the current company registry.

## Current internship employers

The registry covers all **392 employers** represented in the verified live feed
(**1,842 listings**, checked November 14, 2026 UTC): 40 existing curated marks
and 352 additional real assets. Cards, job details and the saved-role sidebar
share the same registry. Full company names are retained for matching, including
qualifiers such as “Divergent (Confidential)”.

New marks come from explicit employer branding on Greenhouse, Lever and Ashby,
official employer headers (including their original inline SVG artwork), and
official website icons. Where necessary, verified-domain website icons were
retrieved through DuckDuckGo's public icon cache. Cached icons are identified
explicitly in the source manifest. All files are served locally; students'
browsers make no requests to an external logo service. No logos were generated.

See [sources.json](sources.json) for source pages, image URLs, image dimensions
and SHA-256 checksums. Original-color raster artwork is sized to at most 256 px
for the interface. White wordmarks use dark tiles; the original brand colors
remain intact. Customer/partner logos found on employer sites were excluded
during visual review.

The logo coverage check decoded every live employer's image and checked all
392 card/details lookups, all 392 saved-role lookups, and all 352 new asset
checksums. Local audit evidence is in the Git-ignored
`reports/company-logos-expanded/` directory. Adding a future employer's logo
requires its real local asset, provenance and registry entry; the internship
importers do not fetch arbitrary images into the browser.

- Stripe, NVIDIA, Airbnb, Coinbase, Figma, Notion, Cloudflare, Shopify,
  Databricks, DoorDash, Uber: [Simple Icons](https://github.com/simple-icons/simple-icons/tree/develop/icons).
- Microsoft: [Microsoft logo (2012), Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Microsoft_logo_(2012).svg).

Company marks identify the employer named on a listing. They do not imply a
partnership or endorsement. Trademarks belong to their respective owners. See
the upstream asset pages for their license and brand usage information.
