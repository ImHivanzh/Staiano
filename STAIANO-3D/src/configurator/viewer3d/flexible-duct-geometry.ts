import * as THREE from "three";
import type { RoutePoint } from "@/domain/ducted/routes";
import type { DuctSqueeze } from "@/domain/ducted/collisions";

/**
 * Il flessibile entra nel collare incassato: la curva visibile si allunga di
 * 90 mm per lato, dai 60 mm esterni della bocca ai 30 mm dentro il corpo.
 * Così il tubo attraversa il foro e non resta spazio vuoto attorno alla
 * bocca, ma la sporgenza dentro il corpo non esce dalle facce adiacenti dei
 * corpi sottili (diffusore EDLS profondo 60 mm, plenum EPI-EDL 149 mm) né,
 * su gambe diagonali, dai bordi vicino agli spigoli.
 */
export const COLLAR_COVER_M = 0.09;

/** Allunga le estremità del percorso lungo il primo e l'ultimo tratto. */
export function coverCollarEnds(points: RoutePoint[]): RoutePoint[] {
  if (points.length < 2) return points;
  const extend = (from: RoutePoint, to: RoutePoint): RoutePoint => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.elevationM - from.elevationM;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return to;
    const step = COLLAR_COVER_M / length;
    return {
      ...to,
      x: to.x + dx * step,
      y: to.y + dy * step,
      elevationM: to.elevationM + dz * step,
    };
  };
  return [
    extend(points[1], points[0]),
    ...points.slice(1, -1),
    extend(points[points.length - 2], points[points.length - 1]),
  ];
}

/**
 * Ovalizza la tubazione dove tocca un ostacolo: la parete rientra verso l'asse
 * e la sezione si allarga di lato. I vertici sono in anelli da `radial + 1`.
 */
export function squashTube(
  geometry: THREE.TubeGeometry,
  curve: THREE.Curve<THREE.Vector3>,
  radius: number,
  squeezes: readonly DuctSqueeze[],
) {
  if (!squeezes.length) return;
  const { tubularSegments, radialSegments } = geometry.parameters;
  const positions = geometry.getAttribute("position");
  const reach = radius * 3;
  const center = new THREE.Vector3(),
    tangent = new THREE.Vector3(),
    normal = new THREE.Vector3(),
    side = new THREE.Vector3(),
    offset = new THREE.Vector3();
  for (let row = 0; row <= tubularSegments; row++) {
    curve.getPointAt(row / tubularSegments, center);
    let depth = 0;
    for (const s of squeezes) {
      const distance = Math.hypot(center.x - s.x, center.y - s.y, center.z - s.z);
      // Raccordo morbido: pieno entro un raggio, nullo a tre raggi.
      const blend = Math.min(1, (reach - distance) / (reach - radius));
      if (blend <= 0 || s.depth * blend <= depth) continue;
      depth = s.depth * blend;
      normal.set(s.nx, s.ny, s.nz);
    }
    if (!depth) continue;
    curve.getTangentAt(row / tubularSegments, tangent);
    normal.addScaledVector(tangent, -normal.dot(tangent)).normalize();
    side.crossVectors(tangent, normal);
    const limit = radius - depth,
      widen = 1 + (0.45 * depth) / radius;
    for (let col = 0; col <= radialSegments; col++) {
      const index = row * (radialSegments + 1) + col;
      offset.fromBufferAttribute(positions, index).sub(center);
      const towards = offset.dot(normal);
      if (towards > limit) offset.addScaledVector(normal, limit - towards);
      offset.addScaledVector(side, offset.dot(side) * (widen - 1)).add(center);
      positions.setXYZ(index, offset.x, offset.y, offset.z);
    }
  }
  geometry.computeVertexNormals();
}

