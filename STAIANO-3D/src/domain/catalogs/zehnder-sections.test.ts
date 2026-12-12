import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { zehnderElementGeometry } from "@/configurator/viewer3d/ZehnderBody";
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

it("allunga solo il tratto centrale, scalando le testate", () => {
  const section = { referenceMm: 600, connectionAboveBottomM: 0.033 };
  const half = 600 / 2000;
  expect(zehnderSectionVertexY(-half, 1200, section)).toBeCloseTo(-0.6, 6);
  expect(zehnderSectionVertexY(half, 1200, section)).toBeCloseTo(0.6, 6);
  // Al centro la quota raddoppia; il confine di testata (-0,27) va a -0,6+0,066.
  expect(zehnderSectionVertexY(0, 1200, section)).toBeCloseTo(0, 6);
  expect(zehnderSectionVertexY(-half + 0.03, 1200, section)).toBeCloseTo(-0.534, 6);
  // A parità di altezza di riferimento i bordi restano fissi.
  expect(zehnderSectionVertexY(-half, 600, section)).toBeCloseTo(-half, 6);
  expect(zehnderSectionVertexY(half, 600, section)).toBeCloseTo(half, 6);
});

it("i centri collettore finiscono a 29/33 mm dal bordo per ogni altezza", () => {
  // Nel riferimento i centri collettore sono a 15 mm dal bordo (y = ±0,285).
  const sections = [
    [{ referenceMm: 600, connectionAboveBottomM: 0.029 }, 0.029],
    [{ referenceMm: 600, connectionAboveBottomM: 0.033 }, 0.033],
  ] as const;
  for (const [section, offset] of sections)
    for (const heightMm of [600, 1200, 1800]) {
      const half = heightMm / 2000;
      expect(zehnderSectionVertexY(-0.285, heightMm, section) + half).toBeCloseTo(offset, 6);
      expect(half - zehnderSectionVertexY(0.285, heightMm, section)).toBeCloseTo(offset, 6);
    }
});

it("l'elemento unito è completo (colonne + collettori) per ogni numero di colonne", async () => {
  const depths = { 2: 62, 3: 100, 4: 136, 5: 173, 6: 210 } as const;
  const loader = new GLTFLoader().register(() => ({
    name: "geometry-test",
    loadTexture: async () => new Texture(),
  }));
  for (const [columns, depthMm] of Object.entries(depths)) {
    const data = readFileSync(`public/models/hvac/zehnder-charleston-${columns}-realistic.glb`);
    const gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const section = {
      url: `/models/hvac/zehnder-charleston-${columns}-realistic.glb`,
      referenceMm: 600,
      connectionAboveBottomM: columns === "2" ? 0.029 : 0.033,
    };
    const geometry = zehnderElementGeometry(gltf.scene, 600, section);
    const size = geometry.boundingBox!.getSize(new Vector3()).multiplyScalar(1000);
    for (const [index, value] of [46, 600, depthMm].entries())
      expect(Math.abs([size.x, size.y, size.z][index] - value)).toBeLessThanOrEqual(1);
    // Collettori: vertici oltre le estremità delle colonne (|y| > 270 mm).
    // Colonne esterne: vertici alla profondità piena (|z| ≈ depth/2).
    // Con la sola prima mesh del GLB (un collettore Ø30) entrambi mancano.
    const position = geometry.getAttribute("position");
    let headers = 0;
    let outerColumns = 0;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i)) > 0.27) headers++;
      if (Math.abs(position.getZ(i)) >= depthMm / 2000 - 0.001) outerColumns++;
    }
    expect(headers).toBeGreaterThan(0);
    expect(outerColumns).toBeGreaterThan(0);
    // Ogni colonna attesa ha vertici del corpo tubo (|y| sotto i collettori)
    // al suo centro in profondità, entro ±3 mm: un GLB con meno colonne
    // lascia scoperta almeno una delle posizioni interne.
    const columnCount = Number(columns);
    for (let i = 0; i < columnCount; i++) {
      const centerM = ((i - (columnCount - 1) / 2) * depthMm) / columnCount / 1000;
      let nearCenter = 0;
      for (let v = 0; v < position.count; v++) {
        if (
          Math.abs(position.getY(v)) < 0.27 &&
          Math.abs(position.getZ(v) - centerM) <= 0.003
        )
          nearCenter++;
      }
      expect(nearCenter, `Charleston ${columns} colonne, colonna ${i}`).toBeGreaterThan(0);
    }
    geometry.dispose();
  }
});
