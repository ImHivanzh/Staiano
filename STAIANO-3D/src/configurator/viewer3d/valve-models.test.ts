import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Vector3, type Material } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Valvola Caleffi 338 a squadra e detentore 342 normalizzati da
 * scripts/blender/valve-caleffi.py (famiglie Revit ufficiali convertite via
 * innerscene rvt-to-glb, scala corretta /4). Cornice locale attesa:
 * origine sulla faccia di attacco lato radiatore, +X verso l'esterno,
 * +Y in alto (testa/cappuccio), +Z fronte. Misure mm da depliant 01009/16
 * (338402: C 53,5 D 20,5 E 51,5; 342402: C 53,5 D 21,5 E 39): il modello di
 * famiglia e' proporzionalmente piu' alto (cantilever valvola 42 mm sotto
 * asse contro D 20,5 di scheda) ma gli ingombri sono quelli attesi.
 */
const MODELS = [
  {
    name: "valve-angled",
    sizeMm: [58.9, 74.5, 43.5] as const,
    minYMm: -41.9,
    nodes: ["valve-cap", "valve-body-grey", "valve-body-brass"],
  },
  {
    name: "lockshield-angled",
    sizeMm: [40.7, 66.3, 28.4] as const,
    minYMm: -34.3,
    nodes: ["lockshield-cap", "lockshield-body-brass"],
  },
];

async function load(name: string) {
  const data = readFileSync(`public/models/hvac/${name}.glb`);
  const loader = new GLTFLoader();
  return loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
}

it.each(MODELS)(
  "il GLB $name ha ingombro atteso, origine sull'attacco e nodi corpo/cappuccio",
  async ({ name, sizeMm, minYMm, nodes }) => {
    const model = await load(name);
    const meshes: Mesh[] = [];
    const names: string[] = [];
    model.scene.traverse((object) => {
      names.push(object.name);
      if (object instanceof Mesh) meshes.push(object);
    });
    for (const node of nodes) expect(names).toContain(node);
    const materials = new Set(
      meshes.map((m) => (m.material as Material).name),
    );
    expect(materials).toEqual(new Set(["body", "cap"]));
    const box = new Box3().setFromObject(model.scene);
    const size = box.getSize(new Vector3()).multiplyScalar(1000);
    const min = box.min.clone().multiplyScalar(1000);
    sizeMm.forEach((expected, i) => {
      expect(Math.abs(size.getComponent(i) - expected)).toBeLessThanOrEqual(1);
    });
    // Origine sul centro della faccia di attacco: faccia a x=0, attacco in asse.
    expect(Math.abs(min.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(min.y - minYMm)).toBeLessThanOrEqual(1);
  },
);
