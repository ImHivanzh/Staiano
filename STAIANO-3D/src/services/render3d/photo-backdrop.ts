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
const JOINT = "#c2b49d";
const PARAPET = "#eee6d8";
const FOLIAGE = ["#6a7c5d", "#80916d", "#5f7154"];
const TRUNK = "#7a644e";
const SOIL = "#5f5142";
const CURB = "#ded5c3";
const HEDGE = ["#5a6d50", "#687b5e", "#4f6248"];
const LAVENDER = ["#8a85a0", "#9791ab"];
const TERRACOTTA = "#b4704f";
const TERRACOTTA_DARK = "#945a3d";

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
  const rows = 8;
  const columns = 4;
  const tileWidth = canvas.width / columns;
  const tileHeight = canvas.height / rows;
  const horizontalJoints: number[] = [];
  const verticalJoints: { x: number; y: number; height: number }[] = [];
  for (let row = 0; row < rows; row++) {
    const shift = (row % 2) * (tileWidth / 2);
    for (let column = -1; column <= columns; column++) {
      const x = column * tileWidth + shift;
      const y = row * tileHeight;
      if (x + tileWidth <= 0 || x >= canvas.width) continue;
      const columnIndex = ((column % columns) + columns) % columns;
      const tone = ((row * 7 + columnIndex * 13) % 7) - 3;
      context.fillStyle = `hsl(38 15% ${67 + tone * 0.7}%)`;
      context.fillRect(x, y, tileWidth, tileHeight);
      const sheen = context.createRadialGradient(
        x + tileWidth * 0.32,
        y + tileHeight * 0.28,
        tileWidth * 0.04,
        x + tileWidth * 0.5,
        y + tileHeight * 0.5,
        tileWidth * 0.8,
      );
      sheen.addColorStop(0, "rgba(255, 250, 238, 0.12)");
      sheen.addColorStop(1, "rgba(78, 65, 48, 0.07)");
      context.fillStyle = sheen;
      context.fillRect(x, y, tileWidth, tileHeight);
      verticalJoints.push({ x, y, height: tileHeight });
    }
    horizontalJoints.push(row * tileHeight);
  }
  // Venature e granelli: il lastrone non è una superficie stampata.
  for (let i = 0; i < 2800; i++) {
    const x = (i * 137) % canvas.width;
    const y = (i * 269) % canvas.height;
    const alpha = 0.025 + ((i * 7) % 6) / 120;
    context.fillStyle = `rgba(86, 75, 58, ${alpha})`;
    context.fillRect(x, y, 18 + (i % 7) * 7, 1 + (i % 2));
  }
  // Macchie di usura: chiazze larghe e tenui, non rumore uniforme.
  for (let i = 0; i < 54; i++) {
    const x = (i * 197 + 40) % canvas.width;
    const y = (i * 331 + 70) % canvas.height;
    const radius = 24 + (i % 9) * 9;
    const stain = context.createRadialGradient(x, y, 0, x, y, radius);
    stain.addColorStop(0, `rgba(96, 83, 62, ${0.035 + (i % 4) * 0.012})`);
    stain.addColorStop(1, "rgba(96, 83, 62, 0)");
    context.fillStyle = stain;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  // Fughe sfalsate: ombra scura e filo di luce sul bordo smussato.
  const joint = (x: number, y: number, width: number, height: number) => {
    context.fillStyle = JOINT;
    context.fillRect(x, y, width, height);
    context.fillStyle = "rgba(255, 250, 238, 0.18)";
    if (width > height) context.fillRect(x, y + height, width, 1);
    else context.fillRect(x + width, y, 1, height);
  };
  for (const y of horizontalJoints) joint(0, y, canvas.width, 2);
  for (const entry of verticalJoints) joint(entry.x, entry.y, 2, entry.height);
  // Muschio ed erba nelle fughe: pochi grani verdi, solo sul giunto.
  for (let i = 0; i < 150; i++) {
    if (i % 2 === 0) {
      const y = horizontalJoints[i % horizontalJoints.length];
      const x = (i * 211) % canvas.width;
      context.fillStyle = `rgba(88, 96, 70, ${0.1 + (i % 3) * 0.05})`;
      context.fillRect(x, y + 2, 2 + (i % 2), 1);
    } else {
      const entry = verticalJoints[(i * 13) % verticalJoints.length];
      if (entry.x < 0 || entry.x >= canvas.width) continue;
      const y = entry.y + ((i * 29) % entry.height);
      context.fillStyle = `rgba(88, 96, 70, ${0.1 + (i % 3) * 0.05})`;
      context.fillRect(entry.x + 2, y, 1, 2 + (i % 2));
    }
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

function surfaceTexture(
  size: number,
  draw: (context: CanvasRenderingContext2D, size: number) => void,
  repeat: [number, number] = [1, 1],
) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;
  draw(context, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.needsUpdate = true;
  return texture;
}

function foliageTexture() {
  return surfaceTexture(
    256,
    (context, size) => {
      context.fillStyle = "#f2f2f2";
      context.fillRect(0, 0, size, size);
      for (let i = 0; i < 560; i++) {
        const x = (i * 73 + ((i * 31) % 97)) % size;
        const y = (i * 149 + ((i * 17) % 89)) % size;
        const length = 2.4 + (i % 6) * 0.8;
        const shade = 190 + ((i * 37) % 66);
        context.save();
        context.translate(x, y);
        context.rotate(((i * 53) % 360) * (Math.PI / 180));
        context.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.75)`;
        context.beginPath();
        context.ellipse(0, 0, length, length * 0.42, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
    },
    [3, 2],
  );
}

function barkTexture() {
  return surfaceTexture(
    256,
    (context, size) => {
      context.fillStyle = "#f1ebe3";
      context.fillRect(0, 0, size, size);
      for (let i = 0; i < 280; i++) {
        const x = (i * 29) % size;
        const width = 1 + (i % 4);
        const shade = 118 + ((i * 23) % 114);
        context.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${0.22 + (i % 5) * 0.08})`;
        context.fillRect(x, 0, width, size);
      }
      for (let i = 0; i < 90; i++) {
        const x = (i * 71) % size;
        const y = (i * 113) % size;
        context.fillStyle = `rgba(90, 74, 58, ${0.12 + (i % 4) * 0.05})`;
        context.fillRect(x, y, 10 + (i % 6) * 4, 1 + (i % 2));
      }
    },
    [2, 3],
  );
}

function terracottaTexture() {
  return surfaceTexture(
    256,
    (context, size) => {
      context.fillStyle = "#f6ede4";
      context.fillRect(0, 0, size, size);
      for (let i = 0; i < 150; i++) {
        const x = (i * 89 + 30) % size;
        const y = (i * 151 + 20) % size;
        const radius = 8 + (i % 7) * 5;
        const patch = context.createRadialGradient(x, y, 0, x, y, radius);
        patch.addColorStop(0, `rgba(166, 112, 80, ${0.05 + (i % 4) * 0.025})`);
        patch.addColorStop(1, "rgba(166, 112, 80, 0)");
        context.fillStyle = patch;
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }
      for (let i = 0; i < 24; i++) {
        const y = (i * 37) % size;
        context.fillStyle = `rgba(120, 76, 52, ${0.04 + (i % 3) * 0.02})`;
        context.fillRect(0, y, size, 1 + (i % 2));
      }
    },
    [1.5, 1],
  );
}

function soilTexture() {
  return surfaceTexture(
    256,
    (context, size) => {
      context.fillStyle = "#cdc2b4";
      context.fillRect(0, 0, size, size);
      for (let i = 0; i < 1900; i++) {
        const x = (i * 61 + 17) % size;
        const y = (i * 127 + 43) % size;
        const shade = 60 + ((i * 31) % 120);
        context.fillStyle = `rgba(${shade}, ${shade - 8}, ${shade - 18}, ${0.2 + (i % 4) * 0.12})`;
        context.fillRect(x, y, 1 + (i % 3), 1 + (i % 2));
      }
      for (let i = 0; i < 60; i++) {
        const x = (i * 97) % size;
        const y = (i * 173) % size;
        context.fillStyle = `rgba(58, 48, 38, ${0.12 + (i % 3) * 0.05})`;
        context.beginPath();
        context.ellipse(x, y, 3 + (i % 4), 2 + (i % 3), 0, 0, Math.PI * 2);
        context.fill();
      }
    },
    [3, 6],
  );
}

function plasterTexture() {
  return surfaceTexture(256, (context, size) => {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    for (let i = 0; i < 620; i++) {
      const x = (i * 83 + 11) % size;
      const y = (i * 191 + 23) % size;
      const shade = 150 + ((i * 41) % 90);
      context.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 10}, ${0.015 + (i % 3) * 0.012})`;
      context.fillRect(x, y, 2 + (i % 5), 2 + (i % 3));
    }
    for (let i = 0; i < 26; i++) {
      const x = (i * 113 + 60) % size;
      const y = (i * 211 + 40) % size;
      const radius = 18 + (i % 8) * 10;
      const stain = context.createRadialGradient(x, y, 0, x, y, radius);
      stain.addColorStop(0, `rgba(128, 116, 98, ${0.02 + (i % 3) * 0.012})`);
      stain.addColorStop(1, "rgba(128, 116, 98, 0)");
      context.fillStyle = stain;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  });
}

function organicGeometry(
  geometry: THREE.BufferGeometry,
  seed: number,
  amount: number,
) {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const grain =
      Math.sin(point.x * 6.7 + seed * 1.9) *
      Math.sin(point.y * 5.1 - seed * 2.3) *
      Math.sin(point.z * 7.3 + seed * 0.7);
    const jitter = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    const noise = jitter - Math.floor(jitter);
    point.multiplyScalar(1 + amount * grain + (noise - 0.5) * amount * 0.5);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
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
    new THREE.BoxGeometry(place.side - 0.12, 0.05, place.side - 0.12),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color("#9d927e"),
      map: plasterTexture(),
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
    map: plasterTexture(),
    roughness: 0.9,
    metalness: 0,
  });
  const capMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5eddf"),
    map: plasterTexture(),
    roughness: 0.8,
    metalness: 0,
  });
  const pierMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e6dcc9"),
    map: plasterTexture(),
    roughness: 0.9,
    metalness: 0,
  });
  const baseMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d9cfbd"),
    map: plasterTexture(),
    roughness: 1,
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
    const course = new THREE.Mesh(
      new THREE.BoxGeometry(
        side.size[0] + (side.size[0] === thickness ? 0.03 : 0.02),
        0.06,
        side.size[2] + (side.size[2] === thickness ? 0.03 : 0.02),
      ),
      baseMaterial,
    );
    course.position.set(
      place.centerX + side.at[0],
      place.baseY + 0.03,
      place.centerZ + side.at[1],
    );
    group.add(course);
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
    map: barkTexture(),
    roughness: 1,
    metalness: 0,
  });

const leafMaterial = (tone: number) =>
  new THREE.MeshStandardMaterial({
    color: new THREE.Color(FOLIAGE[tone % FOLIAGE.length]),
    map: foliageTexture(),
    roughness: 1,
    metalness: 0,
  });

function hash(index: number) {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Albero da plastico: olivo a grappoli fogliari oppure cipresso a colonna.
 * Volutamente stilizzato, come in un modello architettonico; la rotazione
 * cambia la sagoma fra un esemplare e l'altro.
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
  const trunkHeight = (kind === "cypress" ? 0.9 : 1.8) * scale;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045 * scale, 0.1 * scale, trunkHeight, 12, 2),
    trunkMaterial(),
  );
  trunk.position.set(0, trunkHeight / 2, 0);
  group.add(trunk);
  if (kind === "round") {
    const branches = trunkMaterial();
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + tone * 0.8;
      const direction = new THREE.Vector3(
        Math.cos(angle) * 0.55,
        0.85,
        Math.sin(angle) * 0.55,
      ).normalize();
      const length = 0.62 * scale;
      const branch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015 * scale, 0.032 * scale, length, 7),
        branches,
      );
      branch.position.set(
        direction.x * length * 0.5,
        trunkHeight + direction.y * length * 0.5,
        direction.z * length * 0.5,
      );
      branch.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction,
      );
      group.add(branch);
    }
  }
  if (kind === "cypress") {
    const leaves = leafMaterial(tone + 1);
    const body = new THREE.Mesh(
      organicGeometry(
        new THREE.ConeGeometry(0.34 * scale, 2.3 * scale, 14, 4),
        tone + 3,
        0.07,
      ),
      leaves,
    );
    body.position.set(0, trunkHeight + 0.85 * scale, 0);
    group.add(body);
    const tip = new THREE.Mesh(
      organicGeometry(
        new THREE.ConeGeometry(0.2 * scale, 1.1 * scale, 12, 3),
        tone + 7,
        0.08,
      ),
      leaves,
    );
    tip.position.set(0, trunkHeight + 2.35 * scale, 0);
    group.add(tip);
  } else {
    const clump = organicGeometry(
      new THREE.IcosahedronGeometry(1, 1),
      tone + 2,
      0.16,
    );
    const leaves = [
      leafMaterial(tone),
      leafMaterial(tone + 1),
      leafMaterial(tone + 2),
    ];
    const core = new THREE.Mesh(clump, leaves[0]);
    core.position.set(0, trunkHeight + 0.42 * scale, 0);
    core.scale.set(0.4 * scale, 0.32 * scale, 0.4 * scale);
    group.add(core);
    const clusters = 24;
    for (let i = 0; i < clusters; i++) {
      const t = (i + 0.5) / clusters;
      const phi = Math.acos(1 - 2 * t);
      const theta = i * 2.399963 + tone * 0.9;
      const jitter = 0.8 + hash(i + tone) * 0.35;
      const size = (0.17 + hash(i * 3 + tone) * 0.07) * scale;
      const mesh = new THREE.Mesh(clump, leaves[i % 3]);
      mesh.position.set(
        Math.sin(phi) * Math.cos(theta) * 0.52 * scale * jitter,
        trunkHeight + 0.42 * scale + Math.cos(phi) * 0.33 * scale * jitter,
        Math.sin(phi) * Math.sin(theta) * 0.52 * scale * jitter,
      );
      mesh.scale.set(size, size * 0.86, size);
      mesh.rotation.set(hash(i) * Math.PI, hash(i + 5) * Math.PI, 0);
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
  const clump = organicGeometry(
    new THREE.IcosahedronGeometry(1, 2),
    tone + 5,
    0.15,
  );
  for (const [dx, dz, radius] of [
    [0, 0, 0.32],
    [0.24, 0.09, 0.2],
    [-0.2, -0.12, 0.17],
  ]) {
    const mesh = new THREE.Mesh(clump, leaves);
    mesh.position.set(dx * scale, radius * scale * 0.7, dz * scale);
    mesh.scale.set(radius * scale, radius * scale * 0.72, radius * scale);
    mesh.rotation.y = tone * 0.9 + dx * 3;
    group.add(mesh);
  }
  group.position.set(x, baseY, z);
  group.name = "photo-bush";
  return group;
}

type Bed = { x: number; z: number; width: number; length: number };

function bedLayout(place: Layout): Bed[] {
  const width = Math.min(1.1, Math.max(0.62, place.side * 0.055));
  const length = place.side * 0.3;
  const offset = place.side / 2 - 0.16 - 0.35 - width / 2;
  return [-1, 1].map((sign) => ({
    x: place.centerX + sign * offset,
    z: place.centerZ,
    width,
    length,
  }));
}

function gardenBed(place: Layout, bed: Bed, index: number) {
  const group = new THREE.Group();
  group.name = "photo-bed";
  const y = place.baseY;
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(bed.width, 0.07, bed.length),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(SOIL),
      map: soilTexture(),
      roughness: 1,
      metalness: 0,
    }),
  );
  soil.position.set(bed.x, y + 0.035, bed.z);
  group.add(soil);
  const curbMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(CURB),
    map: plasterTexture(),
    roughness: 0.9,
    metalness: 0,
  });
  const rail = (width: number, depth: number, x: number, z: number) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.11, depth),
      curbMaterial,
    );
    mesh.position.set(x, y + 0.055, z);
    group.add(mesh);
  };
  const t = 0.07;
  rail(bed.width + t * 2, t, bed.x, bed.z - bed.length / 2 - t / 2);
  rail(bed.width + t * 2, t, bed.x, bed.z + bed.length / 2 + t / 2);
  rail(t, bed.length, bed.x - bed.width / 2 - t / 2, bed.z);
  rail(t, bed.length, bed.x + bed.width / 2 + t / 2, bed.z);

  const clumps = Math.max(3, Math.round(bed.length / 0.5));
  const radius = Math.min(0.34, bed.width * 0.4);
  const clump = organicGeometry(
    new THREE.IcosahedronGeometry(1, 2),
    index + 4,
    0.15,
  );
  for (let i = 0; i < clumps; i++) {
    const along = bed.z - bed.length / 2 + ((i + 0.5) * bed.length) / clumps;
    const mesh = new THREE.Mesh(
      clump,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(HEDGE[(i + index) % HEDGE.length]),
        map: foliageTexture(),
        roughness: 1,
        metalness: 0,
      }),
    );
    mesh.position.set(
      bed.x + Math.sin(i * 1.7 + index) * 0.035,
      y + 0.15 + radius * 0.55,
      along + Math.cos(i * 2.1 + index) * 0.03,
    );
    mesh.scale.set(radius * 1.15, radius * 0.95, radius * 1.55);
    mesh.rotation.set((i % 3) * 0.35, (i * 1.3) % (Math.PI * 2), (i % 2) * 0.4);
    group.add(mesh);
  }

  const toward = Math.sign(place.centerX - bed.x) || 1;
  const edgeX = bed.x + toward * (bed.width / 2 - 0.1);
  const tufts = Math.max(2, Math.round(bed.length / 0.8));
  for (let i = 0; i < tufts; i++) {
    const along = bed.z - bed.length / 2 + ((i + 0.5) * bed.length) / tufts;
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(LAVENDER[(i + index) % LAVENDER.length]),
      roughness: 1,
      metalness: 0,
    });
    for (let k = 0; k < 3; k++) {
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.05, 0.2, 5),
        material,
      );
      spike.position.set(
        edgeX + ((k % 2) - 0.5) * 0.12,
        y + 0.15,
        along + (k - 1) * 0.1,
      );
      group.add(spike);
    }
  }
  return group;
}

function pot(x: number, z: number, scale: number, tone: number, baseY: number) {
  const group = new THREE.Group();
  group.name = "photo-pot";
  const terracotta = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TERRACOTTA),
    map: terracottaTexture(),
    roughness: 0.95,
    metalness: 0,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TERRACOTTA_DARK),
    map: terracottaTexture(),
    roughness: 0.95,
    metalness: 0,
  });
  const soil = new THREE.MeshStandardMaterial({
    color: new THREE.Color(SOIL),
    map: soilTexture(),
    roughness: 1,
    metalness: 0,
  });
  const saucer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34 * scale, 0.35 * scale, 0.035 * scale, 24),
    dark,
  );
  saucer.position.y = 0.0175 * scale;
  group.add(saucer);
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26 * scale, 0.18 * scale, 0.4 * scale, 24, 3),
    terracotta,
  );
  body.position.y = 0.2 * scale;
  group.add(body);
  const lip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.285 * scale, 0.285 * scale, 0.07 * scale, 24),
    dark,
  );
  lip.position.y = 0.4 * scale;
  group.add(lip);
  const fill = new THREE.Mesh(
    new THREE.CylinderGeometry(0.245 * scale, 0.245 * scale, 0.02 * scale, 24),
    soil,
  );
  fill.position.y = 0.442 * scale;
  group.add(fill);
  const shrub = new THREE.Mesh(
    organicGeometry(new THREE.IcosahedronGeometry(1, 2), tone + 11, 0.16),
    leafMaterial(tone),
  );
  shrub.position.y = 0.68 * scale;
  shrub.scale.set(0.3 * scale, 0.255 * scale, 0.3 * scale);
  group.add(shrub);
  const leaves = leafMaterial(tone + 1);
  const lobeGeometry = organicGeometry(
    new THREE.IcosahedronGeometry(1, 1),
    tone + 13,
    0.18,
  );
  for (const [dx, dy, dz, size] of [
    [0.16, 0.58, 0.1, 0.16],
    [-0.13, 0.6, -0.12, 0.14],
    [0.04, 0.74, -0.07, 0.12],
  ]) {
    const lobe = new THREE.Mesh(lobeGeometry, leaves);
    lobe.position.set(dx * scale, dy * scale, dz * scale);
    lobe.scale.set(size * scale, size * 0.8 * scale, size * scale);
    group.add(lobe);
  }
  group.position.set(x, baseY, z);
  group.rotation.y = tone * 0.8;
  return group;
}

function terracottaPots(place: Layout) {
  const group = new THREE.Group();
  group.name = "photo-pots";
  const off = 0.55;
  const forward = 0.35;
  const inset = 0.55;
  const spots: [number, number, number][] = [
    [
      place.centerX - place.halfX - off,
      place.centerZ + place.halfZ + forward,
      1,
    ],
    [
      place.centerX + place.halfX + off,
      place.centerZ + place.halfZ + forward,
      0.86,
    ],
  ];
  let tone = 0;
  for (const [x, z, scale] of spots) {
    if (Math.abs(x - place.centerX) > place.side / 2 - inset) continue;
    if (Math.abs(z - place.centerZ) > place.side / 2 - inset) continue;
    group.add(pot(x, z, scale, tone++, place.baseY));
  }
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
    [-0.72, 1, 0.85],
    [0.72, -1, 0.8],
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
    ...bedLayout(place).map((bed, index) => gardenBed(place, bed, index)),
    terracottaPots(place),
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
