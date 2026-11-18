import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    // Verification builds (APLYVIO_BUILD_DIR=out-…) are generated output too.
    "out-*/**",
    ".aplyvio-build-stage-*/**",
    "build/**",
    "reports/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
