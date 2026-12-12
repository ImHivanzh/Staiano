import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Box3, Mesh, Raycaster, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

it.each([
  "nordica-amika-petra-ad-pietra",
  "nordica-angelica-evo-avorio",
  "nordica-angelica-evo-nero",
  "nordica-angelica-evo-bordeaux",
  "nordica-angelica-junior-nero",
  "nordica-angelica-junior-avorio",
  "nordica-angelica-junior-tortora-matt",
  "nordica-dahiana-ad-avorio",
  "nordica-dahiana-ad-bordeaux",
  "nordica-dahiana-ad-nero",
  "nordica-dahiana-ad-bronzo",
  "nordica-daniela-nero",
  "nordica-daniela-avorio",
  "nordica-daniela-tortora-matt",
  "nordica-daniela-grigio-grafite",
  "nordica-debby-evo-bianco",
  "nordica-debby-evo-nero",
  "nordica-debby-petra-evo-pietra",
  "nordica-katia-11-50-evo-bronzo",
  "nordica-katia-11-50-evo-bianco",
  "nordica-katia-11-50-evo-tortora-matt",
  "nordica-katia-9-50-evo-bronzo",
  "nordica-katia-9-50-evo-bianco",
  "nordica-katia-9-50-evo-tortora-matt",
  "nordica-ketty-50-bianco",
  "nordica-ketty-50-bordeaux",
  "nordica-ketty-50-nero",
  "nordica-ketty-50-avorio",
  "nordica-klaudia-ad-evo-nero",
  "nordica-klaudia-ad-evo-bordeaux",
  "nordica-klaudia-ad-evo-bianco",
  "nordica-lucia16-tortora",
  "nordica-lucia16-bordeaux",
  "nordica-lucia16-bianco",
  "nordica-luisella-50-nero",
  "nordica-luisella-50-grigio-grafite",
  "nordica-luisella-50-bordeaux",
  "nordica-luisella-50-maxi-grigio-grafite",
  "nordica-luisella-50-maxi-nero",
  "nordica-mariella-ad-avorio",
  "nordica-mariella-ad-bordeaux",
  "nordica-mariella-ad-nero",
  "nordica-noris-evo-bronzo",
  "nordica-noris-evo-bianco",
  "nordica-noris-evo-tortora-matt",
  "nordica-noris-lux-evo-tortora",
  "nordica-noris-lux-evo-bianco",
  "nordica-peggy-nero",
  "nordica-sabry-ad-grigio-grafite",
  "nordica-sabry-ad-avorio",
  "nordica-sabry-ad-bronzo",
  "nordica-sabry-ad-nero",
  "nordica-teodora-evo-nero",
  "nordica-teorema-ad-avorio",
  "nordica-teorema-ad-bordeaux",
  "nordica-teorema-ad-nero",
  "nordica-angelica-plus-evo-avorio",
  "nordica-angelica-plus-evo-bordeaux",
  "nordica-angelica-plus-evo-nero",
  "nordica-annabella-plus-50-bianco",
  "nordica-annabella-plus-50-nero",
  "nordica-annabella-plus-50-tortora-matt",
  "nordica-annalisa-plus-crystal-evo-nero",
  "nordica-annalisa-plus-gres-evo-gres-ostuni",
  "nordica-annalisa-plus-gres-evo-gres-corten",
  "nordica-dahiana-plus-ad-bronzo",
  "nordica-dahiana-plus-ad-nero",
  "nordica-dahiana-plus-ad-bordeaux",
  "nordica-dahiana-plus-ad-avorio",
  "nordica-daniela-plus-nero",
  "nordica-daniela-plus-avorio",
  "nordica-daniela-plus-tortora-matt",
  "nordica-daniela-plus-grigio-grafite",
  "nordica-klaudia-plus-ad-evo-nero",
  "nordica-klaudia-plus-ad-evo-bordeaux",
  "nordica-klaudia-plus-ad-evo-bianco",
  "nordica-lucia-plus16-tortora",
  "nordica-lucia-plus16-bordeaux",
  "nordica-lucia-plus16-bianco",
  "nordica-mariella-plus-ad-avorio",
  "nordica-mariella-plus-ad-bordeaux",
  "nordica-mariella-plus-ad-nero",
  "nordica-marilena-plus-50-ad-bianco",
  "nordica-marilena-plus-50-ad-nero",
  "nordica-marilena-plus-crystal-50-ad-fume",
  "nordica-marilena-plus-crystal-50-ad-bianco",
  "nordica-marilena-plus-petra-50-ad-pietra",
  "nordica-noris-plus-evo-bronzo",
  "nordica-noris-plus-evo-bianco",
  "nordica-noris-plus-evo-tortora-matt",
  "nordica-noris-plus-lux-evo-tortora",
  "nordica-noris-plus-lux-evo-bianco",
  "nordica-sharon-plus-crystal-crystal",
  "nordica-sharon-plus-petra-pietra",
  "nordica-sharon-plus-steel-nero",
  "nordica-souvenir-plus-lux-50-bianco",
  "nordica-souvenir-plus-lux-50-tortora",
  "nordica-souvenir-plus-petra-50-pietra",
  "nordica-souvenir-plus-steel-50-bianco",
  "nordica-souvenir-plus-steel-50-bordeaux",
  "nordica-souvenir-plus-steel-50-nero",
  "nordica-teorema-plus-ad-nero",
  "nordica-teorema-plus-ad-avorio",
  "nordica-teorema-plus-ad-bordeaux",
  "nordica-terry-plus-bianco",
  "nordica-terry-plus-bordeaux",
  "nordica-terry-plus-tortora-lucido",
  "nordica-costanza-idro-50-bianco",
  "nordica-costanza-idro-50-bordeaux",
  "nordica-evelyne-idro-evo-grigio",
  "nordica-evelyne-idro-evo-bianco",
  "nordica-evelyne-idro-evo-tortora",
  "nordica-floriana-idro-crystal-crystal",
  "nordica-floriana-idro-gres-gres-corten",
  "nordica-floriana-idro-gres-gres-ostuni",
  "nordica-guenda-idro-evo-avorio",
  "nordica-guenda-idro-evo-bronzo",
  "nordica-guenda-idro-evo-tortora-matt",
  "nordica-iside-idro-5016-bianco",
  "nordica-iside-idro-5016-pergamena",
  "nordica-iside-idro-5016-vogue-ametista",
  "nordica-isidora-idro-h16-50-evo-tortora-lucido",
  "nordica-isidora-idro-h16-50-evo-bianco",
  "nordica-isidora-idro-h16-50-evo-bordeaux",
  "nordica-isidora-idro-h20-50-evo-avorio",
  "nordica-isidora-idro-h20-50-evo-bianco",
  "nordica-isidora-idro-h20-50-evo-bordeaux",
  "nordica-isidora-idro-h23-50-evo-avorio",
  "nordica-isidora-idro-h23-50-evo-bianco",
  "nordica-isidora-idro-h23-50-evo-bordeaux",
  ...["h11", "h13"].flatMap((model) =>
    ["bronzo", "avorio", "bordeaux"].map(
      (color) => `nordica-marina-idro-${model}-${color}`,
    ),
  ),
  ...["h16", "h20", "h23"].flatMap((model) =>
    ["avorio", "nero", "tortora-matt"].map(
      (color) => `nordica-miriana-idro-${model}-${color}`,
    ),
  ),
  ...["bianco", "bordeaux", "grigio-luce"].map(
    (color) => `nordica-raffaella-idro-h15-5016-${color}`,
  ),
  ...["grigio-luce", "avorio"].map(
    (color) => `nordica-raffaella-idro-h18-5016-${color}`,
  ),
  ...["nero", "bordeaux", "avorio", "bronzo"].map(
    (color) => `nordica-rosanna-idro-50-${color}`,
  ),
  ...["bordeaux", "bianco", "tortora-matt"].map(
    (color) => `nordica-virna-idro16-${color}`,
  ),
  "nordica-larissa16-nero-antracite",
  "nordica-asia-50-vulcan",
  ...["panna", "bordeaux"].map(
    (color) => `nordica-aurelia-eos-ceramica-${color}`,
  ),
  "nordica-aurelia-eos-petra-pietra",
  "nordica-aurelia-eos-steel-nero-antracite",
  "nordica-brigitta16-nero",
  "nordica-candy-eos165-nero-antracite",
  ...["concita16-maiolica", "emiliana165-maiolica"].flatMap((model) =>
    ["bordeaux", "bianco-infinity"].map((color) => `nordica-${model}-${color}`),
  ),
  ...["concita16-steel", "emiliana165-steel", "emi-eos"].map(
    (model) => `nordica-${model}-nero-antracite`,
  ),
  ...["dante16", "dante16-con-portalegna"].map(
    (model) => `nordica-${model}-nero-opaco`,
  ),
  "nordica-ester-50-vulcan",
  "nordica-ester-forno-50-vulcan",
  ...["bianco-infinity", "bordeaux"].map(
    (color) => `nordica-fedora16-maiolica-${color}`,
  ),
  "nordica-fedora16-steel-nero-antracite",
  ...["liberty-panna", "elegance-bordeaux", "elegance-bianco-infinity"].map(
    (color) => `nordica-gemma16-ceramica-${color}`,
  ),
  "nordica-gemma16-petra-pietra",
  ...["elegance-bordeaux", "elegance-bianco-infinity"].map(
    (color) => `nordica-gemma-forno165-ceramica-${color}`,
  ),
  "nordica-gemma-forno165-petra-pietra",
  ...[
    "giulietta165",
    "isetta165",
    "isetta-cc165",
    "isetta-forno",
    "isotta-cc-eos165",
    "isotta-eos165",
    "isotta-forno-eos",
  ].map((model) => `nordica-${model}-nero-antracite`),
  ...["jennifer16-eps", "lavinia-eos", "marlena16", "nova-forno16-steel"].map(
    (model) => `nordica-${model}-nero-antracite`,
  ),
  ...["bordeaux", "bianco-infinity"].map(
    (color) => `nordica-liu-16-maiolica-${color}`,
  ),
  "nordica-liu-16-petra-pietra",
  ...["bianco-opaco", "bordeaux"].map(
    (color) => `nordica-nova-forno16-maiolica-${color}`,
  ),
  ...[
    "rossella-plforno165-ceramica",
    "termorossella-plus-dsa16-cera",
    "trossplus-forno-dsa16-ceram",
  ].flatMap((model) =>
    ["liberty-panna", "liberty-bordeaux"].map(
      (color) => `nordica-${model}-${color}`,
    ),
  ),
  ...["liberty-panna", "liberty-bordeaux", "liberty-bianco-infinity"].map(
    (color) => `nordica-rossella-r116-ceramica-${color}`,
  ),
  ...[
    "rossella-plus-forno165-petra",
    "rossella-r116-petra",
    "termorossella-plus-dsa16-petr",
    "trossplus-forno-dsa16-petra",
  ].map((model) => `nordica-${model}-pietra`),
  ...["nero", "verde"].map((color) => `nordica-super-junior-lean-${color}`),
  ...["nero-antracite", "bianco"].map((color) => `nordica-tea16-${color}`),
  "nordica-sierra16-nero-antracite",
  "nordica-termorosa-dsa16-ceramica-bordeaux",
  "nordica-termorosa-dsa16-petra-pietra",
])("exports a stove with a door and glass: %s", (name) => {
  const file = readFileSync(`public/models/stoves/${name}.glb`);
  expect(file.toString("ascii", 0, 4)).toBe("glTF");
  const json = JSON.parse(
    file.toString("utf8", 20, 20 + file.readUInt32LE(12)),
  );
  const names = json.nodes.map((node: { name?: string }) => node.name ?? "");
  expect(names.some((node: string) => /porta|sportello/i.test(node))).toBe(
    true,
  );
  expect(names.some((node: string) => /vetro/i.test(node))).toBe(true);
});

