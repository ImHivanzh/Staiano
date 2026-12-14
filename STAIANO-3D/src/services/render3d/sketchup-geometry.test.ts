import { expect, it } from "vitest";
import * as THREE from "three";
import {
  sketchupMeshes,
  sketchupTag,
  weightedAverageRgba,
  type SketchupExportStats,
} from "./sketchup-geometry";
import { sketchupModelSchema } from "@/services/export/sketchup-schema";

it("exports real mesh transforms, grouped materials and every instance with metric Z-up coordinates", () => {
  const root = new THREE.Group();
  root.position.set(10, 0, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const instance = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: "#365aa8" }),
    2,
  );
  instance.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 2, 3));
  instance.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 4, 6));
  root.add(instance);
  const hidden = new THREE.Mesh(geometry, instance.material);
  hidden.visible = false;
  root.add(hidden);
  const device = new THREE.Group();
  device.name = "Ventilconvettore";
  device.userData.sketchupGroup = true;
  const extraMaterial = new THREE.MeshBasicMaterial({ color: "#cc5522" });
  device.add(
    new THREE.Mesh(geometry, instance.material),
    new THREE.Mesh(geometry, extraMaterial),
  );
  root.add(device);
  const result = sketchupMeshes(root);
  expect(result).toHaveLength(4);
  expect(result[0].vertices.slice(0, 3)).toEqual([10, -3, 2]);
  expect(result[1].vertices.slice(0, 3)).toEqual([15, -6, 4]);
  expect(result[0].color).toEqual([54, 90, 168, 255]);
  expect(result[2].name).toBe("Ventilconvettore");
  expect(result[2].groupId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  expect(result[2].groupId).toBe(result[3].groupId);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
  (instance.material as THREE.Material).dispose();
  extraMaterial.dispose();
});

it("skips wireframe placeholders and decal plates, consolidates instanced parts", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const wire = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: "#b45309", wireframe: true }),
  );
  root.add(wire);
  const decal = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
  );
  decal.userData.skipExport = true;
  root.add(decal);
  const device = new THREE.Group();
  device.name = "Canal_mandata_1";
  device.userData.sketchupGroup = true;
  const named = new THREE.MeshStandardMaterial({ color: "#c6cbcc" });
  named.name = "Zincato";
  const fins = new THREE.InstancedMesh(geometry, named, 3);
  for (let i = 0; i < 3; i++)
    fins.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 2, 0, 0));
  device.add(fins);
  root.add(device);
  const stats: SketchupExportStats = {
    skippedWireframe: 0,
    skippedDecals: 0,
    mergedMeshes: 0,
  };
  const result = sketchupMeshes(root, stats);
  expect(result).toHaveLength(1);
  expect(result[0].vertices).toHaveLength(27);
  expect(result[0].materialName).toBe("Zincato");
  expect(result[0].tag).toBe("HVAC-Mandata");
  expect(stats).toEqual({
    skippedWireframe: 1,
    skippedDecals: 1,
    mergedMeshes: 2,
  });
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("keep seleziona solo il gruppo con sketchupId atteso; senza match ritorna []", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const material = new THREE.MeshStandardMaterial({ color: "#365aa8" });
  const mk = (name: string, id: string) => {
    const g = new THREE.Group();
    g.name = name;
    g.userData = { sketchupGroup: true, sketchupId: id };
    g.add(new THREE.Mesh(geometry, material));
    root.add(g);
    return g;
  };
  const a = mk("Radiatore_A_1", "id-a");
  mk("Bocchetta_B_1", "id-b");
  const onlyA = sketchupMeshes(root, undefined, (_m, ud) => ud.sketchupId === "id-a");
  expect(onlyA.length).toBeGreaterThan(0);
  expect(onlyA.every((m) => m.name === "Radiatore_A_1")).toBe(true);
  expect(new Set(onlyA.map((m) => m.groupId))).toEqual(new Set([a.uuid]));
  expect(onlyA.every((m) => m.tag === "Apparecchi")).toBe(true);
  expect(sketchupMeshes(root, undefined, (_m, ud) => ud.sketchupId === "-assente")).toEqual([]);
  geometry.dispose();
  material.dispose();
});

