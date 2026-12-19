// Lancia deploy/<nome>.ps1 su Windows o deploy/<nome>.sh altrove. Uso: node scripts/run-deploy.mjs <nome> [argomenti]
import { spawnSync } from "node:child_process";
import path from "node:path";

const [name, ...args] = process.argv.slice(2);
const dir = path.join(import.meta.dirname, "..", "deploy");
const [cmd, argv] =
  process.platform === "win32"
    ? ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, `${name}.ps1`), ...args]]
    : ["bash", [path.join(dir, `${name}.sh`), ...args]];
const r = spawnSync(cmd, argv, { stdio: "inherit" });
process.exit(r.status ?? 1);
