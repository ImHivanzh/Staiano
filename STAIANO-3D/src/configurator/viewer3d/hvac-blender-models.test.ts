import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Raycaster, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { grilleHinge, grilleOpens } from "./EcoclimaGrille";

it.each([
  "ebl",
  "egf",
  "egf-push",
  "innova-sli-core",
  "innova-sli-panel",
  "innova-osmo-sl",
  "olimpia-bi2-air",
  "olimpia-bi2-smart",
  "plenum-3-stacchi",
])(
  "loads the editable Blender export %s without unrelated scene objects",
  async (name) => {
    // GLB per-inviluppo: i modelli Innova/Olimpia esistono solo con suffisso
    // dimensionale (nessun `${name}-realistic.glb` generico); una taglia di
    // riferimento per famiglia, come i file Aermec/Gree già in lista.
    const envelope: Record<string, string> = {
      "innova-sli-core": "innova-sli-core-realistic-1125x576",
      "innova-sli-panel": "innova-sli-panel-realistic-1172x754",
      "innova-osmo-sl": "innova-osmo-sl-realistic-1080",
      "olimpia-bi2-air": "olimpia-bi2-air-realistic-1095-599-150",
      "olimpia-bi2-smart": "olimpia-bi2-smart-realistic-1159-579-150",
    };
    const data = readFileSync(
      `public/models/hvac/${envelope[name] ?? `${name}-realistic`}.glb`,
    );
    // Geometry tests run in Node; validate embedded filter images separately below.
    const loader = new GLTFLoader().register(() => ({
      name: "geometry-test",
      loadTexture: async () => new Texture(),
    }));
    const model = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const meshes: Mesh[] = [];
    model.scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(meshes.length).toBeGreaterThan(1);
    expect(meshes.some((object) => object.name.startsWith("Preview"))).toBe(
      false,
    );
    const size = new Box3().setFromObject(model.scene).getSize(new Vector3());
    expect(
      [size.x, size.y, size.z].every(
        (dimension) => dimension > 0 && Number.isFinite(dimension),
      ),
    ).toBe(true);
    if (name === "egf-push") {
      expect(
        model.scene.children.filter((object) =>
          /^Cornice_mobile/.test(object.name),
        ),
      ).toHaveLength(4);
      expect(
        model.scene.children.filter((object) =>
          /^Cornice_fissa/.test(object.name),
        ),
      ).toHaveLength(4);
      expect(
        model.scene.children.some((object) =>
          /^Pannello_forato/.test(object.name),
        ),
      ).toBe(true);
      expect(
        model.scene.children.some((object) => /^Filtro/.test(object.name)),
      ).toBe(true);
      const panel = model.scene.children.find((object) =>
        /^Pannello_forato/.test(object.name),
      )!;
      const before = panel.getWorldPosition(new Vector3());
      const hinge = grilleHinge(model.scene)!;
      expect(hinge.position.y).toBeCloseTo(0.174);
      expect(hinge.position.z).toBeCloseTo(0.023);
      expect(
        panel.getWorldPosition(new Vector3()).distanceTo(before),
      ).toBeLessThan(1e-6);
      const fixed = model.scene.children.filter((object) =>
        /^Cornice_fissa/.test(object.name),
      );
      const moving = hinge.children.filter((object) =>
        /^Cornice_mobile/.test(object.name),
      );
      for (let step = 0; step <= 66; step++) {
        hinge.rotation.x = (-step * 1.15) / 66;
        model.scene.updateMatrixWorld(true);
        for (const frame of moving)
          for (const surround of fixed) {
            expect(
              new Box3()
                .setFromObject(frame)
                .intersectsBox(new Box3().setFromObject(surround)),
              `Frame contact at opening step ${step}`,
            ).toBe(false);
          }
      }
      hinge.rotation.x = -1;
      const after = panel.getWorldPosition(new Vector3());
      expect(after.distanceTo(before)).toBeGreaterThan(0.1);
      expect(after.z).toBeGreaterThan(before.z);
      expect(
        model.scene.children.some((object) => /^Filtro/.test(object.name)),
      ).toBe(true);
    }
    if (name === "plenum-3-stacchi") {
      const collars = meshes.filter((object) =>
        object.name.startsWith("Stacco_aperto"),
      );
      const face = meshes.find((object) =>
        object.name.startsWith("Pannello_forato"),
      )!;
      expect(collars).toHaveLength(3);
      model.scene.updateMatrixWorld(true);
      for (const x of [-0.24, 0, 0.24]) {
        const ray = new Raycaster(
          new Vector3(x, 0, 0.5),
          new Vector3(0, 0, -1),
        );
        expect(ray.intersectObject(face)).toHaveLength(0);
        for (const collar of collars)
          expect(ray.intersectObject(collar)).toHaveLength(0);
      }
    }
  },
);

