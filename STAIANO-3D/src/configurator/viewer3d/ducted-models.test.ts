import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ductedMachineModelUrl, type DuctedMachineItem } from "./DuctedMachineBody";
import { hvacCatalog } from "@/domain/catalogs/hvac";

/** In Node non c'è DOM: le texture incorporate si validano a parte, qui conta la geometria. */
const loader = () =>
  new GLTFLoader().register(() => ({ name: "geometry-test", loadTexture: async () => new Texture() }));

async function sizeOf(path: string) {
  const data = readFileSync(path);
  const gltf = await loader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const meshes: Mesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  expect(meshes.length).toBeGreaterThan(0);
  return new Box3().setFromObject(gltf.scene).getSize(new Vector3()).multiplyScalar(1000);
}

const CATALOG = hvacCatalog.version;

function item(productId: string, widthMm: number, heightMm: number, depthMm: number): DuctedMachineItem {
  return { productId, catalogVersion: CATALOG, widthMm, heightMm, depthMm };
}

/** Un GLB per carter: il bbox del file coincide con l'ingombro di catalogo (<=1 mm). */
it.each([
  ["mitsubishi-pead-realistic-900.glb", [900, 250, 732]],
  ["mitsubishi-pead-realistic-1100.glb", [1100, 250, 732]],
  ["mitsubishi-pead-realistic-1400.glb", [1400, 250, 732]],
  ["mitsubishi-pead-realistic-1600.glb", [1600, 250, 732]],
  ["daikin-fba-realistic-700.glb", [700, 245, 800]],
  ["daikin-fba-realistic-1000.glb", [1000, 245, 800]],
  ["daikin-fba-realistic-1400.glb", [1400, 245, 800]],
  ["gree-u-match-realistic-700-450.glb", [700, 200, 450]],
  ["gree-u-match-realistic-1000-450.glb", [1000, 200, 450]],
  ["gree-u-match-realistic-900-655.glb", [900, 260, 655]],
  ["gree-u-match-realistic-1340-655.glb", [1340, 260, 655]],
  ["gree-u-match-realistic-1400-700.glb", [1400, 300, 700]],
] as const)("il GLB %s misura l'ingombro di catalogo", async (file, expected) => {
  const path = `public/models/hvac/${file}`;
  expect(existsSync(path), path).toBe(true);
  const size = await sizeOf(path);
  for (const [index, value] of [size.x, size.y, size.z].entries())
    expect(Math.abs(value - expected[index]), `${file} asse ${index}`).toBeLessThanOrEqual(1);
});

/** Ogni variante canalizzata di catalogo risolve al GLB della sua marca, esistente su disco. */
it("ogni canalizzata di catalogo ha il GLB dedicato della propria marca", () => {
  const ducted = hvacCatalog.products.filter((p) => p.kind === "ducted");
  expect(ducted).toHaveLength(21);
  for (const product of ducted) {
    if (product.widthMm == null || product.heightMm == null || product.depthMm == null)
      throw new Error(`canalizzata senza quote: ${product.id}`);
    const url = ductedMachineModelUrl(item(product.id, product.widthMm, product.heightMm, product.depthMm));
    expect(url, product.id).toBeDefined();
    expect(url, product.id).not.toContain("/models/gree/");
    expect(existsSync(`public${url}`), `${product.id}: ${url}`).toBe(true);
  }
});

it("PEAD M140 usa il suo GLB da 1600, non il Gree", () => {
  expect(
    ductedMachineModelUrl(item("mitsubishi-pead-m140ja2-puz-zm140vka2", 1600, 250, 732)),
  ).toBe("/models/hvac/mitsubishi-pead-realistic-1600.glb");
});

it("FBA100 usa il suo GLB da 1400, non il Gree", () => {
  expect(
    ductedMachineModelUrl(item("daikin-fba100a-rzasg100mv-1-", 1400, 245, 800)),
  ).toBe("/models/hvac/daikin-fba-realistic-1400.glb");
});

it("GUD35 usa il GLB del carter 700x200x450, non il 900 riscalato", () => {
  expect(
    ductedMachineModelUrl(item("gree-gud35ps1-a-s-gud35w1-nha-s", 700, 200, 450)),
  ).toBe("/models/hvac/gree-u-match-realistic-700-450.glb");
});

/** Una quota alterata di 1 mm esce dalla mappa esatta: schizzo, mai un GLB riscalato. */
it("quote alterate di 1 mm restano senza GLB (schizzo)", () => {
  expect(
    ductedMachineModelUrl(item("mitsubishi-pead-m140ja2-puz-zm140vka2", 1601, 250, 732)),
  ).toBeUndefined();
  expect(
    ductedMachineModelUrl(item("daikin-fba100a-rzasg100mv-1-", 1400, 245, 801)),
  ).toBeUndefined();
  expect(
    ductedMachineModelUrl(item("gree-gud35ps1-a-s-gud35w1-nha-s", 701, 200, 450)),
  ).toBeUndefined();
});

/** Macchine manuali: referenza Gree solo entro rapporto 1,5 per asse vs 900x260x655. */
it("manuale entro gate usa la referenza Gree, enorme va allo schizzo", () => {
  const manual = (widthMm: number, heightMm: number, depthMm: number) =>
    ductedMachineModelUrl({ productId: "manual-test", catalogVersion: "manual", widthMm, heightMm, depthMm });
  expect(manual(900, 260, 655)).toBe("/models/gree/u-match-ducted-realistic.glb");
  expect(manual(1200, 300, 800)).toBe("/models/gree/u-match-ducted-realistic.glb");
  expect(manual(3000, 800, 1200)).toBeUndefined();
  expect(manual(400, 260, 655)).toBeUndefined();
});
