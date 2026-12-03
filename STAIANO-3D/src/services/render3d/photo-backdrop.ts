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
const STONE = "#c6bca7";
const JOINT = "#bdb19c";
const PARAPET = "#eee6d8";
const FOLIAGE = ["#556a4a", "#687c55", "#48583e"];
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

/** Lastre di pietra con fughe: la pavimentazione della base del plastico. */
function stoneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = STONE;
  context.fillRect(0, 0, 512, 512);
  // Venature appena percettibili, sempre con lo stesso disegno.
  for (let i = 0; i < 260; i++) {
    const x = (i * 137) % 512;
    const y = (i * 269) % 512;
    const alpha = 0.03 + ((i * 7) % 5) / 100;
    context.fillStyle = `rgba(90, 80, 62, ${alpha})`;
    context.fillRect(x, y, 26 + (i % 5) * 9, 2);
  }
  // Fughe: quattro lastre per lato.
  context.strokeStyle = JOINT;
  context.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const offset = (i * 512) / 4;
    context.beginPath();
    context.moveTo(offset, 0);
    context.lineTo(offset, 512);
    context.moveTo(0, offset);
    context.lineTo(512, offset);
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
  if (map) map.repeat.set(8, 8);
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

/** Base del plastico: lastra di pietra su cui poggia il progetto. */
function baseSlab(place: Layout) {
  const material = stoneMaterial();
  const geometry = new THREE.BoxGeometry(place.side, 0.22, place.side);
  const slab = new THREE.Mesh(geometry, material);
  slab.position.set(place.centerX, place.baseY - 0.11, place.centerZ);
  slab.name = "photo-base";
  return slab;
}

/** Muretto di cinta sul bordo della base: chiude la scena e disegna l'ombra. */
function parapet(place: Layout) {
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PARAPET),
    roughness: 0.9,
    metalness: 0,
  });
  const height = 0.46;
  const thickness = 0.16;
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
    const geometry = new THREE.BoxGeometry(...side.size);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      place.centerX + side.at[0],
      place.baseY + height / 2,
      place.centerZ + side.at[1],
    );
    group.add(mesh);
  }
  return group;
}

/**
 * Albero da plastico: tronco sottile e due masse di chioma. Volutamente
 * stilizzato, come in un modello architettonico.
 */
function tree(
  x: number,
  z: number,
  scale: number,
  tone: number,
  baseY: number,
) {
  const group = new THREE.Group();
  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TRUNK),
    roughness: 1,
    metalness: 0,
  });
  const leafMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(FOLIAGE[tone % FOLIAGE.length]),
    roughness: 1,
    metalness: 0,
  });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05 * scale, 0.08 * scale, 1.9 * scale, 8),
    trunkMaterial,
  );
  trunk.position.set(x, baseY + 0.95 * scale, z);
  group.add(trunk);
  const canopy = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.52 * scale, 1),
    leafMaterial,
  );
  canopy.position.set(x, baseY + 2.0 * scale, z);
  canopy.scale.set(1, 0.82, 1);
  group.add(canopy);
  const top = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.34 * scale, 1),
    leafMaterial,
  );
  top.position.set(x + 0.18 * scale, baseY + 2.42 * scale, z - 0.12 * scale);
  group.add(top);
  group.name = "photo-tree";
  return group;
}

/**
 * Vegetazione agli angoli della base, fuori dall'ingombro del progetto: dentro
 * il riquadro ci sono le macchine e non si deve coprire niente.
 */
function planting(frame: StudioFrame, place: Layout) {
  const group = new THREE.Group();
  group.name = "photo-planting";
  const margin = 0.7;
  const spots: [number, number, number, number][] = [
    [-1, -1, 1.25, 0],
    [1, -1, 1.05, 1],
    [-1, 1, 1.1, 2],
    [1, 1, 1.3, 1],
    [0, -1, 1.35, 2],
  ];
  let tone = 0;
  for (const [sx, sz, scale, variant] of spots) {
    const reach = place.side / 2 - margin;
    const x = place.centerX + sx * reach;
    const z = place.centerZ + sz * reach;
    const insideX = Math.abs(x - place.centerX) < place.halfX + margin;
    const insideZ = Math.abs(z - place.centerZ) < place.halfZ + margin;
    if (insideX && insideZ) continue;
    group.add(tree(x, z, scale, variant + tone++, place.baseY));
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
    planting(frame, place),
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
