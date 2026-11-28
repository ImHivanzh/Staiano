import * as THREE from "three";
import type { Point } from "@/schemas/project";

/** Follow the measured footprint instead of placing the model on a rectangular plinth. */
export function foundationGeometry(polygon: Point[]) {
  const shape = new THREE.Shape(
    polygon.map((p) => new THREE.Vector2(p.x, -p.y)),
  );
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.28,
    bevelEnabled: false,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -0.337, 0);
  return geometry;
}

/** Metri di terreno per ogni lato, in multipli della dimensione del modello. */
export const GROUND_EXTENT = 16;

/**
 * Terreno senza ripetizioni: una corona di ghiaia chiara attorno alla casa, poi
 * prato (vista 3D) o asfalto (render del dossier, ambientazione urbana). Una sola
 * immagine, quindi nessun moiré.
 */
export type GroundKind = "garden" | "paved";
export function groundTexture(kind: GroundKind = "garden") {
  const size = 256,
    pixels = new Uint8Array(size * size * 4);
  // [distanza dal centro in unità di lato, colore sRGB]
  const garden: [number, [number, number, number]][] = [
    [0, [196, 189, 174]],
    [0.05, [192, 185, 170]],
    [0.075, [136, 168, 96]],
    [0.17, [124, 160, 84]],
    [0.32, [140, 170, 104]],
    [0.5, [150, 178, 120]],
  ];
  const paved: [number, [number, number, number]][] = [
    [0, [214, 212, 207]],
    [0.05, [207, 205, 200]],
    [0.075, [186, 185, 181]],
    [0.17, [170, 170, 167]],
    [0.32, [148, 149, 148]],
    [0.5, [140, 141, 141]],
  ];
  const stops = kind === "paved" ? paved : garden;
  const at = (r: number) => {
    for (let i = 1; i < stops.length; i++)
      if (r <= stops[i][0]) {
        const [r0, c0] = stops[i - 1],
          [r1, c1] = stops[i];
        const t = (r - r0) / (r1 - r0);
        const k = t * t * (3 - 2 * t);
        return c0.map((v, j) => v + (c1[j] - v) * k);
      }
    return stops[stops.length - 1][1];
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5,
        dy = (y + 0.5) / size - 0.5;
      const r = Math.hypot(dx, dy);
      const grain = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      const noise = (grain - Math.floor(grain) - 0.5) * 5;
      const [cr, cg, cb] = at(r);
      // Oltre il prato il terreno diventa trasparente e lascia vedere l'orizzonte del cielo.
      const fade = Math.min(1, Math.max(0, (0.48 - r) / 0.2));
      pixels.set(
        [
          cr + noise,
          cg + noise,
          cb + noise,
          255 * fade * fade * (3 - 2 * fade),
        ],
        (y * size + x) * 4,
      );
    }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Microdettaglio del terreno, ripetuto: la ghiaia/prato sotto il sole ha una
 * grana che il solo gradiente radiale non mostra. Rumore periodico, quindi
 * nessuna cucitura visibile fra una mattonella e l'altra.
 */
export function groundDetailTexture(repeat: number) {
  const size = 128,
    cells = 16,
    data = new Uint8Array(size * size * 4);
  const lattice = (i: number, j: number) => {
    const value =
      Math.sin((i % cells) * 127.1 + (j % cells) * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const sample = (x: number, y: number) => {
    const gx = (x / size) * cells,
      gy = (y / size) * cells,
      x0 = Math.floor(gx),
      y0 = Math.floor(gy),
      tx = gx - x0,
      ty = gy - y0,
      smooth = (t: number) => t * t * (3 - 2 * t),
      a = lattice(x0, y0),
      b = lattice(x0 + 1, y0),
      c = lattice(x0, y0 + 1),
      d = lattice(x0 + 1, y0 + 1);
    const top = a + (b - a) * smooth(tx),
      bottom = c + (d - c) * smooth(tx);
    return top + (bottom - top) * smooth(ty);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const coarse = sample(x, y),
        fine = sample(x * 3.1 + 41, y * 3.1 + 17),
        height = Math.round((coarse * 0.7 + fine * 0.3) * 255);
      data.set([height, height, height, 255], (y * size + x) * 4);
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
