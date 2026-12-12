import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import models from "../../../public/models/splits/manifest.json";
import cassettes from "../../../public/models/cassettes/manifest.json";
import { splitCatalog } from "@/domain/catalogs/splits";
import { vrvCatalog } from "@/domain/catalogs/vrv";
import { cassetteModelUrl, splitWallModelUrl } from "@/domain/catalogs/split-models";

// Every wall-mounted catalogue unit (split + VRV, incl. VRV 5 FXAA-A) must resolve an
// exact-envelope GLB; unknown families / off-envelope dimensions stay on the sketch.
const wallUnits = [
  ...splitCatalog.indoorUnits.filter((unit) => unit.mounting === "wall"),
  ...vrvCatalog.indoorUnits,
];

it("covers every current wall unit, VRV FXAA-A included, with its exact envelope model", () => {
  for (const unit of wallUnits) {
    const url = splitWallModelUrl(
      unit.family,
      unit.widthMm,
      unit.heightMm,
      unit.depthMm,
    );
    expect(url, unit.model).not.toBeNull();
    expect(existsSync(`public${url}`), unit.model).toBe(true);
    expect(
      models.some(
        (model) =>
          model.family === unit.family &&
          model.dimensionsMm[0] === unit.widthMm &&
          model.dimensionsMm[1] === unit.heightMm &&
          model.dimensionsMm[2] === unit.depthMm,
      ),
      unit.model,
    ).toBe(true);
  }
  expect(splitWallModelUrl("Round Cassette", 570, 214, 570)).toBeNull();
  expect(splitWallModelUrl("Unknown", 800, 300, 200)).toBeNull();
  expect(splitWallModelUrl("MSZ-EF")).toBeNull(); // no dimensions: no stretch onto a size
});

it("gate: a 1 mm change on any axis drops the unit to the sketch renderer", () => {
  // VRV 5 FXAA-A 1050x290x269 was stretched x1.32 from the 795 mm reference before per-envelope models.
  expect(splitWallModelUrl("VRV 5 FXAA-A", 1050, 290, 269)).not.toBeNull();
  expect(splitWallModelUrl("VRV 5 FXAA-A", 1051, 290, 269)).toBeNull();
  expect(splitWallModelUrl("VRV 5 FXAA-A", 1050, 291, 269)).toBeNull();
  expect(splitWallModelUrl("VRV 5 FXAA-A", 1050, 290, 270)).toBeNull();
  expect(splitWallModelUrl("MSZ-EF", 885, 299, 195)).not.toBeNull();
  expect(splitWallModelUrl("MSZ-EF", 886, 299, 195)).toBeNull();
});

it.each(models)(
  "loads the editable $family reconstruction with its closed vane and reference photo",
  async (model) => {
    const bytes = readFileSync(`public${model.url}`);
    const gltf = await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      "",
    );
    const meshes: Mesh[] = [];
    gltf.scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(meshes.some((mesh) => /^Deflettore_chiuso/.test(mesh.name))).toBe(
      true,
    );
    expect(meshes.some((mesh) => /^Pannello_frontale/.test(mesh.name))).toBe(
      true,
    );
    expect(gltf.cameras).toHaveLength(0);
    expect(existsSync(`public${model.photo}`)).toBe(true);
    // Bbox per envelope vs catalogue dimensions of the representative variant:
    // ±1 mm on width/height, ±2 mm on depth (logo/chrome-profile protrusions of 1.2-1.4 mm).
    const size = new Box3().setFromObject(gltf.scene).getSize(new Vector3());
    const tolerances = [0.001, 0.001, 0.002];
    for (const [index, value] of [size.x, size.y, size.z].entries()) {
      expect(
        Math.abs(value - model.dimensionsMm[index] / 1000),
        `${model.family} ${model.dimensionsMm.join("x")}`,
      ).toBeLessThanOrEqual(tolerances[index]);
    }
    // The manifest entry must be a real catalogue variant of this family.
    expect(
      wallUnits.some(
        (unit) =>
          unit.family === model.family &&
          unit.model === model.referenceModel &&
          unit.widthMm === model.dimensionsMm[0] &&
          unit.heightMm === model.dimensionsMm[1] &&
          unit.depthMm === model.dimensionsMm[2],
      ),
      `${model.family} ${model.referenceModel}`,
    ).toBe(true);
  },
);

it.each(cassettes)(
  "loads the $family cassette reconstruction with openings, louvres and the saved envelope",
  async (model) => {
    const bytes = readFileSync(`public${model.url}`);
    const gltf = await new GLTFLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      "",
    );
    const names: string[] = [];
    gltf.scene.traverse((object) => {
      if (object instanceof Mesh) names.push(object.name);
    });
    expect(names.some((name) => /^Rete_griglia|^Lamella_ripresa/.test(name))).toBe(true);
    expect(names.some((name) => /^Anello_mandata|^Deflettore_aria/.test(name))).toBe(true);
    expect(existsSync(`public${model.photo}`)).toBe(true);
    const size = new Box3().setFromObject(gltf.scene).getSize(new Vector3());
    for (const [index, value] of [size.x, size.y, size.z].entries()) {
      expect(Math.abs(value - model.dimensionsMm[index] / 1000), model.family).toBeLessThan(0.004);
    }
  },
);

it("matches every ceiling family and only those", () => {
  for (const unit of splitCatalog.indoorUnits.filter((u) => u.mounting === "ceiling")) {
    const url = cassetteModelUrl(unit.family);
    expect(url, unit.model).not.toBeNull();
    expect(existsSync(`public${url}`), unit.model).toBe(true);
  }
  expect(cassetteModelUrl("Emura")).toBeNull();
});
