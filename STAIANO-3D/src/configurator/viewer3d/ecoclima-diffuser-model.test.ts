import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { Box3, DoubleSide, Material, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { terminalFaceDimensions } from "@/domain/air-terminals/geometry";
import {
  ecoclimaDiffuserAnisotropy,
  ecoclimaDiffuserFamilies,
  ecoclimaDiffuserModel,
  ecoclimaDiffuserModels,
  ecoclimaDiffuserUrl,
  ecoclimaDiffuserVariantFamilies,
  ecoclimaFrontOffsetMm,
  ecoclimaGrilleFamilies,
  ecoclimaGrilleUrl,
  terminalGlbDimensionsMatch,
} from "./ecoclima-diffuser-models";
import EcoclimaTerminalBody from "./EcoclimaTerminalBody";

// EcoclimaTerminalBody usa hook (useLoader/useFrame/useThree + useMemo/useRef/useEffect):
// in Node si invoca il componente reale mockando solo gli hook, come il pattern JSX di
// fan-coil-ducted-body.test.ts (la' il componente era senza hook, qui serve il mock).
const hoisted = vi.hoisted(() => ({ gltf: null as unknown }));
vi.mock("@react-three/fiber", () => ({
  useLoader: () => hoisted.gltf,
  useThree: () => () => {},
  useFrame: () => {},
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useMemo: (fn: () => unknown) => fn(),
    useRef: (init: unknown) => ({ current: init }),
    useEffect: () => {},
  } as unknown as typeof actual;
});

async function load(path: string) {
  const data = readFileSync(path);
  const loader = new GLTFLoader();
  // perforation textures cannot be decoded without a browser; geometry is what these tests check
  loader.register(() => ({
    name: "NoTextures",
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  const model = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const meshes: Mesh[] = [];
  model.scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  const named = (prefix: string) =>
    meshes.filter((mesh) =>
      (mesh.material as Material).name.startsWith(prefix),
    );
  return {
    meshes,
    named,
    scene: model.scene,
    size: new Box3().setFromObject(model.scene).getSize(new Vector3()),
    box: new Box3().setFromObject(model.scene),
  };
}

it("maps only families that exist in the catalog, each to one model", () => {
  const codes = new Set(
    airTerminalCatalog.families.map((family) => family.familyCode),
  );
  for (const code of ecoclimaDiffuserFamilies) {
    expect(codes.has(code), code).toBe(true);
    expect(ecoclimaDiffuserModel(code), code).not.toBeNull();
  }
  expect(new Set(ecoclimaDiffuserFamilies).size).toBe(
    ecoclimaDiffuserFamilies.length,
  );
  expect(ecoclimaDiffuserModel("EDLS")).toBeNull();
});

it.each(ecoclimaDiffuserModels)(
  "loads the %s Blender model: square or round face, collar behind it",
  async (name) => {
    const { named, size } = await load(
      `public/models/ecoclima/diffusers/${name}.glb`,
    );
    expect(named("Profile").length).toBeGreaterThan(0);
    expect(size.x / size.y).toBeCloseTo(1, 1);
    // the app puts the face on +Z: the body (zinc collar, or the inner dark part of the ball nozzle) must sit behind the frame
    const body = named("Collare")[0] ?? named("Interno")[0];
    const collar = new Box3().setFromObject(body).getCenter(new Vector3());
    const face = new Box3()
      .setFromObject(named("Profile")[0])
      .getCenter(new Vector3());
    expect(collar.z).toBeLessThan(face.z);
  },
);

it("EAMV-V: the frame plane lands on the wall plane after the front shift, the hood protrudes L1", async () => {
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EAMV-V")!;
  for (const variant of family.variants) {
    const { meshes, box } = await load(`public${ecoclimaGrilleUrl("EAMV-V", variant.id)}`);
    const l1 = ecoclimaFrontOffsetMm("EAMV-V", variant.originalDimensionsMm);
    expect(l1, variant.id).toBe(variant.originalDimensionsMm?.L1);
    const cornice = new Box3();
    for (const mesh of meshes.filter((m) => m.name.startsWith("Profile_cornice")))
      cornice.expandByObject(mesh);
    // Il modello monta la punta della cappa in bounds.max.z: la cornice sta L1 dietro quel piano.
    expect(box.max.z - cornice.max.z, variant.id).toBeCloseTo(l1 / 1000, 3);
    // Shift del viewer (-box.max.z + offset): il piano cornice effettivo finisce a 0 (piano parete).
    expect(cornice.max.z - box.max.z + l1 / 1000, variant.id).toBeCloseTo(0, 3);
  }
  // Fuori da EAMV-V nessun offset: EMV-J assorbe la sua sporgenza nel corpo del modello.
  expect(ecoclimaFrontOffsetMm("EMV-J", { L1: 45 })).toBe(0);
  expect(ecoclimaFrontOffsetMm("EAMV-V", undefined)).toBe(0);
});

it("EAMV-V in scena col componente reale e profondita forzata 2x (sz=2): cornice a filo parete in mondo", async () => {
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EAMV-V")!;
  const variant = family.variants.find((v) => v.id === "ecoclima-eamv-v-eamv-122-v")!;
  const path = `public${ecoclimaGrilleUrl("EAMV-V", variant.id)}`;
  const { meshes, box, size } = await load(path);
  const cornice = new Box3();
  for (const mesh of meshes.filter((m) => m.name.startsWith("Profile_cornice")))
    cornice.expandByObject(mesh);
  const l1 = ecoclimaFrontOffsetMm("EAMV-V", variant.originalDimensionsMm);
  const data = readFileSync(path);
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "NoTextures",
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  hoisted.gltf = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const tree = EcoclimaTerminalBody({
    url: ecoclimaGrilleUrl("EAMV-V", variant.id)!,
    width: size.x,
    height: size.y,
    depth: size.z * 2,
    color: "",
    natural: false,
    frontOffsetMm: l1,
  }) as unknown as {
    props: { scale: number[]; children: { props: { position: number[] } } };
  };
  expect(tree.props.scale[0]).toBeCloseTo(1, 3);
  expect(tree.props.scale[2]).toBeCloseTo(2, 3);
  const [sz] = [tree.props.scale[2]];
  const positionZ = tree.props.children.props.position[2];
  // Piano cornice in mondo: sz * (cornice locale + shift locale) = 0 anche con sz=2.
  expect(sz * (cornice.max.z + positionZ)).toBeCloseTo(0, 3);
  // La punta cappa sporge in mondo di L1 scalata (2 * 45 = 90 mm con profondita forzata 2x).
  expect(sz * (box.max.z + positionZ) * 1000).toBeCloseTo(2 * l1, 0);
});

it("EGA: la piastra interna resta dietro le lamelle, mai portata al fronte a coprirle", async () => {
  const path = "public/models/ecoclima/ega/ecoclima-ega-1000x600.glb";
  const data = readFileSync(path);
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "NoTextures",
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  hoisted.gltf = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const tree = EcoclimaTerminalBody({
    url: "/models/ecoclima/ega/ecoclima-ega-1000x600",
    width: 1,
    height: 0.6,
    depth: null,
    color: "",
    natural: false,
  }) as unknown as {
    props: { children: { props: { object: Object3D } } };
  };
  const scene = tree.props.children.props.object;
  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  const frontOf = (list: Mesh[]) =>
    Math.max(...list.map((m) => new Box3().setFromObject(m).max.z));
  const lamelle = meshes.filter((m) => m.name.startsWith("Profile_lamella"));
  const interno = meshes.filter((m) => m.name.startsWith("Interno"));
  expect(lamelle.length).toBe(22);
  // Lamelle a -1 mm dal fronte, piastra dietro a -25 mm come nel GLB: le lamelle restano davanti.
  expect(frontOf(lamelle)).toBeCloseTo(-0.001, 3);
  expect(frontOf(interno)).toBeCloseTo(-0.025, 3);
  expect(frontOf(lamelle)).toBeGreaterThan(frontOf(interno) + 0.01);
});

it("profondita divergente oltre 2x: lo spessore resta alla scala media della faccia", async () => {
  const path = "public/models/ecoclima/ega/ecoclima-ega-1000x600.glb";
  const data = readFileSync(path);
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "NoTextures",
    loadTexture: () => Promise.resolve(new Texture()),
  }));
  hoisted.gltf = await loader.parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const scaleOf = (depth: number) =>
    (
      EcoclimaTerminalBody({
        url: "/models/ecoclima/ega/ecoclima-ega-1000x600",
        width: 1,
        height: 0.6,
        depth,
        color: "",
        natural: false,
      }) as unknown as { props: { scale: number[] } }
    ).props.scale;
  // GLB 1000x600x26: a misura reale sx=sy=1.
  expect(scaleOf(0.026 * 1.5)[2]).toBeCloseTo(1.5, 3); // entro 2x: depth rispettata
  expect(scaleOf(0.026 * 6)[2]).toBeCloseTo(1, 3); // 6x: ignorata, media faccia
  expect(scaleOf(0.026 * 0.2)[2]).toBeCloseTo(1, 3); // sotto 0,5x: ignorata
});

it("sposta la cartuccia filtro delle griglie al fronte cornice, non quella dei diffusori EDFLB-FL", async () => {
  async function bodyScene(path: string, url: string, width: number, height: number) {
    const data = readFileSync(path);
    const loader = new GLTFLoader();
    loader.register(() => ({
      name: "NoTextures",
      loadTexture: () => Promise.resolve(new Texture()),
    }));
    hoisted.gltf = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      "",
    );
    const tree = EcoclimaTerminalBody({
      url,
      width,
      height,
      depth: null,
      color: "",
      natural: false,
    }) as unknown as {
      props: { children: { props: { object: Object3D } } };
    };
    const scene = tree.props.children.props.object;
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    return meshes;
  }
  const frontOf = (meshes: Mesh[]) =>
    Math.max(...meshes.map((m) => new Box3().setFromObject(m).max.z));

  // EGQ-PUSH: rete grezza a -21,8 mm dal fronte; nel componente arriva a 0,5 mm dal fronte.
  const egqPath = "public/models/ecoclima/egq-push/ecoclima-egq-push-600x300.glb";
  const egqRaw = await load(egqPath);
  const egqBody = await bodyScene(
    egqPath,
    "/models/ecoclima/egq-push/ecoclima-egq-push-600x300",
    0.6,
    0.3,
  );
  const rete = egqBody.filter((m) => m.name.startsWith("Filtro_rete"));
  expect(rete.length).toBeGreaterThan(10);
  // Il fronte cartuccia è il fermo, 0,4 mm davanti alla rete: entrambi a ~0,5 mm dal fronte cornice.
  const cartuccia = egqBody.filter((m) => /^(Filtro|Interno)/.test(m.name));
  expect(frontOf(cartuccia)).toBeCloseTo(egqRaw.box.max.z - 0.0005, 4);
  expect(frontOf(rete)).toBeCloseTo(egqRaw.box.max.z - 0.0009, 4);
  const tessuto = egqBody.filter((m) => /^Filtro(\.|$)/.test(m.name));
  expect(frontOf(tessuto)).toBeGreaterThan(-0.003);

  // EDFLB-FL (diffusore lineare): il filtro resta arretrato come nel GLB.
  const edflbPath = "public/models/ecoclima/edflb-fl/ecoclima-edflb-fl-3f-1000.glb";
  const edflbRaw = await load(edflbPath);
  const edflbBody = await bodyScene(
    edflbPath,
    "/models/ecoclima/edflb-fl/ecoclima-edflb-fl-3f-1000",
    1,
    0.2,
  );
  const edflbFilter = edflbBody.filter((m) => m.name.startsWith("Filtro"));
  expect(edflbFilter).toHaveLength(1);
  expect(frontOf(edflbFilter)).toBeCloseTo(
    frontOf(edflbRaw.meshes.filter((m) => m.name.startsWith("Filtro"))),
    6,
  );
});

