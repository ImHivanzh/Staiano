import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

// Pellet-stove GLB geometry contract (catalogue envelope + rear flue stub).
// Products are the pellet entries of stoves-technical.json (everything before
// the first wood-stove entry); finishes are the GLB files on disk, named
// <id>-<finish>.glb and assigned by longest id prefix (daniela vs daniela-plus).
// Iside/Isidora keep their conforming generator untouched: catalogue bbox and
// baked AO are asserted, the low rear stub assert is not (their ceramic body
// reaches the rear plane; no stub was added there).
const NO_STUB_IDS = new Set([
  "nordica-iside-idro-5016",
  "nordica-isidora-idro-h16-50-evo",
  "nordica-isidora-idro-h20-50-evo",
  "nordica-isidora-idro-h23-50-evo",
]);

type Spec = {
  id: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  flueDiameterMm: number;
};

const catalogue = JSON.parse(
  readFileSync("catalog-data/generated/stoves-technical.json", "utf8"),
) as { products: Array<{ id: string } & Record<string, unknown>> };
const firstWood = catalogue.products.findIndex(
  (product) => product.id === "nordica-larissa16",
);
const pelletSpecs = catalogue.products.slice(0, firstWood) as unknown as Array<{
  id: string;
  dimensionsMm: Spec;
  flueDiameterMm: number;
}>;
const pelletIds = pelletSpecs.map((product) => product.id).sort((a, b) => b.length - a.length);

const filesById = new Map<string, string[]>();
for (const name of readdirSync("public/models/stoves")) {
  if (!name.endsWith(".glb")) continue;
  const id = pelletIds.find((candidate) => name.startsWith(`${candidate}-`));
  if (!id) continue;
  filesById.set(id, [...(filesById.get(id) ?? []), name]);
}

const cases = pelletSpecs.flatMap((product) =>
  (filesById.get(product.id) ?? []).map((file) => ({ product, file })),
);

it("covers every pellet product with at least one finished GLB", () => {
  for (const product of pelletSpecs) {
    expect(filesById.get(product.id)?.length ?? 0).toBeGreaterThan(0);
  }
  expect(cases.length).toBeGreaterThan(100);
});

it.each(cases)("keeps $product.id envelope and rear flue: $file", async ({ product, file }) => {
  const path = `public/models/stoves/${file}`;
  expect(existsSync(path)).toBe(true);
  const bytes = readFileSync(path);
  expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  // Baked AO from finish-stoves.py (glass keeps frontal UVs for the flame).
  expect(
    json.materials.some(
      (material: { occlusionTexture?: unknown }) => material.occlusionTexture,
    ),
  ).toBe(true);
  expect(
    json.materials.some((material: { name?: string }) =>
      /vetro/i.test(material.name ?? ""),
    ),
  ).toBe(true);

  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const model = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    "",
  );
  model.scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model.scene);
  const size = bounds.getSize(new Vector3());
  const { widthMm, depthMm, heightMm } = product.dimensionsMm;
  // L/H match the catalogue within tolerance; depth never exceeds the
  // catalogue envelope (+2 mm) and may fall short by the recessed front
  // stack / rear flue zone of curved-front models (max 32 mm).
  expect(Math.abs(size.x * 1000 - widthMm)).toBeLessThanOrEqual(2.5);
  expect(Math.abs(size.y * 1000 - heightMm)).toBeLessThanOrEqual(2.5);
  expect(size.z * 1000).toBeLessThanOrEqual(depthMm + 2.5);
  expect(size.z * 1000).toBeGreaterThanOrEqual(depthMm - 32);

  if (NO_STUB_IDS.has(product.id)) return;
  // Rear flue stub: vertices at the rear envelope plane (gltf -Z), in the low
  // central zone; the recessed body rear face sits 35 mm ahead of it.
  const rearLimit = -depthMm / 2000 + 0.005;
  const meshes: Mesh[] = [];
  model.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  let hasStubVertex = false;
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position");
    const vertex = new Vector3();
    for (let i = 0; i < position.count && !hasStubVertex; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (
        vertex.z < rearLimit &&
        vertex.y > 0.03 &&
        vertex.y < heightMm / 1000 * 0.35 &&
        Math.abs(vertex.x) < widthMm / 1000 * 0.28
      ) {
        hasStubVertex = true;
      }
    }
    if (hasStubVertex) break;
  }
  expect(hasStubVertex).toBe(true);
});
