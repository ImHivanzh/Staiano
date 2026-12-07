import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

/**
 * Prepara il profilo Edge della demo: avvia l'EXE demo, importa il progetto e
 * chiude, così sul PC della presentazione l'app lo ritrova già aperto.
 *   node scripts/demo-profile.mjs create
 * Riapre la stessa carta per verificare che l'auto-apertura funzioni:
 *   node scripts/demo-profile.mjs check
 * Solo per lo sviluppo: l'EXE demo deve esistere (build-executable.mjs --demo).
 */

const root = process.cwd();
const mode = process.argv[2] || "create";
const args = process.argv.slice(3);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const port = Number(value("--port", "3017"));
const exe = path.resolve(value("--exe", "dist-demo/StaianoHVAC-demo.exe"));
const project = path.resolve(value("--project", "tmp/celentano-live.hvacproj"));
const profile = path.resolve(value("--profile", "tmp/edge-demo-profile"));
const auth = path.resolve(value("--auth", "dist-demo/app-auth.json"));
const data = path.resolve(value("--data", "tmp/demo-preload/data"));
const shots = path.resolve("tmp/preview");
if (!existsSync(exe)) throw new Error(`EXE demo assente: ${exe}`);
if (!existsSync(auth)) throw new Error(`Auth demo assente: ${auth}`);

const stop = () => {
  try {
    execFileSync("taskkill.exe", ["/IM", path.basename(exe), "/F"], {
      stdio: "ignore",
    });
  } catch {
    // Nessun processo attivo.
  }
};

const waitReady = async (timeout = 180000) => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        redirect: "manual",
      });
      if (response.status === 200) return;
    } catch {
      // Ancora in avvio.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`La demo non risponde su ${port}.`);
};

async function startDemo() {
  mkdirSync(path.join(data, ".cache"), { recursive: true });
  cpSync(auth, path.join(data, ".cache", "app-auth.json"));
  const envFile = path.join(data, ".env.local");
  if (!existsSync(envFile)) writeFileSync(envFile, "");
  stop();
  await new Promise((resolve) => setTimeout(resolve, 500));
  const child = spawn(exe, ["--serve", "--data-dir", data], {
    cwd: path.dirname(exe),
    detached: false,
    stdio: "ignore",
    env: { ...process.env, STAIANO_EXE_TEST_PORT: String(port) },
  });
  await waitReady();
  return child;
}

async function shot(page, name) {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, name), fullPage: false });
  console.log(`Screenshot: ${path.join(shots, name)}`);
}

const child = await startDemo();
try {
  if (mode === "create") {
    rmSync(profile, { recursive: true, force: true });
    const context = await chromium.launchPersistentContext(profile, {
      channel: "msedge",
      viewport: { width: 1600, height: 900 },
      locale: "it-IT",
    });
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load" });
    await page.waitForTimeout(4000);
    await page.getByTestId("project-file").setInputFiles(project);
    await page
      .locator('[data-testid="terminal-supply"]')
      .first()
      .waitFor({ state: "attached", timeout: 120000 });
    await page.waitForTimeout(2500);
    await shot(page, "demo-import.png");
    // Il salvataggio nell'archivio locale parte 300 ms dopo la modifica.
    await page.waitForTimeout(6000);
    await context.close();
  } else {
    // Profilo copiato come fa il launcher, poi Edge con debug remoto.
    const copy = path.resolve("tmp/profile-check");
    rmSync(copy, { recursive: true, force: true });
    cpSync(profile, copy, { recursive: true });
    for (const lock of [
      "SingletonLock",
      "SingletonSocket",
      "SingletonCookie",
      "lockfile",
      "DevToolsActivePort",
    ])
      rmSync(path.join(copy, lock), { force: true });
    const edgeCandidates = [
      `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`,
      `C:/Program Files/Microsoft/Edge/Application/msedge.exe`,
    ];
    const browser = edgeCandidates.find((candidate) => existsSync(candidate));
    if (!browser) throw new Error("Microsoft Edge non trovato.");
    const edge = spawn(
      browser,
      [
        `--app=http://127.0.0.1:${port}/`,
        `--user-data-dir=${copy}`,
        "--remote-debugging-port=9333",
        "--no-first-run",
        "--no-default-browser-check",
      ],
      { stdio: "ignore" },
    );
    try {
      let connected;
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          connected = await chromium.connectOverCDP("http://127.0.0.1:9333");
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      if (!connected) throw new Error("Edge non espone la porta di debug.");
      const page = connected
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => candidate.url().startsWith("http://127.0.0.1"));
      if (!page) throw new Error("Finestra Edge non trovata.");
      await page
        .locator('[data-testid="terminal-supply"]')
        .first()
        .waitFor({ state: "attached", timeout: 60000 })
        .catch(() => {});
      await page.waitForTimeout(2000);
      await shot(page, "demo-check.png");
      const terminal = await page
        .locator('[data-testid="terminal-supply"]')
        .count()
        .catch(() => 0);
      console.log(
        `Verifica: ${terminal > 0 ? "progetto aperto" : "progetto NON aperto"} (${terminal} bocchetta/e).`,
      );
      await connected.close();
    } finally {
      edge.kill();
    }
  }
} finally {
  child.kill();
  stop();
}
