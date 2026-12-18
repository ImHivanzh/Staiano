// Misura il riconoscimento sul banco sintetico: npx tsx scripts/verification/plan-bench.ts
// Un processo per core; `BENCH_SHARD=k/n` è il lavoro di uno di essi.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { detectWallRegions } from "../../src/domain/geometry/wall-regions";
import { distance, projection } from "../../src/domain/geometry/primitives";
import { detectRoomFaces } from "../../src/domain/geometry/rooms";

type P = { x: number; y: number };
const folder = process.env.BENCH_DIR ?? "tmp/bench";
const point = ([x, y]: number[]): P => ({ x, y });
const lerp = (a: P, b: P, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Quota di `lines` (per lunghezza) che cade su uno dei `targets`. */
function covered(
  lines: { a: P; b: P }[],
  targets: { a: P; b: P; tolerance: number }[],
) {
  let hit = 0,
    total = 0;
  for (const line of lines) {
    const steps = Math.max(2, Math.round(distance(line.a, line.b) / 4));
    for (let i = 0; i <= steps; i++) {
      const p = lerp(line.a, line.b, i / steps);
      total++;
      if (
        targets.some(
          (t) => distance(p, projection(p, t.a, t.b)) <= t.tolerance,
        )
      )
        hit++;
    }
  }
  return total ? hit / total : 0;
}

const [shard, shards] = (process.env.BENCH_SHARD ?? "0/0")
  .split("/")
  .map(Number);
const measure = (part: number, parts: number) =>
  readdirSync(folder)
    .filter((f) => f.endsWith(".rgba"))
    .filter((_, i) => i % parts === part)
    .map((file) => {
    const id = file.slice(0, -5);
    const truth = JSON.parse(readFileSync(`${folder}/${id}.json`, "utf8"));
    const started = Date.now();
    const found = detectWallRegions(
      new Uint8ClampedArray(readFileSync(`${folder}/${file}`)),
      truth.width,
      truth.height,
      existsSync(`${folder}/${id}.mask`)
        ? { wallMask: new Uint8Array(readFileSync(`${folder}/${id}.mask`)) }
        : {},
    );
    const ms = Date.now() - started;
    writeFileSync(`${folder}/${id}.found.json`, JSON.stringify(found));
    const real = truth.walls.map((w: { a: number[]; b: number[]; t: number }) => ({
      a: point(w.a),
      b: point(w.b),
      t: w.t,
      tolerance: Math.max(6, w.t * 0.6),
    }));
    const seen = found.walls.map((w) => ({
      a: w.start,
      b: w.end,
      t: w.thicknessUnits ?? 0,
      tolerance: Math.max(6, (w.thicknessUnits ?? 0) * 0.6),
    }));
    const errors: number[] = [];
    for (const w of seen) {
      const middle = lerp(w.a, w.b, 0.5);
      const match = real.find(
        (r: { a: P; b: P; tolerance: number }) =>
          distance(middle, projection(middle, r.a, r.b)) <= r.tolerance,
      );
      if (match) errors.push(Math.abs(w.t - match.t) / match.t);
    }
    errors.sort((a, b) => a - b);
    const used = new Set<number>();
    let good = 0;
    for (const o of truth.openings) {
      const a = point(o.a),
        b = point(o.b),
        middle = lerp(a, b, 0.5),
        span = distance(a, b);
      const index = found.openings.findIndex(
        (f, i) =>
          !used.has(i) &&
          f.type === o.type &&
          distance(lerp(f.start, f.end, 0.5), middle) < span * 0.35 &&
          Math.abs(distance(f.start, f.end) - span) < span * 0.3,
      );
      if (index >= 0) {
        used.add(index);
        good++;
      }
    }
    // Le stanze si calcolano in metri, come dopo la calibrazione.
    const meter = truth.walls[0].t / 0.33;
    const metric = (p: P) => ({ x: p.x / meter, y: p.y / meter });
    const rooms = detectRoomFaces(
      found.walls.map((w) => ({
        id: w.id,
        floorId: "f",
        start: metric(w.start),
        end: metric(w.end),
        thickness: (w.thicknessUnits ?? 4) / meter,
        type: "INTERNO" as const,
        height: null,
        locked: false,
      })),
    ).length;
    return {
      id,
      style: truth.style as string,
      recall: covered(real, seen),
      precision: covered(seen, real),
      thickness: errors[errors.length >> 1] ?? 1,
      openRecall: truth.openings.length ? good / truth.openings.length : 1,
      openPrecision: found.openings.length ? good / found.openings.length : 1,
      rooms: Math.min(rooms, truth.rooms) / truth.rooms,
      ms,
    };
  });

type Rows = ReturnType<typeof measure>;

function report(rows: Rows) {
  const mean = (list: Rows, key: keyof (Rows)[number]) =>
    list.reduce((s, r) => s + (r[key] as number), 0) / list.length;
  const keys = [
    "recall",
    "precision",
    "thickness",
    "openRecall",
    "openPrecision",
    "rooms",
    "ms",
  ] as const;
  const line = (name: string, list: Rows) =>
    [name.padEnd(16), ...keys.map((k) => mean(list, k).toFixed(k === "ms" ? 0 : 2).padStart(13))].join("");
  console.log("stile".padEnd(16) + keys.map((k) => k.padStart(13)).join(""));
  for (const style of [...new Set(rows.map((r) => r.style))])
    console.log(line(style, rows.filter((r) => r.style === style)));
  console.log(line("BASE", rows.filter((r) => Number(r.id) < 120)));
  console.log(line("COMPLESSE", rows.filter((r) => Number(r.id) >= 120)));
  console.log(line(`TOTALE (${rows.length})`, rows));
  const worst = [...rows]
    .sort((a, b) => a.recall + a.precision - b.recall - b.precision)
    .slice(0, 8);
  console.log("peggiori:", worst.map((r) => `${r.id} ${r.style} ${r.recall.toFixed(2)}/${r.precision.toFixed(2)}`).join(", "));
  writeFileSync(`${folder}/report.json`, JSON.stringify(rows));
}

if (shards) process.stdout.write(JSON.stringify(measure(shard, shards)));
else {
  const parts = Math.max(1, availableParallelism() - 2);
  Promise.all(
    Array.from(
      { length: parts },
      (_, k) =>
        new Promise<Rows>((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [...process.execArgv, process.argv[1]],
            { env: { ...process.env, BENCH_SHARD: `${k}/${parts}` } },
          );
          let out = "";
          child.stdout.on("data", (chunk) => (out += chunk));
          child.stderr.pipe(process.stderr);
          child.on("close", (code) =>
            code ? reject(new Error(`shard ${k}`)) : resolve(JSON.parse(out)),
          );
        }),
    ),
  ).then((all) =>
    report(all.flat().sort((a, b) => Number(a.id) - Number(b.id))),
  );
}
