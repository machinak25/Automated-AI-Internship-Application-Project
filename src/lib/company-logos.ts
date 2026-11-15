import employerLogos from "./company-logos.generated.json";

/** Locally hosted employer branding: no third-party image requests from the browser. */
type CompanyLogo = { file: string; accent: string; wash: string; surface?: string; symbolOnly?: boolean };

const LOGOS: Record<string, CompanyLogo> = {
  stripe: { file: "stripe-wordmark.svg", accent: "#635bff", wash: "#f1efff" },
  nvidia: { file: "nvidia-official.png", accent: "#76b900", wash: "#f4f8e9" },
  airbnb: { file: "airbnb-full.svg", accent: "#ff385c", wash: "#fff0ef" },
  microsoft: { file: "microsoft.svg", accent: "#0078d4", wash: "#edf5ff" },
  coinbase: { file: "coinbase-site.png", accent: "#0052ff", wash: "#edf3ff" },
  figma: { file: "figma-full.svg", accent: "#a259ff", wash: "#f6efff" },
  notion: { file: "notion-site.png", accent: "#171717", wash: "#f2f2f0" },
  cloudflare: { file: "cloudflare-site.png", accent: "#f48120", wash: "#fff4e8" },
  shopify: { file: "shopify-full.svg", accent: "#008060", wash: "#eaf8ef" },
  databricks: { file: "databricks-site.png", accent: "#ff3621", wash: "#fff1ec" },
  doordash: { file: "doordash-site.png", accent: "#eb1700", wash: "#fff1ee" },
  uber: { file: "uber-site.png", accent: "#000000", wash: "#f2f2f0" },
  "affirm": {"file":"affirm-employer.webp","accent":"#6552d8","wash":"#f2efff"},
  "alan": {"file":"alan-employer.webp","accent":"#6358e9","wash":"#f2f0ff"},
  "andurilindustries": {"file":"andurilindustries-employer.svg","accent":"#262d28","wash":"#f0f3ef"},
  "applied": {"file":"applied-employer.webp","accent":"#252c29","wash":"#f0f3ef"},
  "astranis": {"file":"astranis-employer.webp","accent":"#1726a8","wash":"#eef0ff"},
  "buckmason": {"file":"buckmason-employer.webp","accent":"#514b40","wash":"#f6f2eb"},
  "certik": {"file":"certik-employer.webp","accent":"#3a424e","wash":"#f0f3f7"},
  "cohere": {"file":"cohere-employer.webp","accent":"#39594b","wash":"#eef4ed"},
  "cfsenergy": {"file":"cfsenergy-employer.webp","accent":"#d9653f","wash":"#fff1e9","symbolOnly":true},
  "cura": {"file":"cura-employer.webp","accent":"#bd6948","wash":"#fff2e9"},
  "datadog": {"file":"datadog-employer.webp","accent":"#7240b6","wash":"#f3edfd"},
  "dnb": {"file":"dnb-employer.webp","accent":"#006483","wash":"#ecf5f8"},
  "duolingo": {"file":"duolingo-employer.png","accent":"#55a700","wash":"#f0f8e5"},
  "extremenetworks": {"file":"extremenetworks-employer.webp","accent":"#5a3498","wash":"#f4effb"},
  "kairospower": {"file":"kairospower-employer.webp","accent":"#127ba1","wash":"#edf6fa"},
  "landor": {"file":"landor-employer.svg","accent":"#151261","wash":"#efeff9"},
  "metalenz": {"file":"metalenz-employer.webp","accent":"#b44d92","wash":"#faf0f7"},
  "mongodb": {"file":"mongodb-employer.svg","accent":"#086849","wash":"#eaf7ed"},
  "novafounders": {"file":"novafounders-employer.webp","accent":"#23465e","wash":"#edf4f8"},
  "palantir": {"file":"palantir-employer.webp","accent":"#25292c","wash":"#f0f2f3"},
  "perplexity": {"file":"perplexity-employer.svg","accent":"#237b86","wash":"#eaf6f5"},
  "pinterest": {"file":"pinterest-employer.png","accent":"#d90829","wash":"#fff0f1"},
  "profoundresearch": {"file":"profoundresearch-employer.webp","accent":"#306073","wash":"#edf5f6"},
  "ramp": {"file":"ramp-employer.webp","accent":"#667e34","wash":"#f3f6e7"},
  "robinhood": {"file":"robinhood-employer.svg","accent":"#08774f","wash":"#eaf6ec","surface":"#073c2c"},
  "roblox": {"file":"roblox-employer.svg","accent":"#33373b","wash":"#f0f2f3","surface":"#202328"},
  "samsara": {"file":"samsara-employer.png","accent":"#254f44","wash":"#eef5ef"},
  "samsungresearchamericainternship": {"file":"samsungresearchamericainternship-employer.webp","accent":"#17202b","wash":"#eff2f6"},
  "sentry": {"file":"sentry-employer.svg","accent":"#6d4d87","wash":"#f5eff9"},
  "shieldai": {"file":"shieldai-employer.webp","accent":"#323536","wash":"#f0f3f0"},
  "snowflake": {"file":"snowflake-employer.svg","accent":"#238eae","wash":"#eaf7fc"},
  "goventi": {"file":"goventi-employer.webp","accent":"#b82835","wash":"#fff0f0"},
  "vercel": {"file":"vercel-employer.png","accent":"#242424","wash":"#f1f2f1"},
  "zoox": {"file":"zoox-employer.png","accent":"#4d796c","wash":"#edf5f1"},
};