it.each([
  ["ecoclima-edflb-fl-3f-1000", 3],
  ["ecoclima-edflb-fl-4f-2000", 4],
] as const)(
  "EDFLB-FL %s: filtro scuro arretrato 28-34 mm, feritoie dichiarate, profondita 52 mm",
  async (id, slots) => {
    const { meshes, box } = await load(`public/models/ecoclima/edflb-fl/${id}.glb`);
    expect(box.getSize(new Vector3()).z * 1000, id).toBeCloseTo(52, 0);
    const filtro = meshes.filter((m) => m.name.startsWith("Filtro"));
    expect(filtro, id).toHaveLength(1);
    const material = filtro[0].material as MeshStandardMaterial;
    expect(material.name, id).toBe("Filtro scuro");
    expect(material.name.startsWith("Profile"), id).toBe(false);
    expect(material.color.r, id).toBeCloseTo(0.22, 2);
    expect(material.color.g, id).toBeCloseTo(0.24, 2);
    expect(material.color.b, id).toBeCloseTo(0.26, 2);
    const filterBox = new Box3().setFromObject(filtro[0]);
    // Fronte del modello a bounds.max.z: il filtro sta 28..34 mm dietro il fronte.
    expect((box.max.z - filterBox.max.z) * 1000, id).toBeCloseTo(28, 0);
    expect((box.max.z - filterBox.min.z) * 1000, id).toBeCloseTo(34, 0);
    // Due testate (e due pareti) per feritoia: conteggio slot dai nodi del GLB.
    const testate = meshes.filter((m) => m.name.startsWith("Profile_testata"));
    expect(testate.length / 2, id).toBe(slots);
    expect(meshes.filter((m) => m.name.startsWith("Profile_parete")).length / 2, id).toBe(slots);
    // Altezza libera della feritoia alle testate: 20 mm. Le pareti slot stanno fuori
    // dall'apertura libera per costruzione del generatore; dal GLB si osserva che i
    // nodi parete sono lamelle da 2 mm a filo dei bordi slot (altezza bbox 2 mm).
    for (const mesh of testate)
      expect(new Box3().setFromObject(mesh).getSize(new Vector3()).y * 1000, id).toBeCloseTo(20, 0);
    for (const mesh of meshes.filter((m) => m.name.startsWith("Profile_parete")))
      expect(new Box3().setFromObject(mesh).getSize(new Vector3()).y * 1000, id).toBeCloseTo(2, 0);
  },
);