it("radiatore: accessori in gruppo SKP separato <device>_Accessori, keep invariato", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: "#365aa8" });
  const otherMaterial = new THREE.MeshBasicMaterial({ color: "#cc5522" });
  const device = new THREE.Group();
  device.name = "Radiatore_Salone_1";
  device.userData = { sketchupGroup: true, sketchupId: "rad-1" };
  device.add(new THREE.Mesh(geometry, bodyMaterial));
  const accessory = new THREE.Group();
  accessory.userData = { sketchupAccessory: true };
  // Stesso materiale del corpo: non devono fondersi (merge per groupId).
  accessory.add(new THREE.Mesh(geometry, bodyMaterial));
  accessory.add(new THREE.Mesh(geometry, otherMaterial));
  device.add(accessory);
  root.add(device);
  const plain = new THREE.Group();
  plain.name = "Ventilconvettore_X_1";
  plain.userData = { sketchupGroup: true, sketchupId: "dev-2" };
  plain.add(new THREE.Mesh(geometry, bodyMaterial));
  root.add(plain);

  const result = sketchupMeshes(root);
  expect(result).toHaveLength(4);
  const [body, acc1, acc2, other] = result;
  expect(body.name).toBe("Radiatore_Salone_1");
  expect(body.groupId).toBe(device.uuid);
  expect(body.vertices).toHaveLength(9);
  for (const acc of [acc1, acc2]) {
    expect(acc.name).toBe("Radiatore_Salone_1_Accessori");
    expect(acc.groupId).toBe(accessory.uuid);
    expect(acc.groupId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(acc.groupId).not.toBe(body.groupId);
    expect(acc.tag).toBe("Apparecchi");
    expect(acc.vertices).toHaveLength(9);
  }
  expect(new Set([acc1.groupId, acc2.groupId]).size).toBe(1);
  expect(body.tag).toBe("Apparecchi");
  // Device senza accessori: invariato.
  expect(other.name).toBe("Ventilconvettore_X_1");
  expect(other.groupId).toBe(plain.uuid);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);

  // keep sul device include corpo E accessori, con due groupId distinti.
  const onlyRad = sketchupMeshes(
    root,
    undefined,
    (_m, ud) => ud.sketchupId === "rad-1",
  );
  expect(onlyRad).toHaveLength(3);
  expect(new Set(onlyRad.map((m) => m.name))).toEqual(
    new Set(["Radiatore_Salone_1", "Radiatore_Salone_1_Accessori"]),
  );
  expect(new Set(onlyRad.map((m) => m.groupId))).toEqual(
    new Set([device.uuid, accessory.uuid]),
  );
  expect(onlyRad.every((m) => m.tag === "Apparecchi")).toBe(true);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: onlyRad,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
  bodyMaterial.dispose();
  otherMaterial.dispose();
});

it("media texture pesata per alpha: i semitrasparenti contano meno, alpha 0 esclusi", () => {
  const data = new Uint8ClampedArray([
    255, 0, 0, 255, // rosso pieno, peso 255
    0, 0, 255, 128, // blu mezzo, peso 128
    0, 255, 0, 0, // verde trasparente: escluso
  ]);
  // r = 255*255/(255+128) = 170; b = 255*128/(255+128) = 85
  expect(weightedAverageRgba(data)).toEqual([170, 0, 85]);
  expect(weightedAverageRgba(new Uint8ClampedArray([9, 9, 9, 0]))).toBeNull();
});

