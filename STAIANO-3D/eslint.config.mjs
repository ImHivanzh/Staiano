import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([
    ".next*/**",
    ".cache/**",
    // Dati e artefatti, non sorgenti: 2,3 GB di cataloghi e 670 MB di export
    // non vanno attraversati a ogni lint.
    "catalog-data/**",
    "output/**",
    "dist-exe/**",
    "license-server/public/webauthn.js",
    "node_modules/**",
    "public/**",
    "playwright-report/**",
    "test-results/**",
    "tmp/**",
    "next-env.d.ts",
  ]),
]);