it("keeps the EDRC quotas of the catalog sheet: face 393 mm, depth 205 mm", async () => {
  const { size } = await load(
    "public/models/ecoclima/diffusers/edrc-round.glb",
  );
  expect(size.x * 1000).toBeCloseTo(393, 0);
  expect(size.z * 1000).toBeCloseTo(205, 0);
});

// iOS Quick Look scarta il DoubleSide in USDZ e usa il winding per il culling:
// la faccia frontale della piastra EDSC-C deve puntare verso +Z glTF (la
// stanza), non solo avere normali attributo verso +Z.
it("EDSC-C: piastra solida front-facing a winding, 2 mm arretrata, materiali calibrati", async () => {
  const { meshes, named, box, size } = await load(
    "public/models/ecoclima/diffusers/edsc-round.glb",
  );
  const piastra = meshes.find((m) => m.name.startsWith("Profile_piastra"))!;
  expect(piastra).toBeTruthy();
  piastra.updateWorldMatrix(true, false);
  const plateBox = new Box3().setFromObject(piastra);
  // Profilo [(0,12),(100,12),(100,10),(0,10)]: solido da 2 mm con fronte a
  // -10 mm e retro a -12 mm dal piano frontale del modello (box.max.z = 0).
  expect((plateBox.max.z - plateBox.min.z) * 1000).toBeCloseTo(2, 0);
  expect((box.max.z - plateBox.max.z) * 1000).toBeCloseTo(10, 0);
  expect((box.max.z - plateBox.min.z) * 1000).toBeCloseTo(12, 0);
  // Winding: normale geometrica (cross dei bordi dalle terne di indici) delle
  // facce sulla faccia frontale della piastra (z = suo max.z).
  const pos = piastra.geometry.getAttribute("position");
  const index = piastra.geometry.getIndex()!;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let frontTris = 0;
  let frontFacing = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(pos, index.getX(i)).applyMatrix4(piastra.matrixWorld);
    b.fromBufferAttribute(pos, index.getX(i + 1)).applyMatrix4(piastra.matrixWorld);
    c.fromBufferAttribute(pos, index.getX(i + 2)).applyMatrix4(piastra.matrixWorld);
    if (
      Math.abs(a.z - plateBox.max.z) > 1e-6 ||
      Math.abs(b.z - plateBox.max.z) > 1e-6 ||
      Math.abs(c.z - plateBox.max.z) > 1e-6
    )
      continue;
    const normal = new Vector3()
      .subVectors(b, a)
      .cross(new Vector3().subVectors(c, a));
    if (normal.lengthSq() < 1e-18) continue; // degeneri al centro del disco
    frontTris++;
    if (normal.z / normal.length() > 0.99) frontFacing++;
  }
  expect(frontTris).toBeGreaterThan(0);
  expect(frontFacing).toBe(frontTris);
  // Materiali così come esportati nel GLB: sidedness e PBR calibrati.
  const collare = named("Collare")[0].material as MeshStandardMaterial;
  expect(collare.metalness).toBeCloseTo(0.95, 2);
  expect(collare.roughness).toBeCloseTo(0.36, 2);
  expect(collare.side).toBe(DoubleSide);
  const interno = named("Interno")[0].material as MeshStandardMaterial;
  expect(interno.metalness).toBeCloseTo(0, 2);
  expect(interno.roughness).toBeCloseTo(0.85, 2);
  expect(interno.side).toBe(DoubleSide);
  const profile = piastra.material as MeshStandardMaterial;
  expect(profile.metalness).toBeCloseTo(0, 2);
  expect(profile.roughness).toBeCloseTo(0.4, 2);
  expect(profile.side).toBe(DoubleSide);
  expect(size.x * 1000).toBeCloseTo(300, 0);
  expect(size.z * 1000).toBeCloseTo(60, 0);
});

