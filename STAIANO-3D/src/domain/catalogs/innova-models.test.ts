import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fanCoilModelUrl, fanCoilSliModelUrls } from "./fan-coil-models";
import { fanCoilCatalog, fanCoilPanelDimensions } from "./fan-coils";

/** In Node non c'è DOM: le texture incorporate si validano a parte, qui conta la geometria. */
const loader = () =>
  new GLTFLoader().register(() => ({ name: "geometry-test", loadTexture: async () => new Texture() }));

async function loadGlb(file: string) {
  const data = readFileSync(`public/models/hvac/${file}`);
  return loader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
}

async function sizeOf(file: string) {
  const gltf = await loadGlb(file);
  return new Box3().setFromObject(gltf.scene).getSize(new Vector3()).multiplyScalar(1000);
}

async function meshNamesOf(file: string) {
  const gltf = await loadGlb(file);
  const names: string[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) names.push(object.name);
  });
  return names;
}

type EnvelopeCase = [string, [number, number, number]];

/** Un GLB per inviluppo di catalogo: il bbox deve coincidere entro 1 mm su ogni asse. */
const ENVELOPES: EnvelopeCase[] = [
  ...[735, 935, 1135, 1335, 1535].map(
    (w): EnvelopeCase => [`innova-airleaf-sl-realistic-${w}x579x129.glb`, [w, 579, 129]],
  ),
  ...[737, 937, 1137, 1337, 1537].map(
    (w): EnvelopeCase => [`innova-airleaf-sl-realistic-${w}x639x131.glb`, [w, 639, 131]],
  ),
  ...[735, 935, 1135, 1335, 1535].map(
    (w): EnvelopeCase => [`innova-airleaf-sls-realistic-${w}x379x129.glb`, [w, 379, 129]],
  ),
  ...[525, 725, 925, 1125, 1325].flatMap((w) =>
    [576, 639, 376].map(
      (h): EnvelopeCase => [`innova-sli-core-realistic-${w}x${h}.glb`, [w, h, 126]],
    ),
  ),
  ...[772, 972, 1172, 1372, 1572].flatMap((w) =>
    [553, 754, 814].map(
      (h): EnvelopeCase => [`innova-sli-panel-realistic-${w}x${h}.glb`, [w, h, 30]],
    ),
  ),
  ...[707, 907, 1107, 1307, 1507].flatMap((w) =>
    [523, 723].map(
      (h): EnvelopeCase => [`innova-sli-panel-realistic-${w}x${h}.glb`, [w, h, 30]],
    ),
  ),
  ...[680, 880, 1080, 1280, 1480].map(
    (w): EnvelopeCase => [`innova-osmo-sl-realistic-${w}.glb`, [w, 580, 129]],
  ),
  ...[680, 880, 1080, 1280, 1480].map(
    (w): EnvelopeCase => [`innova-osmo-rs-realistic-${w}.glb`, [w, 580, 129]],
  ),
  ...[590, 790, 990, 1190, 1440].map(
    (w): EnvelopeCase => [`innova-ducto-realistic-${w}.glb`, [w, 240, 695]],
  ),
  ...[590, 790, 990, 1190, 1440].map(
    (w): EnvelopeCase => [`innova-ducto-thin-realistic-${w}.glb`, [w, 185, 575]],
  ),
  ...([600, 800, 1000, 1200].map((s) => [s, s === 600 ? 790 : s === 800 ? 990 : s === 1000 ? 1190 : 1440]) as [number, number][]).map(
    ([s, w]): EnvelopeCase => [`innova-ducto-multi-realistic-${s}.glb`, [w, 240, 695]],
  ),
  ...([600, 800, 1000, 1200].map((s) => [s, s === 600 ? 790 : s === 800 ? 990 : s === 1000 ? 1190 : 1440]) as [number, number][]).map(
    ([s, w]): EnvelopeCase => [`innova-ducto-multi-thin-realistic-${s}.glb`, [w, 185, 575]],
  ),
  ...[815, 1015, 1215].map(
    (w): EnvelopeCase => [`innova-filomuro-realistic-${w}.glb`, [w, 335, 128]],
  ),
  ...[845, 1245].map(
    (w): EnvelopeCase => [`innova-filomuro-xl-realistic-${w}.glb`, [w, 335, 215]],
  ),
  ...[804, 1004, 1204].map(
    (w): EnvelopeCase => [`innova-filomuro-incasso-realistic-${w}.glb`, [w, 307, 128]],
  ),
];