it("opens the grille only for PUSH closures", () => {
  expect(grilleOpens({ family: "EGF-PUSH" })).toBe(true);
  expect(grilleOpens({ family: "EGFR-PUSH" })).toBe(true);
  expect(grilleOpens({ family: "EGQ-PUSH" })).toBe(true);
  expect(grilleOpens({ family: "EGQR-PUSH" })).toBe(true);
  expect(
    grilleOpens({ family: "EGA6", style: "Chiusura PUSH (a richiesta)" }),
  ).toBe(true);
  expect(grilleOpens({ family: "EGA6", style: "chiusura push" })).toBe(true);
  expect(grilleOpens({ family: "EGA6", style: "" })).toBe(false);
  expect(grilleOpens({ family: "EGA6" })).toBe(false);
  expect(grilleOpens({ family: "EGF" })).toBe(false);
  expect(grilleOpens({ family: "EGQ" })).toBe(false);
  expect(grilleOpens({ family: "EBL" })).toBe(false);
});

it.each([
  "egq-push/ecoclima-egq-push-200x200",
  "egq-push/ecoclima-egq-push-600x300",
  "egq-push/ecoclima-egq-push-1000x600",
  "egqr-push/ecoclima-egqr-push-595x595",
])(
  "hinges the %s front on a runtime axis over the fixed return",
  async (file) => {
    const data = readFileSync(`public/models/ecoclima/${file}.glb`);
    const loader = new GLTFLoader().register(() => ({
      name: "geometry-test",
      loadTexture: async () => new Texture(),
    }));
    const model = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const scene = model.scene;
    scene.updateMatrixWorld(true);
    const door = scene.children.filter((object) =>
      /^(Profile_cornice|Profile_maglia)/.test(object.name),
    );
    expect(door.length).toBeGreaterThan(4);
    expect(
      scene.children.some((object) => /^Profile_ritorno/.test(object.name)),
    ).toBe(true);
    expect(scene.children.some((object) => /^Filtro/.test(object.name))).toBe(
      true,
    );
    // Cartuccia filtro fissa dietro l'anta: telaio, rete a maglia e fermi bianchi in basso.
    const names = scene.children.map((object) => object.name);
    expect(names.filter((name) => /^Filtro_telaio/.test(name))).toHaveLength(4);
    expect(
      names.filter((name) => /^Filtro_rete/.test(name)).length,
    ).toBeGreaterThan(10);
    expect(names.filter((name) => /^Filtro_fermo/.test(name))).toHaveLength(2);
    // La flangia esterna resta fissa a parete: fuori dal pattern dell'anta.
    expect(names.some((name) => /^Cornice_fissa/.test(name))).toBe(true);
    // Il materassino ha UV e texture tessuto incorporata, materiale mai ritinto (non Profile*).
    const gltfJson = JSON.parse(
      data.toString("utf8", 20, 20 + data.readUInt32LE(12)),
    );
    const media = gltfJson.nodes.find((node: { name: string }) =>
      /^Filtro(\.|$)/.test(node.name),
    );
    const primitive = gltfJson.meshes[media.mesh].primitives[0];
    expect(primitive.attributes.TEXCOORD_0).toBeDefined();
    const mediaMaterial = gltfJson.materials[primitive.material];
    expect(mediaMaterial.name.startsWith("Profile")).toBe(false);
    const texture = mediaMaterial.pbrMetallicRoughness.baseColorTexture;
    expect(texture).toBeDefined();
    const image = gltfJson.images[gltfJson.textures[texture.index].source];
    expect(gltfJson.bufferViews[image.bufferView].byteLength).toBeGreaterThan(
      1000,
    );
    const closed = new Box3();
    for (const piece of door) closed.expandByObject(piece);
    const before = door.map((piece) => piece.getWorldPosition(new Vector3()));

    const hinge = grilleHinge(scene)!;
    expect(hinge.name).toBe("Asse_botola");
    expect(hinge.position.y).toBeCloseTo(closed.max.y);
    expect(
      Math.max(
        ...door.map((piece, index) =>
          piece.getWorldPosition(new Vector3()).distanceTo(before[index]),
        ),
      ),
    ).toBeLessThan(1e-6);

    hinge.rotation.x = -1.15;
    scene.updateMatrixWorld(true);
    const opened = new Box3();
    for (const piece of door) opened.expandByObject(piece);
    expect(opened.getCenter(new Vector3()).z).toBeGreaterThan(
      closed.getCenter(new Vector3()).z,
    );
    // Cornice dell'anta tra i figli della cerniera; materiali di TUTTA la cartuccia mai Profile*.
    expect(
      hinge.children.some((piece) => /^Profile_cornice_porta/.test(piece.name)),
    ).toBe(true);
    const filterMeshes: Mesh[] = [];
    scene.traverse((object) => {
      if (object instanceof Mesh && object.name.startsWith("Filtro")) filterMeshes.push(object);
    });
    expect(filterMeshes.length).toBeGreaterThan(0);
    for (const mesh of filterMeshes) {
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      expect(material?.name ?? "", mesh.name).not.toMatch(/^Profile/);
    }
    // Sweep di apertura (pattern egf-push): nessun pezzo dell'anta penetra cornice fissa o cartuccia.
    // Le box fisse sono ristrette di 0,2 mm per lato: a anta chiusa c'e' contatto nominale sui piani.
    const fixedBoxes = scene.children
      .filter((object) => /^(Cornice_fissa|Filtro|Profile_ritorno)/.test(object.name))
      .map((object) => {
        const box = new Box3().setFromObject(object);
        return {
          name: object.name,
          box: new Box3(box.min.clone().addScalar(2e-4), box.max.clone().subScalar(2e-4)),
        };
      });
    for (let step = 0; step <= 66; step++) {
      hinge.rotation.x = (-step * 1.15) / 66;
      scene.updateMatrixWorld(true);
      for (const piece of hinge.children)
        for (const fixed of fixedBoxes)
          expect(
            new Box3().setFromObject(piece).intersectsBox(fixed.box),
            `${piece.name} vs ${fixed.name} at step ${step}`,
          ).toBe(false);
    }
    // Il corpo di ritorno resta fermo: non entra nell'anta.
    expect(
      hinge.children.some((piece) => /^Profile_ritorno/.test(piece.name)),
    ).toBe(false);
    // Con l'anta aperta cartuccia e flangia fissa restano fuori dalla cerniera.
    expect(
      hinge.children.some((piece) => /^Filtro/.test(piece.name)),
    ).toBe(false);
    expect(
      hinge.children.some((piece) => /^Cornice_fissa/.test(piece.name)),
    ).toBe(false);
    expect(
      scene.children.some((object) => /^Filtro_telaio/.test(object.name)),
    ).toBe(true);
  },
);

