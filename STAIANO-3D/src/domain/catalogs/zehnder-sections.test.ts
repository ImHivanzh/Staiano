import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { zehnderSectionFor, zehnderSectionVertexY } from "./zehnder-sections";
import { radiatorProducts } from "./radiators";

const variant = radiatorProducts.find((product) => product.id === "zehnder-charleston-4026")!;
const item = {
  manufacturer: variant.manufacturer,
  family: variant.family,
  widthMm: 10 * 46 + 26,
  heightMm: variant.heightMm,
  depthMm: variant.depthMm,
  elements: 10,
};

it("riconosce un Charleston 4 colonne e ne espone gli attacchi", () => {
  const section = zehnderSectionFor(item, variant);
  expect(section).toMatchObject({
    url: "/models/hvac/zehnder-charleston-4-realistic.glb",
    referenceMm: 600,
  });
  expect(section!.connectionAboveBottomM).toBeCloseTo((variant.heightMm - variant.interaxisMm) / 2000, 6);
  expect(existsSync("public" + section!.url)).toBe(true);
});

it("rifiuta larghezze, profondità e produttori che non sono Charleston", () => {
  expect(zehnderSectionFor({ ...item, widthMm: 10 * 46 + 21 }, variant)).toBeNull();
  expect(zehnderSectionFor({ ...item, depthMm: 99 }, variant)).toBeNull();
  expect(zehnderSectionFor({ ...item, manufacturer: "Cordivari" }, variant)).toBeNull();
  expect(zehnderSectionFor(item, null)).toBeNull();
});

it("allunga solo il tratto centrale, senza deformare le testate", () => {
  const section = { referenceMm: 600 };
  const half = 600 / 2000;
  expect(zehnderSectionVertexY(-half, 1200, section)).toBeCloseTo(-0.6, 6);
  expect(zehnderSectionVertexY(half, 1200, section)).toBeCloseTo(0.6, 6);
  // Al centro la quota raddoppia; la testata resta rigida ma viene spinta in fuori di 0,3 m.
  expect(zehnderSectionVertexY(0, 1200, section)).toBeCloseTo(0, 6);
  expect(zehnderSectionVertexY(-half + 0.03, 1200, section)).toBeCloseTo(-0.57, 6);
  // A parità di altezza di riferimento nulla si muove.
  expect(zehnderSectionVertexY(-0.1234, 600, section)).toBeCloseTo(-0.1234, 6);
});

it("l'elemento Charleston carica con l'ingombro dichiarato", async () => {
  const data = readFileSync("public/models/hvac/zehnder-charleston-4-realistic.glb");
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const gltf = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const meshes: Mesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  expect(meshes.length).toBeGreaterThan(0);
  const size = new Box3().setFromObject(gltf.scene).getSize(new Vector3()).multiplyScalar(1000);
  for (const [index, value] of [46, 600, 136].entries())
    expect(Math.abs([size.x, size.y, size.z][index] - value)).toBeLessThanOrEqual(1);
});