const ceramicStoves = [
  {
    id: "nordica-iside-idro-5016",
    size: [0.69, 1.196, 0.628],
    finishes: ["bianco", "pergamena", "vogue-ametista"],
  },
  {
    id: "nordica-isidora-idro-h16-50-evo",
    size: [0.596, 1.165, 0.708],
    finishes: ["tortora-lucido", "bianco", "bordeaux"],
  },
  {
    id: "nordica-isidora-idro-h20-50-evo",
    size: [0.596, 1.243, 0.708],
    finishes: ["avorio", "bianco", "bordeaux"],
  },
  {
    id: "nordica-isidora-idro-h23-50-evo",
    size: [0.596, 1.243, 0.737],
    finishes: ["bianco", "bordeaux", "avorio"],
  },
];

it.each(
  ceramicStoves.flatMap((stove) =>
    stove.finishes.map((finish) => ({ ...stove, finish })),
  ),
)(
  "keeps $id $finish glazing recessed behind open cast frames, with baked shading",
  async ({ id, finish, size }) => {
    const bytes = readFileSync(`public/models/stoves/${id}-${finish}.glb`);
    const json = JSON.parse(
      bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
    );
    expect(
      json.materials.some(
        (material: { occlusionTexture?: unknown }) => material.occlusionTexture,
      ),
    ).toBe(true);
    const loader = new GLTFLoader().register(() => ({
      name: "geometry-test",
      loadTexture: async () => new Texture(),
    }));
    const model = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      "",
    );
    model.scene.updateMatrixWorld(true);
    const meshes: Mesh[] = [];
    model.scene.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    const glass = meshes.find((mesh) => /^Vetro_sportello/.test(mesh.name))!;
    expect(glass).toBeDefined();
    const centre = new Box3().setFromObject(glass).getCenter(new Vector3());
    const bounds = new Box3().setFromObject(model.scene);
    const ray = new Raycaster(
      new Vector3(centre.x, centre.y, bounds.max.z + 0.1),
      new Vector3(0, 0, -1),
    );
    const frames = meshes.filter((mesh) =>
      /^(Cornice_sportello|Porta_ghisa)/.test(mesh.name),
    );
    expect(frames).toHaveLength(2);
    expect(ray.intersectObjects(frames)).toHaveLength(0);
    expect(ray.intersectObject(glass).length).toBeGreaterThan(0);
    const measured = bounds.getSize(new Vector3());
    [measured.x, measured.y, measured.z].forEach((dimension, index) =>
      expect(Math.abs(dimension - size[index])).toBeLessThan(0.002),
    );
    expect(glass.geometry.getAttribute("uv")).toBeDefined();
  },
);