it.each([
  "ega6/ecoclima-ega6-1000x600",
  "ega6/ecoclima-ega6-600x400",
])(
  "hinges the per-variant %s slat door on a runtime axis, cartridge and fixed frame stay put",
  async (file) => {
    const data = readFileSync(`public/models/ecoclima/${file}.glb`);
    const loader = new GLTFLoader().register(() => ({
      name: "geometry-test",
      loadTexture: async () => new Texture(),
    }));
    const model = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const scene = model.scene;
    scene.updateMatrixWorld(true);
    const heightMm = Number(/x(\d+)$/.exec(file)![1]);
    const door = scene.children.filter((object) =>
      /^(Profile_cornice|Profile_lamella)/.test(object.name),
    );
    expect(door.filter((o) => /^Profile_lamella/.test(o.name)).length).toBe(
      Math.max(1, Math.floor((heightMm - 36) / 25)),
    );
    expect(door.some((o) => /^Profile_cornice_porta/.test(o.name))).toBe(true);
    // Flangia esterna fissa e cartuccia filtro fuori dall'anta.
    expect(scene.children.some((o) => /^Cornice_fissa/.test(o.name))).toBe(true);
    expect(scene.children.some((o) => /^Filtro_telaio/.test(o.name))).toBe(true);
    expect(door.some((o) => /^Cornice_fissa/.test(o.name))).toBe(false);
    const closed = new Box3();
    for (const piece of door) closed.expandByObject(piece);
    const before = door.map((piece) => piece.getWorldPosition(new Vector3()));

    const hinge = grilleHinge(scene)!;
    expect(hinge.name).toBe("Asse_botola");
    expect(hinge.position.y).toBeCloseTo(closed.max.y);
    expect(
      Math.max(
        ...door.map((piece, index) =>
          piece.getWorldPosition(new Vector3()).distanceTo(before[index]),
        ),
      ),
    ).toBeLessThan(1e-6);
    expect(
      hinge.children.some((piece) => /^Profile_lamella/.test(piece.name)),
    ).toBe(true);
    expect(hinge.children.some((piece) => /^Filtro/.test(piece.name))).toBe(false);
    expect(hinge.children.some((piece) => /^Cornice_fissa/.test(piece.name))).toBe(false);
    expect(hinge.children.some((piece) => /^Profile_ritorno/.test(piece.name))).toBe(false);

    // Sweep di apertura (pattern EGQ-PUSH): nessun pezzo dell'anta penetra
    // cornice fissa, cartuccia o ritorno. Box fisse ristrette di 0,2 mm: a
    // anta chiusa c'e' contatto nominale sui piani.
    const fixedBoxes = scene.children
      .filter((object) => /^(Cornice_fissa|Filtro|Profile_ritorno|Interno)/.test(object.name))
      .map((object) => {
        const box = new Box3().setFromObject(object);
        return {
          name: object.name,
          box: new Box3(box.min.clone().addScalar(2e-4), box.max.clone().subScalar(2e-4)),
        };
      });
    for (let step = 0; step <= 66; step++) {
      hinge.rotation.x = (-step * 1.15) / 66;
      scene.updateMatrixWorld(true);
      for (const piece of hinge.children)
        for (const fixed of fixedBoxes)
          expect(
            new Box3().setFromObject(piece).intersectsBox(fixed.box),
            `${piece.name} vs ${fixed.name} at step ${step}`,
          ).toBe(false);
    }
    hinge.rotation.x = -1.15;
    scene.updateMatrixWorld(true);
    const opened = new Box3();
    for (const piece of hinge.children) opened.expandByObject(piece);
    expect(opened.getCenter(new Vector3()).z).toBeGreaterThan(
      closed.getCenter(new Vector3()).z,
    );
  },
);

