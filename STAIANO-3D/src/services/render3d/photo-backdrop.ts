"use client";

import * as THREE from "three";

/**
 * Set della foto F4: la casa è un modello appoggiato su un tavolo da studio,
 * fotografato contro una parete di carta. Senza, l'edificio galleggia in un
 * vuoto grigio: sembra uno screenshot, non una fotografia.
 *
 * Sfondo e piano sono anche luce (ambiente e rimbalzo), quindi restano caldi e
 * chiari come la carta della cornice, senza tingere i materiali del progetto.
 */
export type StudioSet = {
  backdrop: THREE.Texture;
  table: THREE.Mesh;
  dispose: () => void;
};

// Fondo leggermente freddo, piano d'appoggio caldo: il modello si stacca come
// su un set fotografico, senza tingere i materiali del progetto.
const PAPER_TOP = "#eef1f2";
const PAPER_HORIZON = "#e2dcd0";
const TABLE = "#f0e9dc";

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

/** Ingombro del progetto: lo stesso riquadro che inquadra la camera. */
export type StudioFrame = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  base?: number;
};

/**
 * Piano d'appoggio sotto il modello: raccoglie l'ombra del sole, che è quello che
 * dà peso all'edificio. La quota sta appena sotto la base del progetto, così non
 * attraversa nulla.
 */
function tableMesh(frame: StudioFrame) {
  const centerX = (frame.minX + frame.maxX) / 2;
  const centerZ = (frame.minZ + frame.maxZ) / 2;
  const span = Math.max(frame.maxX - frame.minX, frame.maxZ - frame.minZ, 4);
  const geometry = new THREE.PlaneGeometry(span * 14, span * 14);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(TABLE),
    roughness: 1,
    metalness: 0,
  });
  material.name = "photo-table";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centerX, (frame.base ?? 0) - 0.01, centerZ);
  mesh.receiveShadow = true;
  mesh.name = "photo-table";
  return mesh;
}

export function createStudioSet(frame: StudioFrame): StudioSet | null {
  const backdrop = backdropTexture();
  if (!backdrop) return null;
  const table = tableMesh(frame);
  return {
    backdrop,
    table,
    dispose: () => {
      backdrop.dispose();
      table.geometry.dispose();
      (table.material as THREE.Material).dispose();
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
  scene.add(set.table);
  return () => {
    scene.remove(set.table);
    scene.background = previousBackground;
  };
}