it("materialName univoco per rgba: omonimi con colore/opacità diversi rinominati", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const named = (color: string, opacity = 1) => {
    const m = new THREE.MeshStandardMaterial({ color, opacity });
    m.name = "Zincato";
    return m;
  };
  root.add(
    new THREE.Mesh(geometry, named("#111111")),
    new THREE.Mesh(geometry, named("#222222")),
    new THREE.Mesh(geometry, named("#111111")),
    new THREE.Mesh(geometry, named("#111111", 0.5)),
  );
  const result = sketchupMeshes(root);
  expect(result.map((m) => m.materialName)).toEqual([
    "Zincato",
    "Zincato-222222ff",
    "Zincato",
    "Zincato-11111180",
  ]);
  const byMaterial = new Map<string, string>();
  for (const mesh of result) {
    const rgba = mesh.color.join(",");
    if (byMaterial.has(mesh.materialName as string))
      expect(byMaterial.get(mesh.materialName as string)).toBe(rgba);
    else byMaterial.set(mesh.materialName as string, rgba);
  }
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("registro nomi materiali: un letterale uguale a un nome generato non collide", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const add = (name: string, color: string) => {
    const m = new THREE.MeshStandardMaterial({ color });
    m.name = name;
    root.add(new THREE.Mesh(geometry, m));
  };
  add("Zincato", "#111111"); // A: tiene il nome
  add("Zincato", "#222222"); // B: rinominato Zincato-222222ff
  add("Zincato-222222ff", "#333333"); // C: letterale uguale al generato di B
  add("Zincato", "#222222"); // D: stessa rgba di B -> riusa il suo nome
  const result = sketchupMeshes(root);
  expect(result.map((m) => m.materialName)).toEqual([
    "Zincato",
    "Zincato-222222ff",
    "Zincato-222222ff-333333ff",
    "Zincato-222222ff",
  ]);
  const byMaterial = new Map<string, string>();
  for (const mesh of result) {
    const rgba = mesh.color.join(",");
    if (byMaterial.has(mesh.materialName as string))
      expect(byMaterial.get(mesh.materialName as string)).toBe(rgba);
    else byMaterial.set(mesh.materialName as string, rgba);
  }
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("registro nomi: il ramo contatore -2 scatta quando anche il nome generato collide", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const add = (name: string, color: string) => {
    const m = new THREE.MeshStandardMaterial({ color });
    m.name = name;
    root.add(new THREE.Mesh(geometry, m));
  };
  add("Zincato", "#111111"); // A: tiene "Zincato"
  add("Zincato-222222ff", "#333333"); // C letterale: occupa il nome generato di B
  add("Zincato", "#222222"); // B: "Zincato" preso (A), generato preso (C) -> -2
  add("Zincato", "#222222"); // B di nuovo: riusa "-2" (stessa rgba)
  const result = sketchupMeshes(root);
  expect(result.map((m) => m.materialName)).toEqual([
    "Zincato",
    "Zincato-222222ff",
    "Zincato-222222ff-2",
    "Zincato-222222ff-2",
  ]);
  const byMaterial = new Map<string, string>();
  for (const mesh of result) {
    expect((mesh.materialName as string).length).toBeLessThanOrEqual(120);
    const rgba = mesh.color.join(",");
    if (byMaterial.has(mesh.materialName as string))
      expect(byMaterial.get(mesh.materialName as string)).toBe(rgba);
    else byMaterial.set(mesh.materialName as string, rgba);
  }
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("registro nomi: nome oltre 102 char con collisione resta entro il cap 120", () => {
  const root = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const longName = "L".repeat(130);
  const add = (color: string) => {
    const m = new THREE.MeshStandardMaterial({ color });
    m.name = longName;
    root.add(new THREE.Mesh(geometry, m));
  };
  add("#111111");
  add("#222222");
  const result = sketchupMeshes(root);
  expect(result.map((m) => m.materialName)).toEqual([
    "L".repeat(120),
    `${"L".repeat(102)}-222222ff`,
  ]);
  for (const mesh of result) {
    expect((mesh.materialName as string).length).toBeLessThanOrEqual(120);
    expect(
      sketchupModelSchema.safeParse({
        name: "Test",
        meshes: result,
        background: null,
      }).success,
    ).toBe(true);
  }
  geometry.dispose();
});

it("mesh esattamente 900000 coordinate: un chunk intero invariato, schema accetta", () => {
  const triangles = 100000; // 900.000 coordinate esatte = cap schema
  const positions = new Float32Array(triangles * 9);
  for (let i = 0; i < triangles; i++)
    positions.set([i * 0.001, 0, 0, i * 0.001 + 1, 0, 0, i * 0.001, 1, 0], i * 9);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: "#808080" }),
    ),
  );
  const result = sketchupMeshes(root);
  expect(result).toHaveLength(1);
  expect(result[0].vertices).toHaveLength(900000);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("mesh sorgente oltre 900k coordinate: spezzata in chunk entro il cap schema", () => {
  const triangles = 100001; // 900.009 coordinate > cap 900.000/mesh
  const positions = new Float32Array(triangles * 9);
  for (let i = 0; i < triangles; i++)
    positions.set([i * 0.001, 0, 0, i * 0.001 + 1, 0, 0, i * 0.001, 1, 0], i * 9);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: "#808080" }),
    ),
  );
  const result = sketchupMeshes(root);
  expect(result.length).toBeGreaterThan(1);
  for (const mesh of result) {
    expect(mesh.vertices.length).toBeLessThanOrEqual(900000);
    expect(mesh.vertices.length % 9).toBe(0);
  }
  expect(result.reduce((s, m) => s + m.vertices.length, 0)).toBe(
    triangles * 9,
  );
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: result,
      background: null,
    }).success,
  ).toBe(true);
  geometry.dispose();
});

it("derives tags from semantic group names", () => {
  expect(sketchupTag("Muro_Salone_Cucina_3")).toBe("Struttura");
  expect(sketchupTag("Pilastro_1")).toBe("Struttura");
  expect(sketchupTag("FintoPilastro_2")).toBe("Struttura");
  expect(sketchupTag("Pavimento_Camera")).toBe("Pavimenti");
  expect(sketchupTag("Controsoffitto_Camera")).toBe("Soffitti");
  expect(sketchupTag("Tetto_Camera")).toBe("Soffitti");
  expect(sketchupTag("Canal_ripresa_2")).toBe("HVAC-Ripresa");
  expect(sketchupTag("Flessibile_mandata_160_1")).toBe("HVAC-Mandata");
  expect(sketchupTag("Tubo_idraulica_1")).toBe("Idraulica");
  expect(sketchupTag("Bocchetta_EDLS_Camera_1")).toBe("Apparecchi");
});

it("rejects incomplete triangles and non-finite coordinates at the server boundary", () => {
  const mesh = {
    name: "X",
    color: [0, 0, 0, 255],
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  };
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: [mesh],
      background: null,
    }).success,
  ).toBe(true);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: [{ ...mesh, vertices: [...mesh.vertices, 0] }],
      background: null,
    }).success,
  ).toBe(false);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: [{ ...mesh, vertices: [NaN, ...mesh.vertices.slice(1)] }],
      background: null,
    }).success,
  ).toBe(false);
  expect(
    sketchupModelSchema.safeParse({
      name: "Test",
      meshes: [{ ...mesh, groupId: "arbitrary" }],
      background: null,
    }).success,
  ).toBe(false);
});
