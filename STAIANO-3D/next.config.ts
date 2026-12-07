import { randomBytes } from "node:crypto";
import type { NextConfig } from "next";
// Stesso identificativo per il server (BUILD_ID) e per il bundle del browser: il client
// confronta il proprio con quello del server per sapere se gira l'ultima versione.
// Assegnato a process.env perché i processi figli di `next build` lo ereditano.
const buildId =
  process.env.NODE_ENV === "production"
    ? (process.env.STAIANO_BUILD_ID ??= randomBytes(12).toString("hex"))
    : "development";
const config: NextConfig = {
  generateBuildId: () => buildId,
  env: { NEXT_PUBLIC_STAIANO_BUILD: buildId },
  distDir: process.env.STAIANO_BUILD_DIR ?? ".next",
  output: process.env.STAIANO_PACKAGE === "1" ? "standalone" : undefined,
  allowedDevOrigins: ["hvac.internal.staianopoint.com"],
  poweredByHeader: false,
  // Il Proxy bufferizza il body e lo tronca a 10 MB: i limiti reali sono in MAX_PROJECT_BYTES e MAX_SKETCHUP_BYTES.
  experimental: { proxyClientMaxBodySize: "128mb" },
  outputFileTracingExcludes: {
    "/*": [
      ".cache/**/*",
      ".env*",
      "catalog-data/sources/**/*",
      "native/**/*",
      "dist-exe/**/*",
      "dist-demo/**/*",
      "output/**/*",
      "test-results*/**/*",
      "tests/**/*",
      "src/**/*.test.*",
      ".impeccable/**/*",
    ],
  },
};
export default config;