// Collare Ø misurato sulla sezione posteriore dritta del collo (materiale "Collare zincato"):
// i vertici nell'ultimo 20% di profondità, dove il collo è cilindrico/quadrato a quota di catalogo.
function rearCollarMm(meshes: Mesh[], box: Box3) {
  const size = box.getSize(new Vector3());
  const rearMaxZ = box.min.z + size.z * 0.2;
  const p = new Vector3();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, seen = false;
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (p.z > rearMaxZ) continue;
      seen = true;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
  }
  expect(seen).toBe(true);
  return Math.max((maxX - minX) * 1000, (maxY - minY) * 1000);
}

// EDE collar Ød and 50 mm depth from the sheet plenum tables (catalog-data/sources/ecoclima/complete-ede*.txt)
const edeNeckMm = (familyCode: string, variant: { id: string; originalDimensionsMm?: Record<string, number> | null }) => {
  const nominal = variant.originalDimensionsMm?.nominalDiffuserMm;
  const modelNo = nominal ?? Number.parseInt(variant.id.split("-").pop()!.split("-")[0], 10);
  const table: Record<number, number> = { 300: 146, 400: 198, 500: 198, 600: 248, 625: 248, 800: 298 };
  expect(familyCode.startsWith("EDE")).toBe(true);
  return table[modelNo];
};

