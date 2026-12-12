import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fanCoilModelUrl } from "./fan-coil-models";
import { fanCoilCatalog } from "./fan-coils";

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

async function meshesOf(file: string) {
  const gltf = await loadGlb(file);
  const meshes: Mesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  return meshes;
}

async function sizeOf(file: string) {
  const gltf = await loadGlb(file);
  const meshes: Mesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  expect(meshes.length).toBeGreaterThan(0);
  return new Box3().setFromObject(gltf.scene).getSize(new Vector3()).multiplyScalar(1000);
}

it.each([
  ["innova-farna-small-2t", "innova-farna-small-realistic.glb", [650, 440, 131]],
  ["innova-farna-big-2t", "innova-farna-big-realistic.glb", [793, 540, 131]],
  ["innova-ducto-fnc-800", "innova-ducto-realistic-990.glb", [990, 240, 695]],
  ["innova-ducto-thin-fnc-800", "innova-ducto-thin-realistic-990.glb", [990, 185, 575]],
  ["innova-ducto-multi-fnc-600", "innova-ducto-multi-realistic-600.glb", [790, 240, 695]],
  ["innova-ducto-multi-fnc-1200", "innova-ducto-multi-realistic-1200.glb", [1440, 240, 695]],
  ["innova-ducto-multi-thin-fnc-1000", "innova-ducto-multi-thin-realistic-1000.glb", [1190, 185, 575]],
])(
  "%s carica il GLB dedicato con l'ingombro di catalogo",
  async (id, file, expected) => {
    const product = fanCoilCatalog.products.find((item) => item.id === id);
    if (!product) throw new Error(`prodotto assente: ${id}`);
    expect(fanCoilModelUrl(product)).toBe(`/models/hvac/${file}`);
    expect(existsSync(`public${fanCoilModelUrl(product)}`)).toBe(true);
    const size = await sizeOf(file);
    for (const [index, value] of [size.x, size.y, size.z].entries())
      expect(Math.abs(value - expected[index]), `${file} asse ${index}`).toBeLessThanOrEqual(1);
  },
);

