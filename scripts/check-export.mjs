// Refuses to deploy a static export whose CSS was not processed by Tailwind.
//
// Tailwind is wired in through Turbopack only (next.config.ts). A webpack build
// (`next build --webpack`) still "succeeds" but ships raw Tailwind source with no
// utility classes, which renders as a blank white page. Firebase runs this before
// every `firebase deploy` (see firebase.json), and it can also be run by hand:
//   node scripts/check-export.mjs
import { existsSync, readFileSync } from "node:fs";

// Optional folder argument (e.g. out-production) for verification builds; Firebase's predeploy uses out/.
const dir = /^out(-[a-z0-9-]+)?$/.test(process.argv[2] ?? "") ? process.argv[2] : "out";
const out = new URL(`../${dir}/`, import.meta.url);
const pages = ["index.html", "internships.html", "dashboard.html", "login.html"];
const problems = [];
const stylesheets = new Set();

for (const page of pages) {
  const file = new URL(page, out);
  if (!existsSync(file)) {
    problems.push(`${dir}/${page} is missing`);
    continue;
  }
  const html = readFileSync(file, "utf8");
  const links = [...html.matchAll(/href="\/(_next\/static\/[^"]+\.css)"/g)].map((match) => match[1]);
  if (links.length === 0) problems.push(`out/${page} links no stylesheet`);
  for (const link of links) stylesheets.add(link);
}

let css = "";
for (const link of stylesheets) {
  const file = new URL(link, out);
  if (existsSync(file)) css += readFileSync(file, "utf8");
  else problems.push(`stylesheet out/${link} is missing`);
}

if (stylesheets.size > 0) {
  if (/@import\s+["']tailwindcss["']|@theme\b|@tailwind\b/.test(css)) {
    problems.push("the CSS contains unprocessed Tailwind source (@theme / @import \"tailwindcss\")");
  }
  for (const utility of [".flex{", ".min-h-screen{", ".bg-canvas{"]) {
    if (!css.includes(utility)) problems.push(`the CSS is missing the generated utility ${utility.slice(0, -1)}`);
  }
}

if (problems.length > 0) {
  console.error("Static export check FAILED. Do not deploy this build:");
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error("Rebuild with `npm run build` (Turbopack). `next build --webpack` skips Tailwind.");
  process.exit(1);
}
console.log(`Static export check passed: ${pages.length} pages, ${stylesheets.size} stylesheets, Tailwind utilities present.`);