// --- Stufe a legna: bbox entro il catalogo tecnico e flue tonda al diametro dichiarato ---
type GlbVec3 = [number, number, number];
type GlbMat4 = number[];
const GLB_IDENTITY: GlbMat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function glbMul(a: GlbMat4, b: GlbMat4): GlbMat4 {
  const out = new Array<number>(16).fill(0);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++)
      for (let k = 0; k < 4; k++) out[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
  return out;
}
function glbTrs(t?: number[], q?: number[], s?: number[]): GlbMat4 {
  const [x = 0, y = 0, z = 0, w = 1] = q ?? [];
  const [sx = 1, sy = 1, sz = 1] = s ?? [];
  const [tx = 0, ty = 0, tz = 0] = t ?? [];
  const rot: GlbMat4 = [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0,
    0, 0, 0, 1,
  ];
  const scl: GlbMat4 = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1];
  const trn: GlbMat4 = [1, 0, 0, tx, 0, 1, 0, ty, 0, 0, 1, tz, 0, 0, 0, 1];
  return glbMul(trn, glbMul(rot, scl));
}
function glbApply(m: GlbMat4, p: GlbVec3): GlbVec3 {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
  ];
}
function glbBoxes(bytes: Buffer) {
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  const lo: GlbVec3 = [Infinity, Infinity, Infinity];
  const hi: GlbVec3 = [-Infinity, -Infinity, -Infinity];
  const flueLo: GlbVec3 = [Infinity, Infinity, Infinity];
  const flueHi: GlbVec3 = [-Infinity, -Infinity, -Infinity];
  let hasFlue = false;
  const grow = (blo: GlbVec3, bhi: GlbVec3, p: GlbVec3) => {
    for (let i = 0; i < 3; i++) {
      blo[i] = Math.min(blo[i], p[i]);
      bhi[i] = Math.max(bhi[i], p[i]);
    }
  };
  const walk = (index: number, parent: GlbMat4) => {
    const node = json.nodes[index];
    let local: GlbMat4;
    if (node.matrix) {
      local = new Array<number>(16).fill(0);
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++) local[r * 4 + c] = node.matrix[c * 4 + r];
    } else local = glbTrs(node.translation, node.rotation, node.scale);
    const world = glbMul(parent, local);
    if (node.mesh !== undefined) {
      const isFlue = /scarico/i.test(node.name ?? "");
      for (const prim of json.meshes[node.mesh].primitives) {
        const accessor = json.accessors[prim.attributes.POSITION];
        for (const x of [accessor.min[0], accessor.max[0]])
          for (const y of [accessor.min[1], accessor.max[1]])
            for (const z of [accessor.min[2], accessor.max[2]]) {
              const point = glbApply(world, [x, y, z]);
              grow(lo, hi, point);
              if (isFlue) {
                hasFlue = true;
                grow(flueLo, flueHi, point);
              }
            }
      }
    }
    for (const child of node.children ?? []) walk(child, world);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes ?? []) walk(root, GLB_IDENTITY);
  return { lo, hi, flueLo, flueHi, hasFlue };
}