it.each(["egf-push"])(
  "exports a framed, textured filter cartridge in %s",
  (name) => {
    const data = readFileSync(`public/models/hvac/${name}-realistic.glb`);
    const gltf = JSON.parse(
      data.toString("utf8", 20, 20 + data.readUInt32LE(12)),
    );
    expect(
      gltf.nodes.filter((node: { name: string }) =>
        /^Filtro_telaio/.test(node.name),
      ),
    ).toHaveLength(4);
    expect(
      gltf.nodes.filter((node: { name: string }) =>
        /^Filtro_rete/.test(node.name),
      ),
    ).toHaveLength(40);
    const media = gltf.nodes.find((node: { name: string }) =>
      /^Filtro(\.|$)/.test(node.name),
    );
    const primitive = gltf.meshes[media.mesh].primitives[0];
    expect(primitive.attributes.TEXCOORD_0).toBeDefined();
    const texture =
      gltf.materials[primitive.material].pbrMetallicRoughness.baseColorTexture;
    const image = gltf.images[gltf.textures[texture.index].source];
    expect(gltf.bufferViews[image.bufferView].byteLength).toBeGreaterThan(1000);
  },
);

it("grilleHinge returns null instead of throwing when no door matches", () => {
  expect(grilleHinge(new Mesh())).toBeNull();
});

it.each([
  "ega6/ecoclima-ega6-200x200",
  "egq-push/ecoclima-egq-push-200x200",
])(
  "hinges the small %s variant without throwing",
  async (file) => {
    const data = readFileSync(`public/models/ecoclima/${file}.glb`);
    const loader = new GLTFLoader().register(() => ({
      name: "geometry-test",
      loadTexture: async () => new Texture(),
    }));
    const model = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const holder: { hinge?: ReturnType<typeof grilleHinge> } = {};
    expect(() => {
      holder.hinge = grilleHinge(model.scene);
    }).not.toThrow();
    expect(holder.hinge).not.toBeUndefined();
    expect(holder.hinge === null || holder.hinge?.name === "Asse_botola").toBe(
      true,
    );
  },
);
