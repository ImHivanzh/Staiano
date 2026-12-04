"use client";

import * as THREE from "three";

/**
 * Set della foto F4: la casa è un modello da architetto appoggiato su una base
 * di pietra, con il muretto di cinta e qualche albero mediterraneo. Senza
 * intorno, l'edificio galleggia in un vuoto grigio: sembra uno screenshot.
 *
 * Tutto è volutamente da plastico — volumi semplici, colori smorzati — così
 * l'intorno dà carattere senza competere con l'impianto che si deve leggere.
 */
export type StudioSet = {
  backdrop: THREE.Texture;
  objects: THREE.Object3D[];
  dispose: () => void;
};

/** Ingombro del progetto: lo stesso riquadro che inquadra la camera. */
export type StudioFrame = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  base?: number;
};

// Fondo leggermente freddo, pietra e vegetazione calde: il modello si stacca.
const PAPER_TOP = "#eef1f2";
const PAPER_HORIZON = "#e2dcd0";
const JOINT = "#cec4b0";
const PARAPET = "#eee6d8";
const FOLIAGE = ["#5d7050", "#74865e", "#56684a"];
const TRUNK = "#7a644e";

/** Sfondo equirettangolare: alto freddo, orizzonte di carta calda. */
function backdropTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, PAPER_TOP);
  gradient.addColorStop(0.62, "#eceee9");
  gradient.addColorStop(0.86, PAPER_HORIZON);
  gradient.addColorStop(1, "#d2c4ad");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Lastre di pietra con fughe: la pavimentazione della base del plastico. Ogni
 * lastra ha un tono appena diverso, altrimenti il pavimento è una superficie
 * unica e la base sembra stampata.
 */
function stoneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const cells = 8;
  const size = canvas.width / cells;
  for (let row = 0; row < cells; row++)
    for (let column = 0; column < cells; column++) {
      // Tono deterministico: stesso progetto, stessa foto.
      const shift = ((row * 7 + column * 13) % 5) - 2;
      context.fillStyle = `hsl(38 16% ${70 + shift * 0.6}%)`;
      context.fillRect(column * size, row * size, size, size);
    }
  // Venature appena percettibili, sempre con lo stesso disegno.
  for (let i = 0; i < 900; i++) {
    const x = (i * 137) % canvas.width;
    const y = (i * 269) % canvas.height;
    const alpha = 0.03 + ((i * 7) % 5) / 100;
    context.fillStyle = `rgba(90, 80, 62, ${alpha})`;
    context.fillRect(x, y, 26 + (i % 5) * 9, 2);
  }
  // Fughe: una per lastra, sull'intera griglia.
  context.strokeStyle = JOINT;
  context.lineWidth = 3;
  for (let i = 0; i <= cells; i++) {
    const offset = i * size;
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset, canvas.height);
    context.moveTo(0, offset);
    context.lineTo(canvas.width, offset);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function stoneMaterial() {
  const map = stoneTexture();
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ffffff"),
    map,
    roughness: 0.95,
    metalness: 0,
  });
  if (map) map.repeat.set(3, 3);
  return material;
}

type Layout = {
  centerX: number;
  centerZ: number;
  halfX: number;
  halfZ: number;
  baseY: number;
  /** Lato della base del plastico. */
  side: number;
};

function layout(frame: StudioFrame): Layout {
  const width = Math.max(0.5, frame.maxX - frame.minX);
  const depth = Math.max(0.5, frame.maxZ - frame.minZ);
  const span = Math.max(width, depth);
  return {
    centerX: (frame.minX + frame.maxX) / 2,
    centerZ: (frame.minZ + frame.maxZ) / 2,
    halfX: width / 2,
    halfZ: depth / 2,
    baseY: frame.base ?? 0,
    side: span * 2.8,
  };
}

/**
 * Base del plastico: lastra di pietra su cui poggia il progetto. Il filo
 * inferiore è più scuro e rientrato: a luce radente il bordo legge come uno
 * spessore, non come una superficie tagliata.
 */
function baseSlab(place: Layout) {
  const group = new THREE.Group();
  group.name = "photo-base";
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(place.side, 0.22, place.side),
    stoneMaterial(),
  );
  slab.position.set(place.centerX, place.baseY - 0.11, place.centerZ);
  group.add(slab);
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(
      place.side - 0.12,
      0.05,
      place.side - 0.12,
    ),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color("#9d927e"),
      roughness: 1,
      metalness: 0,
    }),
  );
  plinth.position.set(place.centerX, place.baseY - 0.245, place.centerZ);
  group.add(plinth);
  return group;
}

