import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Elementi di scripts/blender/cordivari-living.py, cordivari-rosy.py e cordivari-tandem.py:
 * il viewer li ripete al passo di catalogo. Il GLB deve contenere un solo elemento, centrato.
 * Larghezza attesa = passo − 0,4 mm (collettore), salvo dove il collettore manca o ha altra
 * lunghezza: Tamara Tandem ha larghezza 50 (ovale da scheda, senza collettori
 * tondi sulla singola), Rosy/Rosy Tandem 55,8 (collettore lungo passo − 0,2), Arianna Tandem
 * 56 (collettore lungo quanto il passo). Altezza di riferimento 1800, Arianna Tandem 1830.
 * Tamara singola: passo − 0,4 per le barre tonde posteriori di estremità; profondità 30 di
 * catalogo = ovale 50×25 sfalsato avanti + barre Ø10 dietro (foto ufficiale).
 * Keira Tandem: lama unica 10×85 (396 vertici; le due lame sovrapposte ne davano 468).
 */
const MODELS: [name: string, widthMm: number, heightMm: number, depthMm: number][] = [
  ["cordivari-alice18-element", 24.6, 1800, 55],
  ["cordivari-alice18-tandem-element", 24.6, 1800, 85],
  ["cordivari-alice22-element", 29.6, 1800, 55],
  ["cordivari-alice22-tandem-element", 29.6, 1800, 85],
  ["cordivari-alice25-element", 36.6, 1800, 65],
  ["cordivari-alice25-tandem-element", 36.6, 1800, 95],
  ["cordivari-karin-element", 24.6, 1800, 55],
  ["cordivari-karin-tandem-element", 24.6, 1800, 85],
  ["cordivari-keira-element", 29.6, 1800, 55],
  ["cordivari-keira-tandem-element", 29.6, 1800, 85],
  ["cordivari-doriana-element", 35.6, 1800, 40],
  ["cordivari-tamara-element", 59.6, 1800, 30],
  ["cordivari-rosy70-element", 75.6, 1800, 55],
  ["cordivari-rosy70-tandem-element", 75.6, 1800, 85],
  ["cordivari-rosy-max-element", 55.6, 1800, 85],
  ["cordivari-rosy-element", 55.8, 1800, 55],
  ["cordivari-rosy-tandem-element", 55.8, 1800, 84],
  ["cordivari-tamara-tandem-element", 50, 1800, 95],
  ["cordivari-arianna-tandem-element", 56, 1830, 71],
];

it.each(MODELS)(
  "il GLB %s è un solo elemento con ingombro di catalogo",
  async (name, widthMm, heightMm, depthMm) => {
    const data = readFileSync(`public/models/hvac/${name}.glb`);
    const loader = new GLTFLoader();
    const model = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const meshes: Mesh[] = [];
    model.scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(1);
    const box = new Box3().setFromObject(model.scene);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    expect(size.x * 1000).toBeCloseTo(widthMm, 1);
    expect(size.y * 1000).toBeCloseTo(heightMm, 1);
    expect(size.z * 1000).toBeCloseTo(depthMm, 1);
    expect(center.x * 1000).toBeCloseTo(0, 0);
    expect(center.y).toBeCloseTo(0, 3);
    expect(center.z).toBeCloseTo(0, 3);
  },
);

async function worldPositions(name: string) {
  const data = readFileSync(`public/models/hvac/${name}.glb`);
  const loader = new GLTFLoader();
  const model = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  model.scene.updateMatrixWorld(true);
  const points: Vector3[] = [];
  model.scene.traverse((object) => {
    if (object instanceof Mesh) {
      const position = object.geometry.getAttribute("position");
      const point = new Vector3();
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld);
        points.push(point.clone());
      }
    }
  });
  return points;
}

// Keira Tandem: una lama sola. Stessa bbox delle due lame sovrapposte, ma
// 396 vertici invece di 468 e nessuna faccia interna di overlap.
it("cordivari-keira-tandem-element è una lama unica 10×85", async () => {
  const points = await worldPositions("cordivari-keira-tandem-element");
  expect(points).toHaveLength(396);
});

// Tamara singola: barre tonde posteriori alle due estremità. I vertici delle
// barre stanno oltre il retro del tubo ovale (z < −12,5 mm lato posteriore)
// a |y| oltre 880 mm, dove il solo ovale (profondità 25) non arriva.
it("cordivari-tamara-element ha le barre posteriori oltre il retro dei tubi", async () => {
  const points = await worldPositions("cordivari-tamara-element");
  for (const sign of [1, -1]) {
    const barVerts = points.filter(
      (point) => point.y * sign > 0.88 && point.z < -0.0125,
    );
    expect(
      barVerts.length,
      `estremità ${sign > 0 ? "superiore" : "inferiore"}`,
    ).toBeGreaterThanOrEqual(40);
  }
});