it.each(ENVELOPES)("%s misura l'inviluppo di catalogo entro 1 mm", async (file, expected) => {
  expect(existsSync(`public/models/hvac/${file}`), file).toBe(true);
  const size = await sizeOf(file);
  for (const [index, value] of [size.x, size.y, size.z].entries())
    expect(Math.abs(value - expected[index]), `${file} asse ${index}`).toBeLessThanOrEqual(1);
});

const COVERED_FAMILIES = [
  "AirLeaf SL",
  "AirLeaf SLS",
  "AirLeaf SLI",
  "AirLeaf RSI",
  "AirLeaf SLSI",
  "OSMO SL",
  "OSMO RS",
  "Ducto",
  "Ducto THIN",
  "Ducto Multi",
  "Ducto Multi THIN",
  "Filomuro Slim Fit",
  "Filomuro Slim Fit XL",
  "Filomuro Incasso",
];

it("ogni variante Innova coperta risolve a un GLB per-inviluppo esistente", () => {
  const variants = fanCoilCatalog.products.filter(
    (product) => product.manufacturer === "Innova" && COVERED_FAMILIES.includes(product.family),
  );
  expect(variants.length).toBe(71);
  for (const product of variants) {
    if (["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(product.family)) {
      // Corpo senza pannello richiesto.
      expect(fanCoilSliModelUrls(product, null), product.id).toEqual({
        core: `/models/hvac/innova-sli-core-realistic-${product.widthMm}x${product.heightMm}.glb`,
        panel: null,
      });
      expect(fanCoilModelUrl(product), product.id).toBe(
        `/models/hvac/innova-sli-core-realistic-${product.widthMm}x${product.heightMm}.glb`,
      );
      // Pannello per tipo scelto in scheda, dove il tipo è valido per la variante.
      for (const panelType of ["traditional", "rasomuro"] as const) {
        const panel = fanCoilPanelDimensions(product, panelType);
        if (!panel) continue;
        const models = fanCoilSliModelUrls(product, panel);
        expect(models?.panel, `${product.id} ${panelType}`).toBe(
          `/models/hvac/innova-sli-panel-realistic-${panel.widthMm}x${panel.heightMm}.glb`,
        );
        expect(existsSync(`public${models!.panel}`), `${product.id} ${panelType}`).toBe(true);
      }
      continue;
    }
    const url = fanCoilModelUrl(product);
    expect(url, product.id).not.toBeNull();
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});

it("fuori gate su un asse torna null per ogni famiglia Innova coperta", () => {
  const sample = (family: string) => {
    const product = fanCoilCatalog.products.find(
      (item) => item.manufacturer === "Innova" && item.family === family,
    );
    if (!product) throw new Error(`famiglia assente: ${family}`);
    return product;
  };
  for (const family of COVERED_FAMILIES) {
    const product = sample(family);
    expect(fanCoilModelUrl({ ...product, widthMm: product.widthMm + 13 }), family).toBeNull();
    expect(fanCoilModelUrl({ ...product, heightMm: product.heightMm + 13 }), family).toBeNull();
    expect(fanCoilModelUrl({ ...product, depthMm: product.depthMm + 13 }), family).toBeNull();
  }
  // Anche la coppia SLI: corpo fuori serie o pannello fuori serie.
  const sli = sample("AirLeaf SLI");
  expect(fanCoilSliModelUrls({ ...sli, widthMm: 999 }, null)).toBeNull();
  expect(
    fanCoilSliModelUrls(sli, { widthMm: 999, heightMm: 754, depthMm: 30 })?.panel,
  ).toBeNull();
});

// Zone pubblicate dal catalogo Ducto 2026 (fan-coil-ducto-multi.test.ts).
it.each([
  ["innova-ducto-multi-realistic-600.glb", 2],
  ["innova-ducto-multi-realistic-800.glb", 3],
  ["innova-ducto-multi-realistic-1000.glb", 4],
  ["innova-ducto-multi-realistic-1200.glb", 5],
  ["innova-ducto-multi-thin-realistic-600.glb", 2],
  ["innova-ducto-multi-thin-realistic-800.glb", 3],
  ["innova-ducto-multi-thin-realistic-1000.glb", 4],
  ["innova-ducto-multi-thin-realistic-1200.glb", 5],
])("%s ha %i bocchette DN160 e attuatori, una per zona", async (file, zones) => {
  const names = await meshNamesOf(file);
  const count = (prefix: string) =>
    names.filter((name) => new RegExp(`^${prefix}\\d*$`).test(name)).length;
  expect(count("Bocchetta_mandata"), file).toBe(zones);
  expect(count("Guarnizione_bocchetta"), file).toBe(zones);
  expect(count("Attuatore"), file).toBe(zones);
});