/**
 * Muretto di cinta sul bordo della base: chiude la scena e disegna l'ombra.
 * Copertina e pilastrini d'angolo danno lo spessore di un muro da giardino
 * invece del filo di una scatola.
 */
function parapet(place: Layout) {
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PARAPET),
    roughness: 0.9,
    metalness: 0,
  });
  const capMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5eddf"),
    roughness: 0.8,
    metalness: 0,
  });
  const pierMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e6dcc9"),
    roughness: 0.9,
    metalness: 0,
  });
  const height = 0.46;
  const thickness = 0.16;
  const cap = 0.05;
  const group = new THREE.Group();
  group.name = "photo-parapet";
  const span = place.side;
  const sides: { size: [number, number, number]; at: [number, number] }[] = [
    { size: [span, height, thickness], at: [0, -span / 2 + thickness / 2] },
    { size: [span, height, thickness], at: [0, span / 2 - thickness / 2] },
    { size: [thickness, height, span], at: [-span / 2 + thickness / 2, 0] },
    { size: [thickness, height, span], at: [span / 2 - thickness / 2, 0] },
  ];
  for (const side of sides) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...side.size), material);
    mesh.position.set(
      place.centerX + side.at[0],
      place.baseY + height / 2,
      place.centerZ + side.at[1],
    );
    group.add(mesh);
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(side.size[0] + 0.05, cap, side.size[2] + 0.05),
      capMaterial,
    );
    top.position.set(
      place.centerX + side.at[0],
      place.baseY + height + cap / 2,
      place.centerZ + side.at[1],
    );
    group.add(top);
  }
  // Un pilastrino per angolo, appena più alto della copertina.
  const pier = 0.3;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(pier, height + 0.16, pier),
        pierMaterial,
      );
      post.position.set(
        place.centerX + (sx * span) / 2,
        place.baseY + (height + 0.16) / 2,
        place.centerZ + (sz * span) / 2,
      );
      group.add(post);
    }
  return group;
}

const trunkMaterial = () =>
  new THREE.MeshStandardMaterial({
    color: new THREE.Color(TRUNK),
    roughness: 1,
    metalness: 0,
  });

const leafMaterial = (tone: number) =>
  new THREE.MeshStandardMaterial({
    color: new THREE.Color(FOLIAGE[tone % FOLIAGE.length]),
    roughness: 1,
    metalness: 0,
  });

/** Tre masse sfalsate: la chioma non è una sfera sola. */
const CANOPY = [
  { x: 0, y: 0.15, z: 0, radius: 0.5, squash: 0.85 },
  { x: 0.3, y: 0.38, z: -0.18, radius: 0.32, squash: 0.9 },
  { x: -0.26, y: 0.3, z: 0.2, radius: 0.27, squash: 0.8 },
];

/**
 * Albero da plastico: olivo a masse tonde oppure cipresso a cono. Volutamente
 * stilizzato, come in un modello architettonico; la rotazione cambia la
 * sagoma fra un esemplare e l'altro.
 */
function tree(
  x: number,
  z: number,
  scale: number,
  tone: number,
  baseY: number,
  kind: "round" | "cypress",
) {
  const group = new THREE.Group();
  // Il cipresso resta scuro ma non nero: controluce sarebbe una sagoma piatta.
  const leaves = leafMaterial(kind === "cypress" ? tone + 1 : tone);
  const trunkHeight = (kind === "cypress" ? 0.9 : 1.8) * scale;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05 * scale, 0.09 * scale, trunkHeight, 8),
    trunkMaterial(),
  );
  trunk.position.set(0, trunkHeight / 2, 0);
  group.add(trunk);
  if (kind === "cypress") {
    const body = new THREE.Mesh(
      new THREE.ConeGeometry(0.34 * scale, 2.3 * scale, 10),
      leaves,
    );
    body.position.set(0, trunkHeight + 0.85 * scale, 0);
    group.add(body);
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.2 * scale, 1.1 * scale, 10),
      leaves,
    );
    tip.position.set(0, trunkHeight + 2.35 * scale, 0);
    group.add(tip);
  } else {
    for (const blob of CANOPY) {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(blob.radius * scale, 1),
        leaves,
      );
      mesh.position.set(
        blob.x * scale,
        trunkHeight + blob.y * scale,
        blob.z * scale,
      );
      mesh.scale.set(1, blob.squash, 1);
      group.add(mesh);
    }
  }
  group.position.set(x, baseY, z);
  group.rotation.y = (tone * 1.7) % Math.PI;
  group.name = `photo-tree-${kind}`;
  return group;
}

