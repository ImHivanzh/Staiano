import * as THREE from "three";
import type { PlenumConnectionSide } from "@/domain/ducted/attached-plenums";

export type PlenumOpening = { side: PlenumConnectionSide } & ({ radius: number } | { width: number; height: number });
export type PlenumShellPort = { side: PlenumConnectionSide; x: number; y: number; z: number; radius: number };

/** Sheet-metal face with round openings; coordinates are centred on the face. */
export function plenumFaceGeometry(width: number, height: number, holes: readonly { x: number; y: number; radius: number }[], opening?: { width: number; height: number }) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -height / 2);
  shape.lineTo(width / 2, -height / 2);
  shape.lineTo(width / 2, height / 2);
  shape.lineTo(-width / 2, height / 2);
  shape.closePath();
  for (const { x, y, radius } of holes) {
    if (radius <= 0 || Math.abs(x) + radius > width / 2 || Math.abs(y) + radius > height / 2) continue;
    const hole = new THREE.Path();
    hole.absarc(x, y, radius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  if (opening && opening.width > 0 && opening.height > 0 && opening.width < width && opening.height < height) {
    const x = opening.width / 2, y = opening.height / 2;
    const hole = new THREE.Path();
    hole.moveTo(-x, -y); hole.lineTo(-x, y); hole.lineTo(x, y); hole.lineTo(x, -y); hole.closePath();
    shape.holes.push(hole);
  }
  // Thickness grows inward so the saved enclosure dimensions remain the outside dimensions.
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: .0015, bevelEnabled: false, curveSegments: 40, steps: 1 });
  geometry.translate(0, 0, -.0015);
  geometry.clearGroups();
  const normals = geometry.getAttribute("normal");
  for (let i = 0; i < normals.count; i += 3) {
    const material = normals.getZ(i) > .99 ? 0 : 1;
    const previous = geometry.groups.at(-1);
    if (previous?.materialIndex === material) previous.count += 3;
    else geometry.addGroup(i, 3, material);
  }
  return geometry;
}

/**
 * Dimensioni della faccia sugli assi del foro. A parete in verticale la
 * bocchetta ruota di 90° (`wallVertical`): gli assi si scambiano.
 */
export function plenumOpeningFaceMm(input: {
  side: PlenumConnectionSide;
  faceWidthMm: number;
  faceHeightMm: number;
  wallVertical?: boolean;
}) {
  return input.side === "front" && input.wallVertical
    ? { widthMm: input.faceHeightMm, heightMm: input.faceWidthMm }
    : { widthMm: input.faceWidthMm, heightMm: input.faceHeightMm };
}

/**
 * Foro del plenum attaccato alla bocchetta, clampato sulla faccia: senza
 * clamp il collo sporge oltre il perimetro quando il corpo è più profondo
 * della faccia (EDLS 149 mm su faccia da 90 mm).
 */
export function attachedPlenumInlet(input: {
  side: PlenumConnectionSide;
  plenumWidthMm: number;
  /** Profondità in pianta (`bottom`) o altezza (`front`) del corpo, mm. */
  plenumCrossMm: number;
  /** Dimensioni della faccia lungo gli assi del foro, mm. */
  faceWidthMm: number;
  faceHeightMm: number;
  circular: boolean;
  nominalDiameterMm?: number | null;
}): PlenumOpening | null {
  if (input.circular) {
    if (!input.nominalDiameterMm) return null;
    const radius = Math.min(
      input.nominalDiameterMm / 2000,
      (input.faceWidthMm - 12) / 2000,
      (input.faceHeightMm - 12) / 2000,
    );
    return radius > 0 ? { side: input.side, radius } : null;
  }
  return {
    side: input.side,
    width: Math.max(
      0.001,
      Math.min(input.plenumWidthMm / 1000 - 0.024, input.faceWidthMm / 1000 - 0.012),
    ),
    height: Math.max(
      0.001,
      Math.min(
        input.plenumCrossMm / 1000 - 0.024,
        input.faceHeightMm / 1000 - 0.012,
      ),
    ),
  };
}

/**
 * Foro rettangolare della bocchetta diretta, solo sul fondo del corpo
 * (`directPlenumOpening`): dimensioni dalla faccia della bocchetta,
 * clampate sul corpo. Mai dalla `depthMm` del terminale: le EGA non ce
 * l'hanno e il foro collassava a 20 mm.
 */