type TechnicalProduct = {
  id: string;
  dimensionsMm: { widthMm: number; heightMm: number; depthMm: number };
  flueDiameterMm: number;
};
const technicalById = new Map<string, TechnicalProduct>(
  (
    JSON.parse(
      readFileSync("catalog-data/generated/stoves-technical.json", "utf8"),
    ).products as TechnicalProduct[]
  ).map((product) => [product.id, product]),
);

const legnaModels: Array<[string, string[]]> = [
  ["nordica-larissa16", ["nero-antracite"]],
  ["nordica-asia-50", ["vulcan"]],
  ["nordica-aurelia-eos-ceramica", ["panna", "bordeaux"]],
  ["nordica-aurelia-eos-petra", ["pietra"]],
  ["nordica-aurelia-eos-steel", ["nero-antracite"]],
  ["nordica-brigitta16", ["nero"]],
  ["nordica-candy-eos165", ["nero-antracite"]],
  ["nordica-ester-50", ["vulcan"]],
  ["nordica-ester-forno-50", ["vulcan"]],
  ["nordica-fedora16-maiolica", ["bianco-infinity", "bordeaux"]],
  ["nordica-fedora16-steel", ["nero-antracite"]],
  ["nordica-gemma16-ceramica", ["liberty-panna", "elegance-bordeaux", "elegance-bianco-infinity"]],
  ["nordica-gemma16-petra", ["pietra"]],
  ["nordica-gemma-forno165-ceramica", ["elegance-bordeaux", "elegance-bianco-infinity"]],
  ["nordica-gemma-forno165-petra", ["pietra"]],
  ["nordica-rossella-plforno165-ceramica", ["liberty-bordeaux", "liberty-panna"]],
  ["nordica-rossella-plus-forno165-petra", ["pietra"]],
  ["nordica-rossella-r116-ceramica", ["liberty-bordeaux", "liberty-bianco-infinity", "liberty-panna"]],
  ["nordica-rossella-r116-petra", ["pietra"]],
  ["nordica-termorossella-plus-dsa16-cera", ["liberty-panna", "liberty-bordeaux"]],
  ["nordica-termorossella-plus-dsa16-petr", ["pietra"]],
  ["nordica-trossplus-forno-dsa16-ceram", ["liberty-panna", "liberty-bordeaux"]],
  ["nordica-trossplus-forno-dsa16-petra", ["pietra"]],
  ["nordica-giulietta165", ["nero-antracite"]],
  ["nordica-isetta165", ["nero-antracite"]],
  ["nordica-isetta-cc165", ["nero-antracite"]],
  ["nordica-isetta-forno", ["nero-antracite"]],
  ["nordica-isotta-cc-eos165", ["nero-antracite"]],
  ["nordica-isotta-eos165", ["nero-antracite"]],
  ["nordica-isotta-forno-eos", ["nero-antracite"]],
  ["nordica-concita16-maiolica", ["bordeaux", "bianco-infinity"]],
  ["nordica-concita16-steel", ["nero-antracite"]],
  ["nordica-dante16", ["nero-opaco"]],
  ["nordica-dante16-con-portalegna", ["nero-opaco"]],
  ["nordica-emi-eos", ["nero-antracite"]],
  ["nordica-emiliana165-maiolica", ["bordeaux", "bianco-infinity"]],
  ["nordica-emiliana165-steel", ["nero-antracite"]],
  ["nordica-jennifer16-eps", ["nero-antracite"]],
  ["nordica-lavinia-eos", ["nero-antracite"]],
  ["nordica-liu-16-maiolica", ["bordeaux", "bianco-infinity"]],
  ["nordica-liu-16-petra", ["pietra"]],
  ["nordica-marlena16", ["nero-antracite"]],
  ["nordica-nova-forno16-maiolica", ["bianco-opaco", "bordeaux"]],
  ["nordica-nova-forno16-steel", ["nero-antracite"]],
  ["nordica-super-junior-lean", ["nero", "verde"]],
  ["nordica-tea16", ["nero-antracite", "bianco"]],
  ["nordica-sierra16", ["nero-antracite"]],
  ["nordica-termorosa-dsa16-ceramica", ["bordeaux"]],
  ["nordica-termorosa-dsa16-petra", ["pietra"]],
];