it.each([...ecoclimaDiffuserVariantFamilies])(
  "%s: per-variant GLB at catalog face (±1 mm), collar Ø (±5 mm), depth C/H (±2 mm where published)",
  async (code) => {
    const family = airTerminalCatalog.families.find((f) => f.familyCode === code)!;
    for (const variant of family.variants) {
      const face = terminalFaceDimensions(family, variant);
      const { meshes, named, box, size } = await load(
        `public/models/ecoclima/diffusers/${variant.id}.glb`,
      );
      expect(Math.abs(size.x * 1000 - face.widthMm!), variant.id).toBeLessThanOrEqual(1);
      expect(Math.abs(size.y * 1000 - face.heightMm!), variant.id).toBeLessThanOrEqual(1);
      expect(named("Profile").length, variant.id).toBeGreaterThan(0);
      const collarMeshes = meshes.filter((m) =>
        (m.material as Material).name.startsWith("Collare"),
      );
      expect(collarMeshes.length, variant.id).toBeGreaterThan(0);
      const collarMm = rearCollarMm(collarMeshes, box);
      const dims = (variant.originalDimensionsMm ?? {}) as Record<string, number>;
      const expectedCollar = code.startsWith("EDRA") || code.startsWith("EDCS")
        ? dims["Ø A"]
        : code.startsWith("EDRC")
          ? dims["Ø N"]
          : edeNeckMm(code, variant);
      expect(Math.abs(collarMm - expectedCollar!), `${variant.id} collar ${collarMm} vs ${expectedCollar}`).toBeLessThanOrEqual(5);
      const expectedDepth = code.startsWith("EDRA") || code.startsWith("EDCS")
        ? dims["C"]
        : code.startsWith("EDRC")
          ? (variant.bodyDepthMm ?? dims["H"])
          : undefined; // EDE depth 50 mm is sheet-only, not in catalog dims
      if (expectedDepth != null)
        expect(Math.abs(size.z * 1000 - expectedDepth), variant.id).toBeLessThanOrEqual(2);
    }
  },
);

