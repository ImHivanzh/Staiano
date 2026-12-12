import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { yuccaWholeGeometry } from "@/configurator/viewer3d/YuccaBody";
import { yuccaSectionFor } from "./zehnder-sections";
import { radiatorProducts } from "./radiators";

const ys = radiatorProducts.find(
  (product) => product.id === "zehnder-ys-180-080-s011-9016",
)!;
const ya = radiatorProducts.find(
  (product) => product.id === "zehnder-ya-170-060-s011-9016",
)!;
const ysd = radiatorProducts.find(
  (product) => product.id === "zehnder-ysd-180-080-s011-9016",
)!;
const ysOther = radiatorProducts.find(
  (product) => product.id === "zehnder-ys-180-050-s011-9016",
)!;

function itemFor(variant: typeof ys) {
  return {
    manufacturer: variant.manufacturer,
    widthMm: variant.pitchMm,
    heightMm: variant.heightMm,
    depthMm: variant.depthMm,
  };
}

it("riconosce Yucca e Yucca Asym interi con le quote di catalogo esatte", () => {
  expect(ys.family).toBe("Yucca semplice");
  expect(ya.family).toBe("Yucca Asym semplice");
  const ysSection = yuccaSectionFor(itemFor(ys), ys);
  expect(ysSection).toMatchObject({
    url: "/models/hvac/zehnder-yucca-ys-180-080.glb",
  });
  const yaSection = yuccaSectionFor(itemFor(ya), ya);
  expect(yaSection).toMatchObject({
    url: "/models/hvac/zehnder-yucca-ya-170-060.glb",
  });
  expect(existsSync("public" + ysSection!.url)).toBe(true);
  expect(existsSync("public" + yaSection!.url)).toBe(true);
});

it("quota manuale alterata, doppio o altra taglia: fallback allo sketch (null)", () => {
  const item = itemFor(ys);
  expect(yuccaSectionFor({ ...item, widthMm: item.widthMm + 1 }, ys)).toBeNull();
  expect(yuccaSectionFor({ ...item, heightMm: item.heightMm + 100 }, ys)).toBeNull();
  expect(yuccaSectionFor({ ...item, depthMm: item.depthMm + 8 }, ys)).toBeNull();
  expect(yuccaSectionFor({ ...item, manufacturer: "Cordivari" }, ys)).toBeNull();
  // Il doppio YSD misura 60 mm AEC contro 64 mm di catalogo: resta lo sketch.
  expect(yuccaSectionFor(itemFor(ysd), ysd)).toBeNull();
  // Taglia Yucca non scaricata in questa wave: resta lo sketch.
  expect(yuccaSectionFor(itemFor(ysOther), ysOther)).toBeNull();
  expect(yuccaSectionFor(item, null)).toBeNull();
});

it("i modelli interi AEC misurano larghezza/altezza/profondità attese e contano i tubi", async () => {
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  const cases = [
    { variant: ys, widthMm: 800, heightMm: 1772, tubes: 48 },
    { variant: ya, widthMm: 578, heightMm: 1736, tubes: 36 },
  ];
  for (const { variant, widthMm, heightMm, tubes } of cases) {
    const section = yuccaSectionFor(itemFor(variant), variant)!;
    const data = readFileSync("public" + section.url);
    const gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const geometry = yuccaWholeGeometry(gltf.scene);
    const size = geometry.boundingBox!.getSize(new Vector3()).multiplyScalar(1000);
    expect(Math.abs(size.x - widthMm)).toBeLessThanOrEqual(1);
    expect(Math.abs(size.y - heightMm)).toBeLessThanOrEqual(1);
    // Corpo AEC 45 mm (catalogo 47 mm: retro a -2 mm), fronte a Z=0.
    expect(Math.abs(size.z - 45)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.boundingBox!.max.z)).toBeLessThanOrEqual(0.001);
    // Tubi frontali: cluster di Y dei vertici frontali (z oltre -11,5 mm,
    // davanti alla faccia dei collettori): fasce Ø20 a passo 36 mm.
    const position = geometry.getAttribute("position");
    const ysFront = new Set<number>();
    for (let i = 0; i < position.count; i++)
      if (position.getZ(i) >= -0.0115)
        ysFront.add(Math.round(position.getY(i) * 1000));
    const sorted = [...ysFront].sort((a, b) => a - b);
    let clusters = 0;
    let last = -Infinity;
    for (const y of sorted) {
      if (y - last > 12) clusters++;
      last = y;
    }
    expect(clusters).toBe(tubes);
    geometry.dispose();
  }
});