export function directPlenumRectSize(input: {
  faceWidthMm: number;
  faceHeightMm: number;
  boundWidthM: number;
  boundHeightM: number;
}): { width: number; height: number } | null {
  const width = Math.min(Math.max(0.02, input.faceWidthMm / 1000 - 0.012), input.boundWidthM);
  const height = Math.min(Math.max(0.02, input.faceHeightMm / 1000 - 0.012), input.boundHeightM);
  return width > 0.005 && height > 0.005 ? { width, height } : null;
}

export type DirectPlenumOpening = {
  /** Sempre il fondo: è la posa di `syncAttachedPlenums`, anche per le
   * bocchette catalogate a parete (es. EGA6). Con il foro sulla faccia
   * frontale il fondo restava pieno e copriva la griglia (vista F4: griglia
   * incassata dietro la lamiera). */
  side: "bottom";
  opening: { radius: number } | { width: number; height: number };
};

/**
 * Apertura della bocchetta diretta sul corpo, sul fondo: dimensioni dalla
 * faccia della bocchetta, clampate sul corpo (larghezza del plenum e
 * profondità del box lungo l'asse della faccia). Mai dalla `depthMm` del
 * terminale: le EGA non ce l'hanno e il foro collassava a 20 mm.
 */
export function directPlenumOpening(input: {
  shape: string;
  nominalDiameterMm?: number | null;
  faceWidthMm: number;
  faceHeightMm: number;
  plenumWidthMm: number;
  /** Profondità del box lungo l'asse di altezza della faccia, m. */
  boxDepthM: number;
}): DirectPlenumOpening | null {
  // Il foro non può superare la faccia: un cambio misura della bocchetta non
  // deve far sparire l'apertura in silenzio.
  const boundWidthM = Math.max(0.01, input.plenumWidthMm / 1000 - 0.01);
  const boundHeightM = Math.max(0.01, input.boxDepthM - 0.01);
  if (input.shape === "circle") {
    // Senza diametro nominale il collo si ricava dalla faccia (diametro
    // minore meno cornice): mai un foro rettangolare sotto una bocchetta
    // tonda, né nessun foro a coprirla del tutto.
    const diameterMm =
      input.nominalDiameterMm ??
      Math.min(input.faceWidthMm, input.faceHeightMm);
    const radius = Math.min(
      diameterMm / 2000,
      (input.faceWidthMm - 12) / 2000,
      (input.faceHeightMm - 12) / 2000,
      boundWidthM / 2,
      boundHeightM / 2,
    );
    return radius > 0.005 ? { side: "bottom", opening: { radius } } : null;
  }
  const size = directPlenumRectSize({
    faceWidthMm: input.faceWidthMm,
    faceHeightMm: input.faceHeightMm,
    boundWidthM,
    boundHeightM,
  });
  return size ? { side: "bottom", opening: size } : null;
}

/** Six inward-thickened sheets; the terminal opening is distinct from the duct ports. */
export function attachedPlenumFaces(w: number, h: number, d: number, ports: readonly PlenumShellPort[], inlet: PlenumOpening | null) {
  return (["front", "rear", "top", "bottom", "left", "right"] as const).map((side) => {
    const end = side === "left" || side === "right";
    const horizontal = side === "top" || side === "bottom";
    const width = end ? d : w, height = horizontal ? d : h;
    const holes = ports.filter((p) => p.side === side).map((p) => ({
      x: end ? (side === "left" ? p.y : -p.y) : side === "rear" ? -p.x : p.x,
      y: horizontal ? (side === "top" ? -p.y : p.y) : p.z,
      radius: p.radius,
    }));
    const opening = inlet?.side === side ? inlet : null;
    if (opening && "radius" in opening) holes.push({ x: 0, y: 0, radius: opening.radius });
    const position: [number, number, number] = side === "front" ? [0, 0, d / 2] : side === "rear" ? [0, 0, -d / 2] : side === "top" ? [0, h / 2, 0] : side === "bottom" ? [0, -h / 2, 0] : side === "left" ? [-w / 2, 0, 0] : [w / 2, 0, 0];
    const rotation: [number, number, number] = side === "front" ? [0, 0, 0] : side === "rear" ? [0, Math.PI, 0] : side === "top" ? [-Math.PI / 2, 0, 0] : side === "bottom" ? [Math.PI / 2, 0, 0] : [0, side === "left" ? -Math.PI / 2 : Math.PI / 2, 0];
    const geometry = plenumFaceGeometry(width, height, holes, opening && "width" in opening ? opening : undefined);
    if (opening && "width" in opening) {
      geometry.clearGroups(); geometry.addGroup(0, geometry.getAttribute("position").count, 1);
    }
    return { side, position, rotation, geometry };
  });
}