/** Open hose layers. End circles remain exactly on the supplied collar mouths. */
export function flexibleDuctGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  diameterMm: number,
  insulationMm: number,
  /** Export SketchUp: mesh grossolana, senza corrugazione né controfodera. */
  simplified = false,
  squeezes: readonly DuctSqueeze[] = [],
) {
  const length = curve.getLength();
  if (![length, diameterMm].every((value) => Number.isFinite(value) && value > 0) || !Number.isFinite(insulationMm) || insulationMm < 0) {
    throw new Error("Dimensioni del flessibile non valide.");
  }
  const innerRadius = diameterMm / 2000;
  const outerRadius = innerRadius + insulationMm / 1000;
  const cutback = insulationMm > 0 ? Math.min(.02, length * .1) : 0;
  const foilLength = length - cutback * 2;
  const foilCurve = new class extends THREE.Curve<THREE.Vector3> {
    constructor() { super(); }
    getPoint(t: number, target = new THREE.Vector3()) { return target.copy(curve.getPointAt((cutback + t * foilLength) / length)); }
    getLength() { return foilLength; }
  }();
  // 25 mm di passo e 16 lati bastano a un Ø160: 6 mm/24 lati erano 9 volte
  // più pesanti e facevano laggare orbita e trascinamento dei flessibili.
  const segments = simplified
    ? Math.min(512, Math.max(8, Math.ceil(length / .04)))
    : Math.min(2048, Math.max(16, Math.ceil(length / .025)));
  const radial = simplified ? 12 : 16;
  const foil = new THREE.TubeGeometry(foilCurve, segments, outerRadius, radial, false);
  const positions = foil.getAttribute("position"), normals = foil.getAttribute("normal");
  if (!simplified)
    for (let row = 0; row <= segments; row++) {
      const distance = foilLength * row / segments;
      const blend = Math.max(0, Math.min(1, (distance - .015) / .02, (foilLength - distance - .015) / .02));
      for (let col = 0; col <= radial; col++) {
        const angle = col / radial * Math.PI * 2;
        const phase = distance / .025 * Math.PI * 2 - angle;
        const amplitude = insulationMm > 0 ? .00025 : Math.min(.001, outerRadius * .012);
        const displacement = -blend * amplitude * (.5 + .5 * Math.cos(phase));
        const index = row * (radial + 1) + col;
        positions.setXYZ(index, positions.getX(index) + normals.getX(index) * displacement,
          positions.getY(index) + normals.getY(index) * displacement, positions.getZ(index) + normals.getZ(index) * displacement);
      }
    }
  foil.computeVertexNormals();
  foil.clearGroups();
  for (let row = 0; row < segments; row++) {
    const band = insulationMm === 0 && ((row + .5) * length / segments < .015 || (segments - row - .5) * length / segments < .015);
    const previous = foil.groups.at(-1);
    if (previous?.materialIndex === Number(band)) previous.count += radial * 6;
    else foil.addGroup(row * radial * 6, radial * 6, Number(band));
  }
  const liner = !simplified && insulationMm > 0 ? new THREE.TubeGeometry(curve, segments, innerRadius, radial, false) : null;
  if (liner) {
    liner.clearGroups();
    for (let row = 0; row < segments; row++) {
      const band = (row + .5) * length / segments < .015 || (segments - row - .5) * length / segments < .015;
      const previous = liner.groups.at(-1);
      if (previous?.materialIndex === Number(band)) previous.count += radial * 6;
      else liner.addGroup(row * radial * 6, radial * 6, Number(band));
    }
  }
  squashTube(foil, foilCurve, outerRadius, squeezes);
  if (liner)
    // Stesso rientro sulla controfodera, misurato dal suo raggio.
    squashTube(liner, curve, innerRadius, squeezes);
  const ends = insulationMm > 0 ? [cutback / length, 1 - cutback / length].map((t, index) => {
    const geometry = new THREE.RingGeometry(innerRadius, outerRadius, radial);
    const direction = curve.getTangentAt(t).multiplyScalar(index === 0 ? -1 : 1).normalize();
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction));
    const point = curve.getPointAt(t); geometry.translate(point.x, point.y, point.z);
    return geometry;
  }) : [];
  return { foil, liner, ends, radial, length, foilLength, cutback, innerRadius, outerRadius };
}

/** Deterministic crumpled foil height field; metric repetition is set by each hose. */
export function flexibleFoilTexture() {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  const noise = (x: number, y: number, cells: number) => {
    const u = x / size * cells, v = y / size * cells;
    const i = Math.floor(u), j = Math.floor(v);
    const a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
    const hash = (ix: number, iy: number) => {
      let value = Math.imul(ix % cells, 374761393) + Math.imul(iy % cells, 668265263);
      value ^= value >>> 13;
      return (Math.imul(value, 1274126177) >>> 0) / 4294967295;
    };
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(i, j), hash(i + 1, j), s),
      THREE.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), s), t);
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const folds = 1 - Math.abs(2 * noise(x, y, 16) - 1);
    const value = Math.round(65 + 100 * folds + 55 * noise(x, y, 48) + 25 * noise(x, y, 7));
    const index = (y * size + x) * 4;
    pixels[index] = pixels[index + 1] = pixels[index + 2] = value; pixels[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}
