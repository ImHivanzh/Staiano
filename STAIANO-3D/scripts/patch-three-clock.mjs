import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * three r183 deprecates THREE.Clock in favour of THREE.Timer, but
 * @react-three/fiber (pinned by drei's peer range) still builds its internal
 * state.clock with `new THREE.Clock()` and drives it through the Clock-only
 * API (start/stop/getDelta + elapsedTime/oldTime fields), which Timer does
 * not offer. Until fiber migrates upstream, drop the deprecation notice from
 * the installed three builds so every Canvas creation does not warn.
 * Tolerant by design: a missing file or a changed upstream string is a no-op.
 */
const buildDir = fileURLToPath(new URL("../node_modules/three/build/", import.meta.url));
const pattern =
  /[A-Za-z_$][\w$]*\(\s*(['"])THREE\.Clock: This module has been deprecated\. Please use THREE\.Timer instead\.\1\s*\)/g;

let files;
try {
  files = await readdir(buildDir);
} catch {
  process.exit(0);
}
for (const name of files) {
  if (!name.endsWith(".js")) continue;
  const file = path.join(buildDir, name);
  const text = await readFile(file, "utf8").catch(() => null);
  if (text === null || !pattern.test(text)) continue;
  pattern.lastIndex = 0;
  await writeFile(file, text.replace(pattern, "void 0"));
}
