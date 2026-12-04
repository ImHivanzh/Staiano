import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // scrypt e le configurazioni via CLI costano secondi reali: sotto carico parallelo
  // il limite predefinito di 5 s faceva fallire a intermittenza src/server/auth.test.ts.
  // I test di routing su progetti reali costano 15-90 s anche da soli: 30 s saltavano
  // sotto il parallelismo della suite completa.
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
  },
});
