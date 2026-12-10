import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { Box3, Material, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { terminalFaceDimensions } from "@/domain/air-terminals/geometry";
import {
  ecoclimaDiffuserFamilies,
  ecoclimaDiffuserModel,
  ecoclimaDiffuserModels,
  ecoclimaFrontOffsetMm,
  ecoclimaGrilleFamilies,
  ecoclimaGrilleUrl,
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