it("ogni variante delle famiglie coperte ha un GLB esistente", () => {
  const covered = ["FÄRNA", "Ducto", "Ducto THIN", "Ducto Multi", "Ducto Multi THIN"];
  const variants = fanCoilCatalog.products.filter(
    (product) => product.manufacturer === "Innova" && covered.includes(product.family),
  );
  expect(variants.length).toBe(20);
  for (const product of variants) {
    const url = fanCoilModelUrl(product);
    expect(url, product.id).not.toBeNull();
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});

it("non inventa un modello dove non esiste", () => {
  expect(fanCoilModelUrl(null)).toBeNull();
  // AirLeaf SLI a quote esatte ha il GLB del corpo dedicato (il pannello
  // estetico, se presente, lo risolve fanCoilSliModelUrls).
  const airleaf = fanCoilCatalog.products.find((product) => product.family === "AirLeaf SLI");
  expect(fanCoilModelUrl(airleaf ?? null)).toBe(
    `/models/hvac/innova-sli-core-realistic-${airleaf!.widthMm}x${airleaf!.heightMm}.glb`,
  );
  expect(fanCoilModelUrl({ ...airleaf!, widthMm: 999 })).toBeNull();
  // Profondità di incasso non prevista per il Bi2 Naked.
  const naked = fanCoilCatalog.products.find((product) => product.family.startsWith("Bi2 Naked"));
  expect(fanCoilModelUrl({ ...naked!, depthMm: 150 })).toBeNull();
  // Larghezza fuori serie: niente riscalatura di un GLB pensato per un'altra quota.
  const ducto = fanCoilCatalog.products.find((product) => product.id === "innova-ducto-multi-fnc-800");
  expect(fanCoilModelUrl({ ...ducto!, widthMm: 1600 })).toBeNull();
  // Taglia FCZ non prevista dalla scheda.
  const fcz = fanCoilCatalog.products.find((product) => product.family === "FCZ")!;
  expect(fanCoilModelUrl({ ...fcz, widthMm: 1100 })).toBeNull();
});

it.each([
  ["aermec-fcz100", "aermec-fcz-realistic-640-486.glb"],
  ["aermec-fcz1000", "aermec-fcz-realistic-1320-591.glb"],
  ["aermec-fcz100p", "aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz950p", "aermec-fcz-bare-realistic-558.glb"],
  ["aermec-fcz200po", "aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz100pr", "aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz950pr", "aermec-fcz-bare-right-realistic-558.glb"],
  ["aermec-fcz200por", "aermec-fcz-bare-right-realistic-453.glb"],
  ["aermec-fcz100ppc", "aermec-fcz-bare-realistic-453.glb"],
  ["aermec-fcz950ppc", "aermec-fcz-bare-realistic-558.glb"],
  ["innova-osmo-rs-200-2t", "innova-osmo-rs-realistic-680.glb"],
  ["innova-osmo-rs-1000-2t", "innova-osmo-rs-realistic-1480.glb"],
  ["olimpia-01513", "olimpia-bi2-naked-ultraslim-realistic-525.glb"],
  ["olimpia-02057", "olimpia-bi2-naked-slim-realistic-1180.glb"],
])("%s usa il GLB dedicato", (id, file) => {
  const product = fanCoilCatalog.products.find((item) => item.id === id);
  if (!product) throw new Error(`prodotto assente: ${id}`);
  expect(fanCoilModelUrl(product)).toBe(`/models/hvac/${file}`);
  expect(existsSync(`public/models/hvac/${file}`)).toBe(true);
});

it("le quote FCZ P/PO seguono gli assi della scheda Aermec", () => {
  // aermec-fcz-p.pdf, pagina DIMENSIONI: A altezza, C profondità, D lunghezza.
  const product = (id: string) => {
    const found = fanCoilCatalog.products.find((item) => item.id === id);
    if (!found) throw new Error(`prodotto assente: ${id}`);
    return found;
  };
  expect(product("aermec-fcz100p")).toMatchObject({ widthMm: 452, heightMm: 216, depthMm: 453 });
  expect(product("aermec-fcz800p")).toMatchObject({ widthMm: 1147, heightMm: 216, depthMm: 453 });
  // La taglia massima passa a 558 mm di profondità (FCZ900P-FCZ1000P).
  expect(product("aermec-fcz950p")).toMatchObject({ widthMm: 1147, heightMm: 216, depthMm: 558 });
  // PR/POR/PPC: stesse quote del gruppo nudo (scheda FCZ-P, p. 2).
  expect(product("aermec-fcz100pr")).toMatchObject({ widthMm: 452, heightMm: 216, depthMm: 453 });
  expect(product("aermec-fcz950pr")).toMatchObject({ widthMm: 1147, heightMm: 216, depthMm: 558 });
  expect(product("aermec-fcz200por")).toMatchObject({ widthMm: 562, heightMm: 216, depthMm: 453 });
  expect(product("aermec-fcz100ppc")).toMatchObject({ widthMm: 452, heightMm: 216, depthMm: 453 });
  // aermec-fcz.pdf: A altezza, B larghezza, C profondità.
  expect(product("aermec-fcz100")).toMatchObject({ widthMm: 640, heightMm: 486, depthMm: 220 });
  expect(product("aermec-fcz1000")).toMatchObject({ widthMm: 1320, heightMm: 591, depthMm: 220 });
});

it("ogni variante Aermec coperta ha un GLB esistente con la profondità giusta", () => {
  const families = ["FCZ", "FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"];
  const variants = fanCoilCatalog.products.filter(
    (product) => product.manufacturer === "Aermec" && families.includes(product.family),
  );
  expect(variants.length).toBe(142);
  for (const product of variants) {
    const url = fanCoilModelUrl(product);
    expect(url, product.id).not.toBeNull();
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
    // Il gruppo senza mobile si scegle per profondità: una 558 non può usare il 453.
    // PR/POR hanno gli attacchi a destra e usano la variante specchiata.
    if (/^FCZ P/.test(product.family)) {
      const right = product.family === "FCZ PR" || product.family === "FCZ POR";
      expect(url).toBe(
        `/models/hvac/aermec-fcz-bare${right ? "-right" : ""}-realistic-${product.depthMm}.glb`,
      );
    }
  }
});

it("il GLB Aermec senza mobile misura la quota della scheda", async () => {
  const size = await sizeOf("aermec-fcz-bare-realistic-453.glb");
  for (const [index, value] of [793, 216, 453].entries())
    expect(Math.abs([size.x, size.y, size.z][index] - value)).toBeLessThanOrEqual(1);
});

it.each([
  ["aermec-fcz-bare-right-realistic-453.glb", [793, 216, 453]],
  ["aermec-fcz-bare-right-realistic-558.glb", [793, 216, 558]],
])("il GLB Aermec lato destro %s misura la quota della scheda", async (file, expected) => {
  const size = await sizeOf(file);
  for (const [index, value] of [size.x, size.y, size.z].entries())
    expect(Math.abs(value - expected[index]), `${file} asse ${index}`).toBeLessThanOrEqual(1);
});

// Criterio geometrico: bare() esporta i cilindri degli attacchi idraulici e dello
// scarico con nome "Attacco*"; il segno del centroide x del loro bbox è il lato
// (sinistro < 0 per P/PO/PPC, destro > 0 per PR/POR). Un'inversione fa fallire il test.
it.each([
  ["aermec-fcz-bare-realistic-453.glb", -1],
  ["aermec-fcz-bare-realistic-558.glb", -1],
  ["aermec-fcz-bare-right-realistic-453.glb", 1],
  ["aermec-fcz-bare-right-realistic-558.glb", 1],
])("gli attacchi di %s stanno dal lato giusto (segno del centroide x)", async (file, sign) => {
  const attacks = (await meshesOf(file)).filter((mesh) => mesh.name.startsWith("Attacco"));
  expect(attacks).toHaveLength(3);
  for (const mesh of attacks) {
    const center = new Box3().setFromObject(mesh).getCenter(new Vector3());
    expect(Math.sign(center.x), `${file}: ${mesh.name}`).toBe(sign);
  }
});

it("ogni variante Bi2 Naked ha il GLB della propria serie e larghezza", () => {
  const variants = fanCoilCatalog.products.filter((product) => product.family.startsWith("Bi2 Naked"));
  expect(variants).toHaveLength(14);
  const series = { 126: "ultraslim", 198: "slim" } as Record<number, string>;
  for (const product of variants) {
    const url = fanCoilModelUrl(product);
    expect(url).toBe(
      `/models/hvac/olimpia-bi2-naked-${series[product.depthMm]}-realistic-${product.widthMm}.glb`,
    );
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});

it("OSMO RS ha un GLB per ogni larghezza di catalogo", () => {
  const variants = fanCoilCatalog.products.filter((product) => product.family === "OSMO RS");
  expect(variants.map((product) => product.widthMm).sort((a, b) => a - b)).toEqual([
    680, 880, 1080, 1280, 1480,
  ]);
  for (const product of variants) {
    const url = fanCoilModelUrl(product);
    expect(url).toBe(`/models/hvac/innova-osmo-rs-realistic-${product.widthMm}.glb`);
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});
