// Muri contro le annotazioni di CubiCasa5K (tmp/cubi-test), pixel per pixel:
// npx tsx scripts/verification/cubicasa-eval.ts
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { detectWallRegions } from "../../src/domain/geometry/wall-regions";

const folder = process.env.CUBI_DIR ?? "tmp/cubi-test";
const [part, parts] = (process.env.EVAL_SHARD ?? "0/0").split("/").map(Number);

if (!parts) {
  const count = Math.max(1, availableParallelism() - 4);
  const results = await Promise.all(
    Array.from({ length: count }, (_, k) => {
      const child = spawn(
        process.execPath,
        [...process.execArgv, process.argv[1]],
        { env: { ...process.env, EVAL_SHARD: `${k}/${count}` } },
      );
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      return new Promise<number[][]>((resolve) =>
        child.on("close", () => resolve(JSON.parse(out || "[]"))),
      );
    }),
  );
  const rows = results.flat();
  const mean = (i: number) =>
    (rows.reduce((s, r) => s + r[i], 0) / rows.length).toFixed(3);
  console.log(
    `${rows.length} piante  trovati ${mean(0)}  corretti ${mean(1)}  IoU ${mean(2)}`,
  );
} else {
  const rows: number[][] = [];
  for (const [n, file] of readdirSync(folder)
    .filter((f) => f.endsWith(".rgba"))
    .filter((_, i) => i % Number(process.env.EVAL_EVERY ?? 1) === 0)
    .entries()) {
    if (n % parts !== part) continue;
    const base = `${folder}/${file.slice(0, -5)}`;
    const { width, height } = JSON.parse(readFileSync(`${base}.json`, "utf8"));
    const found = detectWallRegions(
      new Uint8ClampedArray(readFileSync(`${base}.rgba`)),
      width,
      height,
      existsSync(`${base}.mask`)
        ? { wallMask: new Uint8Array(readFileSync(`${base}.mask`)) }
        : {},
    );
    const seen = new Uint8Array(width * height);
    const paint = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      half: number,
      value: number,
    ) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / length,
        uy = (b.y - a.y) / length;
      for (
        let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - half));
        y <= Math.min(height - 1, Math.max(a.y, b.y) + half);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - half));
          x <= Math.min(width - 1, Math.max(a.x, b.x) + half);
          x++
        ) {
          const t = (x - a.x) * ux + (y - a.y) * uy;
          const s = (x - a.x) * -uy + (y - a.y) * ux;
          if (t >= 0 && t <= length && Math.abs(s) <= half)
            seen[y * width + x] = value;
        }
    };
    for (const w of found.walls)
      paint(w.start, w.end, (w.thicknessUnits ?? 4) / 2, 1);
    for (const o of found.openings)
      paint(
        o.start,
        o.end,
        (found.walls.find((w) => w.id === o.wallCandidateId)?.thicknessUnits ??
          4) /
          2 +
          2,
        0,
      );
    const truth = readFileSync(`${base}.truth`);
    let hit = 0,
      real = 0,
      mine = 0;
    for (let i = 0; i < seen.length; i++) {
      hit += seen[i] & truth[i];
      real += truth[i];
      mine += seen[i];
    }
    if (real)
      rows.push([
        hit / real,
        mine ? hit / mine : 0,
        hit / (real + mine - hit),
      ]);
    writeFileSync(`${base}.found.json`, JSON.stringify(found));
  }
  process.stdout.write(JSON.stringify(rows));
}