it("anisotropy gate: proportional faces get the GLB, stretched faces fall back to the sketch", () => {
  expect(ecoclimaDiffuserUrl("EDRA", "ecoclima-edra-630", 1045, 1045)).toBe(
    "/models/ecoclima/diffusers/ecoclima-edra-630.glb",
  );
  // rectangular placement on a square model: never stretch, the sketch takes over
  expect(ecoclimaDiffuserUrl("EDRA", "ecoclima-edra-630", 295, 595)).toBeNull();
  expect(ecoclimaDiffuserUrl("EDE1", "ecoclima-ede1-300-600", 295, 595)).toBeNull();
  // families without per-variant files keep the archetype, still gated
  expect(ecoclimaDiffuserUrl("EDU", "ecoclima-edu-40", 135, 135)).toBe(
    "/models/ecoclima/diffusers/edu-round.glb",
  );
  expect(ecoclimaDiffuserUrl("EDU", "ecoclima-edu-40", 135, 300)).toBeNull();
  expect(ecoclimaDiffuserAnisotropy(300, 600, 295, 295)).toBeCloseTo(600 / 300, 6);
  expect(ecoclimaDiffuserAnisotropy(595, 595, 595, 595)).toBe(1);
});

// element count along the opening: [mesh name prefix, axis, flange width, pitch] as built by scripts/blender/ecoclima-grilles.py
const pitched: Record<string, [string, "w" | "h", number, number]> = {
  EBA: ["Profile_aletta_verticale", "w", 14, 20],
  EBV: ["Profile_aletta_verticale", "w", 18, 20],
  EBIA: ["Profile_aletta_verticale", "w", 20, 40],
  EGA: ["Profile_lamella", "h", 18, 25],
  EGA6: ["Profile_lamella", "h", 18, 25],
  EGA50: ["Profile_lamella", "h", 20, 50],
  EGZ100: ["Profile_lamella", "h", 20, 100],
  EGQ: ["Profile_maglia_verticale", "w", 20, 13],
  EBLR: ["Profile_barra", "h", 10, 12],
};

it("only lists grille families that exist in the catalog", () => {
  const codes = new Set(
    airTerminalCatalog.families.map((family) => family.familyCode),
  );
  for (const code of ecoclimaGrilleFamilies)
    expect(codes.has(code), code).toBe(true);
});

it.each(ecoclimaGrilleFamilies)(
  "has one %s model per catalog variant, at the face the app draws, with real-pitch elements",
  async (code) => {
    const grille = airTerminalCatalog.families.find(
      (family) => family.familyCode === code,
    )!;
    for (const variant of grille.variants) {
      const face = terminalFaceDimensions(grille, variant);
      const { named, size } = await load(
        `public${ecoclimaGrilleUrl(code, variant.id)}`,
      );
      // linear diffusers are built 1000 mm long and scaled to the commercial length by the app
      if (!grille.familyCode.startsWith("EDL"))
        expect(size.x * 1000, variant.id).toBeCloseTo(face.widthMm!, 0);
      expect(size.y * 1000, variant.id).toBeCloseTo(face.heightMm!, 0);
      expect(named("Profile").length, variant.id).toBeGreaterThan(0);
      const rule = pitched[code];
      if (rule) {
        const [prefix, axis, flange, pitch] = rule;
        const span = axis === "w" ? face.widthMm! : face.heightMm!;
        expect(
          named("Profile").filter((mesh) => mesh.name.startsWith(prefix)),
          variant.id,
        ).toHaveLength(Math.max(1, Math.floor((span - 2 * flange) / pitch)));
      }
    }
  },
);

/** Luce libera di ogni feritoia dai vertici interni delle pareti slot (Profile_wall, 2 mm): Y del GLB = larghezza faccia. */
function freeLightsMm(meshes: Mesh[]) {
  const walls = meshes
    .filter((mesh) => mesh.name.startsWith("Profile_wall"))
    .map((mesh) => new Box3().setFromObject(mesh))
    .sort((a, b) => a.min.y - b.min.y);
  const lights: number[] = [];
  for (let i = 0; i + 1 < walls.length; i += 2)
    lights.push((walls[i + 1].min.y - walls[i].max.y) * 1000);
  return lights;
}

