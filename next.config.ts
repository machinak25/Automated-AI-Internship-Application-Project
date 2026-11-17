import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // Opt-in only: APLYVIO_BUILD_DIR=out-verify writes a verification build elsewhere, so it can never overwrite
  // out/ (which `firebase deploy` uploads as-is) or the dev server's .next. Unset = the normal out/ export.
  ...(process.env.APLYVIO_BUILD_DIR && /^out-[a-z0-9-]+$/.test(process.env.APLYVIO_BUILD_DIR)
    ? { distDir: process.env.APLYVIO_BUILD_DIR } : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
