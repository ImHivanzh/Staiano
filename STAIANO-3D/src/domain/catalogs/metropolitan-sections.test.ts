import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BufferGeometry, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { metropolitanWholeGeometry } from "@/configurator/viewer3d/MetropolitanBody";
import { metropolitanSectionFor } from "./zehnder-sections";
import { radiatorProducts } from "./radiators";

const mep = radiatorProducts.find(
  (product) => product.id === "zehnder-mep-150-060-s012-9016",
)!;
const met = radiatorProducts.find(
  (product) => product.id === "zehnder-met-150-050-s012-9016",
)!;
const mepOther = radiatorProducts.find(
  (product) => product.id === "zehnder-mep-150-050-s012-9016",
)!;
const mev = radiatorProducts.find(
  (product) => product.id === "zehnder-mev-150-050-s012-9016",
)!;

function itemFor(variant: typeof mep) {
  return {
    manufacturer: variant.manufacturer,
    widthMm: variant.pitchMm,
    heightMm: variant.heightMm,
    depthMm: variant.depthMm,
  };
}

it("riconosce Metropolitan Bar e Spa interi con le quote di catalogo esatte", () => {
  expect(mep.family).toBe("Metropolitan Bar orizzontale");
  expect(met.family).toBe("Metropolitan Spa");
  const mepSection = metropolitanSectionFor(itemFor(mep), mep);
  expect(mepSection).toMatchObject({
    url: "/models/hvac/zehnder-metropolitan-mep-150-060.glb",
  });
  const metSection = metropolitanSectionFor(itemFor(met), met);
  expect(metSection).toMatchObject({
    url: "/models/hvac/zehnder-metropolitan-met-150-050.glb",
  });
  expect(existsSync("public" + mepSection!.url)).toBe(true);
  expect(existsSync("public" + metSection!.url)).toBe(true);
});

it("quota manuale alterata, altra taglia o verticale senza AEC: fallback sketch (null)", () => {
  const item = itemFor(mep);
  expect(metropolitanSectionFor({ ...item, widthMm: item.widthMm + 1 }, mep)).toBeNull();
  expect(metropolitanSectionFor({ ...item, heightMm: item.heightMm + 100 }, mep)).toBeNull();
  expect(metropolitanSectionFor({ ...item, depthMm: item.depthMm + 8 }, mep)).toBeNull();
  expect(metropolitanSectionFor({ ...item, manufacturer: "Cordivari" }, mep)).toBeNull();
  // Altre taglie AEC (Bar/Spa) non scaricate in questa wave: sketch.
  expect(metropolitanSectionFor(itemFor(mepOther), mepOther)).toBeNull();
  // Metropolitan verticale: nessun modello AEC in serie.
  expect(metropolitanSectionFor(itemFor(mev), mev)).toBeNull();
  expect(metropolitanSectionFor(item, null)).toBeNull();
});

it("i modelli interi AEC misurano larghezza/altezza/profondità di catalogo", async () => {
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const cases = [
    { variant: mep, widthMm: 600, heightMm: 1540 },
    { variant: met, widthMm: 500, heightMm: 1540 },
  ];
  for (const { variant, widthMm, heightMm } of cases) {
    const section = metropolitanSectionFor(itemFor(variant), variant)!;
    const data = readFileSync("public" + section.url);
    const gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const geometry = metropolitanWholeGeometry(gltf.scene);
    const size = geometry.boundingBox!.getSize(new Vector3()).multiplyScalar(1000);
    expect(Math.abs(size.x - widthMm)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.y - heightMm)).toBeLessThanOrEqual(1);
    // Corpo AEC 39 mm = ingombro di catalogo; fronte a Z=0.
    expect(Math.abs(size.z - 39)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.boundingBox!.max.z)).toBeLessThanOrEqual(0.001);
    geometry.dispose();
  }
});

/** Componenti connesse dopo saldatura per posizione (arrodata a 0,01 mm). */
function weldedComponentCount(geometry: BufferGeometry): number {
  const pos = geometry.attributes.position;
  const ids = new Map<string, number>();
  const at = (i: number) => {
    const key = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    return id;
  };
  const parent: number[] = [];
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const index = geometry.index?.array;
  const triCount = (index ? index.length : pos.count) / 3;
  for (let t = 0; t < triCount; t++) {
    const v = [0, 1, 2].map((k) => at(index ? index[t * 3 + k] : t * 3 + k));
    for (const id of v) parent[id] ??= id;
    for (const id of v.slice(1)) {
      const ra = find(v[0]);
      const rb = find(id);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  return new Set(parent.map((_, i) => find(i))).size;
}

it("corpo unico connesso, nessun vertice fuori dall'involucro di catalogo", async () => {
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const cases = [
    { variant: mep, widthMm: 600, heightMm: 1540 },
    { variant: met, widthMm: 500, heightMm: 1540 },
  ];
  for (const { variant, widthMm, heightMm } of cases) {
    const section = metropolitanSectionFor(itemFor(variant), variant)!;
    const data = readFileSync("public" + section.url);
    const gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const geometry = metropolitanWholeGeometry(gltf.scene);
    // Niente accessori scollegati (es. 'kov' AEC): un solo corpo connesso.
    expect(weldedComponentCount(geometry)).toBe(1);
    const pos = geometry.attributes.position;
    let outside = false;
    for (let i = 0; i < pos.count; i++) {
      const xMm = pos.getX(i) * 1000;
      const yMm = pos.getY(i) * 1000;
      const zMm = pos.getZ(i) * 1000;
      if (
        Math.abs(xMm) > widthMm / 2 + 1 ||
        Math.abs(yMm) > heightMm / 2 + 1 ||
        zMm < -40 ||
        zMm > 1
      ) {
        outside = true;
        break;
      }
    }
    expect(outside).toBe(false);
    geometry.dispose();
  }
});