/** Cespuglio basso: tre masse schiacciate, per riempire il piede del muro. */
function bush(
  x: number,
  z: number,
  scale: number,
  tone: number,
  baseY: number,
) {
  const group = new THREE.Group();
  const leaves = leafMaterial(tone + 1);
  for (const [dx, dz, radius] of [
    [0, 0, 0.32],
    [0.24, 0.09, 0.2],
    [-0.2, -0.12, 0.17],
  ]) {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(radius * scale, 1),
      leaves,
    );
    mesh.position.set(dx * scale, radius * scale * 0.7, dz * scale);
    mesh.scale.set(1, 0.72, 1);
    group.add(mesh);
  }
  group.position.set(x, baseY, z);
  group.name = "photo-bush";
  return group;
}

/**
 * Vegetazione attorno alla base, fuori dall'ingombro del progetto: dentro il
 * riquadro ci sono le macchine e non si deve coprire niente. Cipressi e
 * cespugli rompono la fila di alberi tutti uguali.
 */
function planting(place: Layout) {
  const group = new THREE.Group();
  group.name = "photo-planting";
  const margin = 0.7;
  const reach = place.side / 2 - margin;
  const free = (x: number, z: number, margin: number) =>
    !(
      Math.abs(x - place.centerX) < place.halfX + margin &&
      Math.abs(z - place.centerZ) < place.halfZ + margin
    );
  const spots: [number, number, number, number, "round" | "cypress"][] = [
    [-1, -1, 1.25, 0, "round"],
    [1, -1, 1.05, 1, "round"],
    [-1, 1, 1.1, 2, "round"],
    [1, 1, 1.3, 1, "round"],
    [0, -1, 1.2, 1, "round"],
    [-0.38, -1, 0.88, 1, "cypress"],
    [0.38, -1, 0.8, 1, "cypress"],
  ];
  let tone = 0;
  for (const [sx, sz, scale, variant, kind] of spots) {
    const x = place.centerX + sx * reach;
    const z = place.centerZ + sz * reach;
    if (!free(x, z, margin)) continue;
    group.add(tree(x, z, scale, variant + tone++, place.baseY, kind));
  }
  // Cespugli al piede del muro, dentro la base ma fuori dal progetto.
  const bushReach = place.side / 2 - 1.05;
  const bushes: [number, number, number][] = [
    [-0.35, -1, 0.9],
    [0.35, -1, 0.75],
    [-1, 0.3, 0.85],
    [1, -0.3, 0.8],
    [-0.3, 1, 0.7],
    [0.4, 1, 0.9],
  ];
  let bushTone = 0;
  for (const [sx, sz, scale] of bushes) {
    const x = place.centerX + sx * bushReach;
    const z = place.centerZ + sz * bushReach;
    if (!free(x, z, 0.5)) continue;
    group.add(bush(x, z, scale, bushTone++, place.baseY));
  }
  return group;
}

export function createStudioSet(frame: StudioFrame): StudioSet | null {
  const backdrop = backdropTexture();
  if (!backdrop) return null;
  const place = layout(frame);
  const objects: THREE.Object3D[] = [
    baseSlab(place),
    parapet(place),
    planting(place),
  ];
  return {
    backdrop,
    objects,
    dispose: () => {
      backdrop.dispose();
      for (const object of objects) {
        object.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          for (const material of materials) {
            const mapped = material as THREE.MeshStandardMaterial;
            mapped.map?.dispose();
            material.dispose();
          }
        });
      }
    },
  };
}

/**
 * Monta il set sulla scena e restituisce il ripristino. Va chiamato **prima**
 * di `setScene` del tracer: la scena tracciata è quella fotografata, e il
 * tracer la cattura a quel punto.
 */
export function enterStudioSet(scene: THREE.Scene, set: StudioSet) {
  const previousBackground = scene.background;
  // Solo lo sfondo: l'ambiente resta quello del sole scelto dall'operatore, così
  // la luce che entra dalle finestre non cambia con la cornice.
  scene.background = set.backdrop;
  for (const object of set.objects) scene.add(object);
  return () => {
    for (const object of set.objects) scene.remove(object);
    scene.background = previousBackground;
  };
}
