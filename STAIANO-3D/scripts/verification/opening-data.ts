// Varchi candidati con la risposta giusta, dalle piante sintetiche di tmp/train:
// npx tsx scripts/verification/opening-data.ts  → tmp/train/data-K.bin
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { detectWallRegions } from "../../src/domain/geometry/wall-regions";

const folder = process.env.DATA_DIR ?? "tmp/train";
const [shard, shards] = (process.env.DATA_SHARD ?? "0/0").split("/").map(Number);

if (!shards) {
  const parts = Math.max(1, availableParallelism() - 2);
  for (let k = 0; k < parts; k++)
    spawn(process.execPath, [...process.execArgv, process.argv[1]], {
      env: { ...process.env, DATA_SHARD: `${k}/${parts}` },
      stdio: "inherit",
    });
} else {
  const records: Uint8Array[] = [];
  for (const [n, file] of readdirSync(folder)
    .filter((f) => f.endsWith(".rgba"))
    .entries()) {
    if (n % shards !== shard) continue;
    const truth = JSON.parse(
      readFileSync(`${folder}/${file.slice(0, -5)}.json`, "utf8"),
    );
    detectWallRegions(
      new Uint8ClampedArray(readFileSync(`${folder}/${file}`)),
      truth.width,
      truth.height,
      {
        // Come nell'app: con la maschera della rete dei muri, se c'è.
        ...(existsSync(`${folder}/${file.slice(0, -5)}.mask`)
          ? { wallMask: new Uint8Array(readFileSync(`${folder}/${file.slice(0, -5)}.mask`)) }
          : {}),
        onCandidate: (start, end, features, scan) => {
          const length = Math.hypot(end.x - start.x, end.y - start.y);
          const ux = (end.x - start.x) / length,
            uy = (end.y - start.y) / length;
          let label = 0,
            best = 0;
          for (const opening of truth.openings) {
            const along = ([x, y]: number[]) =>
              (x - start.x) * ux + (y - start.y) * uy;
            const off = Math.abs(
              ((opening.a[0] + opening.b[0]) / 2 - start.x) * -uy +
                ((opening.a[1] + opening.b[1]) / 2 - start.y) * ux,
            );
            if (off > 20) continue;
            const low = Math.min(along(opening.a), along(opening.b)),
              high = Math.max(along(opening.a), along(opening.b));
            const share =
              Math.max(0, Math.min(length, high) - Math.max(0, low)) /
              (Math.max(length, high) - Math.min(0, low));
            if (share <= best) continue;
            best = share;
            label = opening.type === "door" ? 1 : 2;
          }
          // Sovrapposizione a metà: né giusto né sbagliato, non insegna nulla.
          if (best > 0.3 && best < (scan ? 0.75 : 0.55)) return;
          // La scansione produce quasi solo «niente»: ne basta un campione.
          if (scan && best <= 0.3 && Math.random() > 0.05) return;
          const record = new Uint8Array(features.length + 1);
          features.forEach((v, i) => {
            record[i] = Math.round(Math.min(1, v / (i < 1536 ? 1 : 4)) * 255);
          });
          record[features.length] = best > 0.3 ? label : 0;
          records.push(record);
        },
      },
    );
  }
  writeFileSync(`${folder}/data-${shard}.bin`, Buffer.concat(records));
  console.log(shard, records.length);
}
