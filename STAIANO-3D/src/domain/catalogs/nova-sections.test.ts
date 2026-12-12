import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { novaElementGeometry } from "@/configurator/viewer3d/NovaBody";
import { novaSectionFor, novaSectionVertexY } from "./zehnder-sections";
import { radiatorProducts } from "./radiators";

const single = radiatorProducts.find(
  (product) => product.id === "zehnder-nova-znv-180-005-3570-9016",
)!;
const double = radiatorProducts.find(
  (product) => product.id === "zehnder-nova-znvv-200-008-3570-9016",
)!;
const finned = radiatorProducts.find(
  (product) => product.id === "zehnder-nova-znvl-180-005-3570-9016",
)!;

function itemFor(variant: typeof single) {
  return {
    manufacturer: variant.manufacturer,
    widthMm: variant.pitchMm,
    heightMm: variant.heightMm,
    depthMm: variant.depthMm,
  };
}

it("riconosce Nova Easy singola e doppia con le quote di catalogo esatte", () => {
  expect(single.family).toBe("Nova Easy verticale ZNV");
  expect(double.family).toBe("Nova Easy verticale ZNVV");
  const singleSection = novaSectionFor(itemFor(single), single);
  expect(singleSection).toMatchObject({
    url: "/models/hvac/zehnder-nova-element.glb",
    referenceMm: 1800,
    cellMm: 70.9,
    profiles: 5,
  });
  const doubleSection = novaSectionFor(itemFor(double), double);
  expect(doubleSection).toMatchObject({
    url: "/models/hvac/zehnder-nova-double-element.glb",
    profiles: 8,
  });
  expect(existsSync("public" + singleSection!.url)).toBe(true);
  expect(existsSync("public" + doubleSection!.url)).toBe(true);
});

it("quota manuale alterata o variante alettata: fallback allo sketch (null)", () => {
  const item = itemFor(single);
  expect(novaSectionFor({ ...item, widthMm: item.widthMm + 1 }, single)).toBeNull();
  expect(novaSectionFor({ ...item, heightMm: item.heightMm + 100 }, single)).toBeNull();
  expect(novaSectionFor({ ...item, depthMm: item.depthMm + 8 }, single)).toBeNull();
  expect(novaSectionFor({ ...item, manufacturer: "Cordivari" }, single)).toBeNull();
  // ZNVL ha le alette: nessun elemento AEC caricato, resta lo sketch procedurale.
  expect(novaSectionFor(itemFor(finned), finned)).toBeNull();
  expect(novaSectionFor(item, null)).toBeNull();
  // Il gruppo altezza del codice (180 = 1800 mm) deve combaciare con variant.heightMm.
  expect(
    novaSectionFor(item, { ...single, code: "ZNV-200-005-3570-9016" }),
  ).toBeNull();
});

it("la rimappa Y tiene fisse le zone terminali da 75 mm", () => {
  const section = { referenceMm: 1800 };
  // A parita' di altezza di riferimento la rimappa e' l'identita'.
  expect(novaSectionVertexY(-0.9, 1800, section)).toBeCloseTo(-0.9, 6);
  expect(novaSectionVertexY(0.9, 1800, section)).toBeCloseTo(0.9, 6);
  // 1800 -> 2000: estremita' a +/-1,0 m, offset di 75 mm invariati, centro fisso.
  expect(novaSectionVertexY(-0.9, 2000, section)).toBeCloseTo(-1.0, 6);
  expect(novaSectionVertexY(-0.825, 2000, section)).toBeCloseTo(-0.925, 6);
  expect(novaSectionVertexY(0.825, 2000, section)).toBeCloseTo(0.925, 6);
  expect(novaSectionVertexY(0, 2000, section)).toBeCloseTo(0, 6);
});

it("gli elementi AEC misurano cella/altezza/profondita' attese (singola e doppia)", async () => {
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const cases = [
    { section: novaSectionFor(itemFor(single), single)!, depthMm: 45.0 },
    { section: novaSectionFor(itemFor(double), double)!, depthMm: 53.1 },
  ];
  for (const { section, depthMm } of cases) {
    const data = readFileSync("public" + section.url);
    const gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const geometry = novaElementGeometry(gltf.scene, 1800, section);
    const size = geometry.boundingBox!.getSize(new Vector3()).multiplyScalar(1000);
    expect(Math.abs(size.x - 70.9)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.y - 1800)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.z - depthMm)).toBeLessThanOrEqual(1);
    // Fronte della lamella a Z=0 (il viewer lo allinea alla profondita' di catalogo).
    expect(Math.abs(geometry.boundingBox!.max.z)).toBeLessThanOrEqual(0.001);
    geometry.dispose();
  }
});
