import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Elementi di scripts/blender/cordivari-living.py: il viewer li ripete al passo di catalogo.
 * Il GLB deve contenere un solo elemento, centrato, con lunghezza di riferimento 1800 mm.
 */
const MODELS: [name: string, pitchMm: number, depthMm: number][] = [
  ["cordivari-alice18-element", 25, 55],
  ["cordivari-alice18-tandem-element", 25, 85],
  ["cordivari-alice22-element", 30, 55],
  ["cordivari-alice22-tandem-element", 30, 85],
  ["cordivari-alice25-element", 37, 65],
  ["cordivari-alice25-tandem-element", 37, 95],
  ["cordivari-karin-element", 25, 55],
  ["cordivari-karin-tandem-element", 25, 85],
  ["cordivari-keira-element", 30, 55],
  ["cordivari-keira-tandem-element", 30, 85],
  ["cordivari-doriana-element", 36, 40],
  ["cordivari-tamara-element", 60, 30],
  ["cordivari-rosy70-element", 76, 55],
  ["cordivari-rosy70-tandem-element", 76, 85],
  ["cordivari-rosy-max-element", 56, 85],
];

it.each(MODELS)(
  "il GLB %s è un solo elemento con ingombro di catalogo",
  async (name, pitchMm, depthMm) => {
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
    // Il collettore è lungo quanto il passo meno 0,4 mm di gioco; la seconda fila
    // di Keira Tandem è sfalsata di mezzo passo e sporge di 5,2 mm dal collettore.
    expect(size.x * 1000).toBeCloseTo(
      name === "cordivari-keira-tandem-element" ? 34.8 : pitchMm - 0.4,
      1,
    );
    expect(size.y * 1000).toBeCloseTo(1800, 1);
    expect(size.z * 1000).toBeCloseTo(depthMm, 1);
    expect(center.x * 1000).toBeCloseTo(
      name === "cordivari-keira-tandem-element" ? 2.6 : 0,
      0,
    );
    expect(center.y).toBeCloseTo(0, 3);
    expect(center.z).toBeCloseTo(0, 3);
  },
);
