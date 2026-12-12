import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fanCoilModelUrl } from "./fan-coil-models";
import { fanCoilCatalog } from "./fan-coils";

/** In Node non c'è DOM: le texture incorporate si validano a parte, qui conta la geometria. */
const loader = () =>
  new GLTFLoader().register(() => ({ name: "geometry-test", loadTexture: async () => new Texture() }));

async function sizeOf(file: string, root = "public/models/hvac") {
  const data = readFileSync(`${root}/${file}`);
  const gltf = await loader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  return new Box3().setFromObject(gltf.scene).getSize(new Vector3()).multiplyScalar(1000);
}

// Sporgenze note dello script olimpia-bi2.py rispetto all'ingombro di catalogo:
// Air = testate +1 mm/lato in X, lame di mandata +1,2 mm in D.
// Smart = deflettore +2 mm in H (sotto), feritoia +2 mm in D. Naked: esatto.
const AIR_PROTRUSION: [number, number, number] = [2, 0, 1.2];
const SMART_PROTRUSION: [number, number, number] = [0, 2, 2];
const ENVELOPES: Array<[string, [number, number, number], [number, number, number]]> = [
  ["olimpia-bi2-air-realistic-695-599-150.glb", [695, 599, 150], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-895-599-150.glb", [895, 599, 150], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1095-599-150.glb", [1095, 599, 150], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1295-599-150.glb", [1295, 599, 150], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1345-599-179.glb", [1345, 599, 179], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1415-599-179.glb", [1415, 599, 179], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1345-599-200.glb", [1345, 599, 200], AIR_PROTRUSION],
  ["olimpia-bi2-air-realistic-1415-599-200.glb", [1415, 599, 200], AIR_PROTRUSION],
  ["olimpia-bi2-smart-realistic-759-579-150.glb", [759, 579, 150], SMART_PROTRUSION],
  ["olimpia-bi2-smart-realistic-959-579-150.glb", [959, 579, 150], SMART_PROTRUSION],
  ["olimpia-bi2-smart-realistic-1159-579-150.glb", [1159, 579, 150], SMART_PROTRUSION],
  ["olimpia-bi2-smart-realistic-1359-579-150.glb", [1359, 579, 150], SMART_PROTRUSION],
  ["olimpia-bi2-naked-ultraslim-realistic-525.glb", [525, 576, 126], [0, 0, 0]],
  ["olimpia-bi2-naked-ultraslim-realistic-725.glb", [725, 576, 126], [0, 0, 0]],
  ["olimpia-bi2-naked-ultraslim-realistic-925.glb", [925, 576, 126], [0, 0, 0]],
  ["olimpia-bi2-naked-ultraslim-realistic-1125.glb", [1125, 576, 126], [0, 0, 0]],
  ["olimpia-bi2-naked-slim-realistic-1110.glb", [1110, 599, 198], [0, 0, 0]],
  ["olimpia-bi2-naked-slim-realistic-1180.glb", [1180, 599, 198], [0, 0, 0]],
];

it.each(ENVELOPES)(
  "%s misura l'ingombro di catalogo + sporgenze dichiarate (±1 mm)",
  async (file, catalog, protrusion) => {
    const size = await sizeOf(file);
    for (const [index, value] of [size.x, size.y, size.z].entries())
      expect(Math.abs(value - (catalog[index] + protrusion[index])), `${file} asse ${index}`).toBeLessThanOrEqual(1);
  },
);

it("ogni variante Olimpia delle famiglie coperte ha un GLB esistente", () => {
  const families = ["Bi2 Air", "Bi2 Smart S1", "Bi2 SLR Air", "Bi2 SLR SMART S1", "Bi2 Naked SLI", "Bi2 Naked SLIR"];
  const variants = fanCoilCatalog.products.filter(
    (product) => product.manufacturer === "Olimpia Splendid" && families.includes(product.family),
  );
  expect(variants).toHaveLength(36);
  for (const product of variants) {
    const url = fanCoilModelUrl(product);
    expect(url, product.id).not.toBeNull();
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});

const byId = (id: string) => {
  const product = fanCoilCatalog.products.find((item) => item.id === id);
  if (!product) throw new Error(`prodotto assente: ${id}`);
  return product;
};

it("aggancia SLR agli inviluppi Air/Smart solo a quote esatte", () => {
  // SLR 1100: 1345x599x200 ha il suo GLB (stessa scocca Air, profondità SLR).
  expect(fanCoilModelUrl(byId("olimpia-bi2-slr-air-1100"))).toBe(
    "/models/hvac/olimpia-bi2-air-realistic-1345-599-200.glb",
  );
  // SLR piccole: inviluppo identico alla SL, stesso file.
  expect(fanCoilModelUrl(byId("olimpia-bi2-slr-air-200"))).toBe(
    "/models/hvac/olimpia-bi2-air-realistic-695-599-150.glb",
  );
  expect(fanCoilModelUrl(byId("olimpia-bi2-slr-smart-s1-200"))).toBe(
    "/models/hvac/olimpia-bi2-smart-realistic-759-579-150.glb",
  );
  // Quote incrociate SL/SLR: nessuna delle due taglie di catalogo le ha.
  expect(fanCoilModelUrl({ ...byId("olimpia-bi2-air-1100"), depthMm: 200 })).toBeNull();
  expect(fanCoilModelUrl({ ...byId("olimpia-bi2-slr-air-1100"), depthMm: 179 })).toBeNull();
});

it("fuori gate esatto torna null: mai un GLB riscalato", () => {
  const air = byId("olimpia-bi2-air-1600"); // 1415x599x179, prima stirata x2,04
  expect(fanCoilModelUrl(air)).toBe("/models/hvac/olimpia-bi2-air-realistic-1415-599-179.glb");
  expect(fanCoilModelUrl({ ...air, widthMm: air.widthMm + 1 })).toBeNull();
  expect(fanCoilModelUrl({ ...air, heightMm: air.heightMm - 1 })).toBeNull();
  expect(fanCoilModelUrl({ ...air, depthMm: air.depthMm + 1 })).toBeNull();
  const naked = byId("olimpia-01513"); // ultraslim 525: prima X 0,47 sulla 1125
  expect(fanCoilModelUrl({ ...naked, widthMm: naked.widthMm + 1 })).toBeNull();
});

// Discriminante sul vecchio GLB singolo (backup in tmp/preview/backup-olimpia):
// la 1415 richiedeva X 2,04 sul riferimento 695; l'assert per-inviluppo lo boccia.
it("il vecchio GLB singolo 695 fallisce l'assert per la 1415", async () => {
  const backup = "tmp/preview/backup-olimpia/olimpia-bi2-air-realistic.glb";
  if (!existsSync(backup)) return; // backup locale, non versionato
  const size = await sizeOf("olimpia-bi2-air-realistic.glb", "tmp/preview/backup-olimpia");
  const expected = 1415 + AIR_PROTRUSION[0];
  expect(Math.abs(size.x - expected)).toBeGreaterThan(1);
});