export function companyLogo(company: string, boardId?: string) {
  const companyKey = company.trim().toLowerCase();
  const name = companyKey.replace(/[,®™]/g, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/(?:\s+(?:inc\.?|corporation|corp\.?|ltd\.?|llc))+$/, "").trim();
  const expanded = employerLogos as {
    boards: Record<string, CompanyLogo>;
    names: Record<string, string>;
  };
  const board = boardId?.toLowerCase();
  const lookup = (registry: Record<string, CompanyLogo>, key?: string) =>
    key && Object.hasOwn(registry, key) ? registry[key] : undefined;
  const alias = Object.hasOwn(COMPANY_ALIASES, name) ? COMPANY_ALIASES[name] : undefined;
  const namedBoard = Object.hasOwn(expanded.names, companyKey)
    ? expanded.names[companyKey]
    : Object.hasOwn(expanded.names, name) ? expanded.names[name] : undefined;
  return lookup(LOGOS, name) ?? lookup(LOGOS, alias)
    ?? lookup(LOGOS, board) ?? lookup(expanded.boards, board)
    ?? lookup(expanded.boards, namedBoard) ?? null;
}

// Names also resolve without a board ID (for example, in the saved-role rail).
const COMPANY_ALIASES: Record<string, string> = {
  "affirm": "affirm",
  "airbnb": "airbnb",
  "alan": "alan",
  "anduril industries": "andurilindustries",
  "applied intuition": "applied",
  "astranis": "astranis",
  "buck mason": "buckmason",
  "certik": "certik",
  "cloudflare": "cloudflare",
  "cohere": "cohere",
  "commonwealth fusion systems": "cfsenergy",
  "cura": "cura",
  "databricks": "databricks",
  "datadog": "datadog",
  "dun & bradstreet": "dnb",
  "duolingo": "duolingo",
  "extreme networks": "extremenetworks",
  "figma": "figma",
  "kairos power": "kairospower",
  "landor": "landor",
  "metalenz": "metalenz",
  "mongodb": "mongodb",
  "notion": "notion",
  "nova founders capital": "novafounders",
  "palantir technologies": "palantir",
  "perplexity": "perplexity",
  "pinterest": "pinterest",
  "profound research": "profoundresearch",
  "ramp": "ramp",
  "robinhood": "robinhood",
  "roblox": "roblox",
  "samsara": "samsara",
  "samsung research america internship": "samsungresearchamericainternship",
  "sentry": "sentry",
  "shield ai": "shieldai",
  "snowflake": "snowflake",
  "stripe": "stripe",
  "venti technologies": "goventi",
  "vercel": "vercel",
  "zoox": "zoox"
};
