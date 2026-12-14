import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";
// Stesso identificativo per il server (BUILD_ID) e per il bundle del browser: il client
// confronta il proprio con quello del server per sapere se gira l'ultima versione.
// Assegnato a process.env perché i processi figli di `next build` lo ereditano.
const buildId =
  process.env.NODE_ENV === "production"
    ? (process.env.STAIANO_BUILD_ID ??= randomBytes(12).toString("hex"))
    : "development";
// Numero di versione leggibile in testata: è il campo `version` di package.json
// (nessun contatore viene incrementato dal packaging, che numera l'EXE col commit).
// La data è quella del commit HEAD: stabile per build da albero pulito come l'EXE.
const appVersion =
  (
    JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { version?: string }
  ).version ?? "0.1.0";
let buildDate = "";
try {
  const iso = execFileSync("git", ["show", "-s", "--format=%cs", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const [year, month, day] = iso.split("-");
  if (year && month && day) buildDate = `${day}/${month}/${year}`;
} catch {
  buildDate = "";
}
// CSP restrittiva per l'app locale: tutto same-origin, tranne
// licenses.ivanbuonocore.dev in connect-src e i data:/blob: di canvas e download.
// blob: anche in connect-src: GLTFLoader carica le texture incorporate nei GLB via fetch su blob URL.
// 'unsafe-eval' solo in dev (HMR); 'wasm-unsafe-eval' sempre, per onnxruntime-web
// nel worker del piano (plan.worker.ts), senza aprire l'eval di JS in produzione.
const isDev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  `connect-src 'self' blob: http://127.0.0.1:28484 https://licenses.ivanbuonocore.dev${isDev ? " ws: wss:" : ""}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");
const config: NextConfig = {
  generateBuildId: () => buildId,
  env: {
    NEXT_PUBLIC_STAIANO_BUILD: buildId,
    NEXT_PUBLIC_STAIANO_VERSION: appVersion,
    NEXT_PUBLIC_STAIANO_BUILD_DATE: buildDate,
  },
  distDir: process.env.STAIANO_BUILD_DIR ?? ".next",
  output: process.env.STAIANO_PACKAGE === "1" ? "standalone" : undefined,
  allowedDevOrigins: ["hvac.internal.staianopoint.com"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  // Il Proxy bufferizza il body e lo tronca a 10 MB: i limiti reali sono in MAX_PROJECT_BYTES e MAX_SKETCHUP_BYTES.
  experimental: {
    proxyClientMaxBodySize: "128mb",
    optimizePackageImports: ["@phosphor-icons/react", "@react-three/drei"],
  },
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
