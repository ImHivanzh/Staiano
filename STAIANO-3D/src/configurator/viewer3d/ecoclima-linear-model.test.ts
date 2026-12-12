import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Material, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

it.each(["edls", "edfl"])(
  "loads the %s Blender models with the requested number of slots",
  async (family) => {
    for (let count = 1; count <= 6; count++) {
      const data = readFileSync(
        `public/models/ecoclima/${family}-${count}.glb`,
      );
      const model = await new GLTFLoader().parseAsync(
        data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
        "",
      );
      const meshes: Mesh[] = [];
      model.scene.traverse((object) => {
        if (object instanceof Mesh) meshes.push(object);
      });
      expect(
        meshes.filter((mesh) => mesh.name.startsWith("Deflector")),
      ).toHaveLength(count);
      const names = meshes.map((mesh) => (mesh.material as Material).name);
      expect(
        names.some((name) =>
          name.startsWith(family === "edls" ? "Gypsum" : "Profile"),
        ),
      ).toBe(true);
      const size = new Box3().setFromObject(model.scene).getSize(new Vector3());
      expect(size.x).toBeCloseTo(1);
      expect(size.y).toBeCloseTo(
        (family === "edls" ? 0.06 : 0.07) + (count - 1) * 0.04,
      );
      expect(size.z).toBeCloseTo(0.053);
    }
  },
);

it.each([20, 30])(
  "keeps the EDLS %i mm openings distinct within the catalog face width",
  async (slotMm) => {
    for (let count = 1; count <= 3; count++) {
      const data = readFileSync(
        `public/models/ecoclima/edls-${slotMm}-${count}.glb`,
      );
      const model = await new GLTFLoader().parseAsync(
        data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
        "",
      );
      const mesh: Mesh[] = [];
      model.scene.traverse((object) => {
        if (object instanceof Mesh) mesh.push(object);
      });
      const walls = mesh.filter((object) =>
        object.name.startsWith("Profile_wall"),
      );
      expect(walls).toHaveLength(count * 2);
      const centers = walls
        .map(
          (wall) => new Box3().setFromObject(wall).getCenter(new Vector3()).y,
        )
        .sort((a, b) => a - b);
      // Pareti interne spesse 2 mm (Profile_wall: y ±0.001): i centri distano
      // luce+2 mm e la luce libera tra le facce è quella di catalogo, esatta
      // (20-1: centri ±11 mm → luce 22−2=20 mm; 30-1: ±16 mm → 32−2=30 mm;
      // pitch tra slot 40/50 mm: es. 20-2 centri slot a −20/0/+20 mm).
      for (let i = 0; i < count; i++)
        expect(centers[i * 2 + 1] - centers[i * 2]).toBeCloseTo(
          slotMm / 1000 + 0.002,
          4,
        );
      const face = new Box3().setFromObject(model.scene).getSize(new Vector3());
      // Faccia reale misurata dai vertici: vecchia formula +20 mm su tutte le
      // varianti (20-1: 80 vs 60 mm, 30-3: 190 vs 170 mm). Deriva da luce
      // esatta: span pareti = Σ(luce+4 mm pareti) + Σ web 16 mm (pitch−luce−4),
      // più 56 mm di flange esterne (2×28): chiusa in 0.06+Σluci+Σweb20.
      expect(face.y).toBeCloseTo(
        0.06 + (count * slotMm) / 1000 + (count - 1) * 0.02,
        4,
      );
    }
  },
);

it("loads the detailed EDFL frame with one vane per opening", async () => {
  for (let count = 1; count <= 6; count++) {
    const data = readFileSync(
      `public/models/ecoclima/edfl-realistic-${count}.glb`,
    );
    const model = await new GLTFLoader().parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const meshes: Mesh[] = [];
    model.scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(
      meshes.filter((mesh) => mesh.name.startsWith("Deflector")),
    ).toHaveLength(count);
    expect(
      new Box3().setFromObject(model.scene).getSize(new Vector3()).y,
    ).toBeCloseTo(0.07 + (count - 1) * 0.04, 4);
  }
});