it("EDLS: faccia totale = faceHeightMm di catalogo, luce libera nominale, profondita 60 mm", async () => {
  const family = airTerminalCatalog.families.find((f) => f.familyCode === "EDLS")!;
  expect(family.variants).toHaveLength(6);
  for (const variant of family.variants) {
    const { meshes, size } = await load(
      `public/models/ecoclima/edls-${variant.slotWidthMm}-${variant.slotCount}.glb`,
    );
    expect(Math.abs(size.y * 1000 - variant.faceHeightMm!), variant.id).toBeLessThanOrEqual(1);
    expect(Math.abs(size.z * 1000 - variant.bodyDepthMm!), variant.id).toBeLessThanOrEqual(1);
    const lights = freeLightsMm(meshes);
    expect(lights, variant.id).toHaveLength(variant.slotCount!);
    for (const light of lights)
      expect(Math.abs(light - variant.slotWidthMm!), variant.id).toBeLessThanOrEqual(0.5);
  }
});

it("EDFL: luce libera 20 mm (1F e 3F), faccia Y di catalogo invariata", async () => {
  for (const n of [1, 3]) {
    const { meshes, size } = await load(`public/models/ecoclima/edfl-realistic-${n}.glb`);
    expect(size.y * 1000, `${n}F`).toBeCloseTo(70 + (n - 1) * 40, 0);
    const lights = freeLightsMm(meshes);
    expect(lights, `${n}F`).toHaveLength(n);
    for (const light of lights) expect(Math.abs(light - 20), `${n}F`).toBeLessThanOrEqual(0.5);
  }
});

it("EBL/EGF per-variante: bbox alla faccia di catalogo, barre EBL da passo reale", async () => {
  const cases: [string, number, number][] = [
    ["public/models/ecoclima/ebl/ecoclima-ebl-1000x75.glb", 1000, 75],
    ["public/models/ecoclima/ebl/ecoclima-ebl-200x100.glb", 200, 100],
    ["public/models/ecoclima/egf/ecoclima-egf-1000x600.glb", 1000, 600],
  ];
  for (const [path, wMm, hMm] of cases) {
    const { size } = await load(path);
    expect(Math.abs(size.x * 1000 - wMm), path).toBeLessThanOrEqual(1);
    expect(Math.abs(size.y * 1000 - hMm), path).toBeLessThanOrEqual(1);
  }
  const bars = async (path: string) =>
    (await load(path)).meshes.filter((m) => m.name.startsWith("Aletta")).length;
  const low = await bars("public/models/ecoclima/ebl/ecoclima-ebl-1000x75.glb");
  const high = await bars("public/models/ecoclima/ebl/ecoclima-ebl-1000x300.glb");
  expect(low).toBe(2);
  expect(high).toBe(7);
  expect(high).toBeGreaterThan(low);
});

it("EGF-PUSH per-variante: parte mobile separata con asse esatto Asse_botola", async () => {
  const { meshes, scene } = await load(
    "public/models/ecoclima/egf-push/ecoclima-egf-push-600x400.glb",
  );
  expect(scene.getObjectByName("Asse_botola")).toBeTruthy();
  expect(meshes.some((m) => m.name.startsWith("Cornice_mobile"))).toBe(true);
  expect(meshes.some((m) => m.name.startsWith("Pannello_forato"))).toBe(true);
});

it("gate quote custom: oltre 1 mm dalla variante niente GLB stirato, nominale si", () => {
  const grille = {
    linear: false, faceWidthMm: 1000, heightMm: 75, depthMm: null,
    variantFaceWidthMm: 1000, variantFaceHeightMm: 75, variantDepthMm: null,
  };
  expect(terminalGlbDimensionsMatch(grille)).toBe(true);
  // widthMm editata +50 mm (caso tipico griglia): schizzo parametrico, mai stiramento
  expect(terminalGlbDimensionsMatch({ ...grille, faceWidthMm: 1050 })).toBe(false);
  expect(terminalGlbDimensionsMatch({ ...grille, heightMm: 125 })).toBe(false);
  // Lineare: lunghezza libera (sezione estrusa), altezza faccia e profondita gateate
  const linear = {
    linear: true, faceWidthMm: 2000, heightMm: 90, depthMm: 60,
    variantFaceWidthMm: 70, variantFaceHeightMm: 90, variantDepthMm: 60,
  };
  expect(terminalGlbDimensionsMatch(linear)).toBe(true);
  expect(terminalGlbDimensionsMatch({ ...linear, heightMm: 120 })).toBe(false);
  expect(terminalGlbDimensionsMatch({ ...linear, depthMm: 80 })).toBe(false);
});