it.each(
  legnaModels.flatMap(([id, finishes]) =>
    finishes.map((finish) => ({ id, finish })),
  ),
)("legna $id-$finish: ingombro di catalogo, base a terra e flue tonda", ({ id, finish }) => {
  const technical = technicalById.get(id);
  expect(technical, `dati tecnici mancanti per ${id}`).toBeDefined();
  const bytes = readFileSync(`public/models/stoves/${id}-${finish}.glb`);
  const { lo, hi, flueLo, flueHi, hasFlue } = glbBoxes(bytes);
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const catalog = [
    technical!.dimensionsMm.widthMm / 1000,
    technical!.dimensionsMm.heightMm / 1000,
    technical!.dimensionsMm.depthMm / 1000,
  ];
  size.forEach((dimension, axis) => {
    expect(dimension, `${id} asse ${axis} oltre catalogo`).toBeLessThanOrEqual(
      catalog[axis] + 0.002,
    );
    expect(dimension, `${id} asse ${axis} sotto catalogo`).toBeGreaterThanOrEqual(
      catalog[axis] - 0.005,
    );
  });
  expect(Math.abs(lo[1]), `${id} base non a terra`).toBeLessThanOrEqual(0.002);
  expect(hasFlue, `${id} nodo scarico fumi mancante`).toBe(true);
  const flue = technical!.flueDiameterMm / 1000;
  expect(Math.abs(flueHi[0] - flueLo[0] - flue), `${id} flue X`).toBeLessThanOrEqual(0.0025);
  expect(Math.abs(flueHi[2] - flueLo[2] - flue), `${id} flue Z`).toBeLessThanOrEqual(0.0025);
});

it("nordica-isetta-cc165 dichiara la finitura Nero Antracite", () => {
  const catalog = JSON.parse(readFileSync("src/domain/catalogs/stoves.json", "utf8"));
  const product = catalog.products.find(
    (item: { id: string }) => item.id === "nordica-isetta-cc165",
  );
  expect(product.colors).toEqual(["Nero Antracite"]);
});

