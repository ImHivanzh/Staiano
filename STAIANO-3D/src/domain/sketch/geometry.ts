import type { Solid } from "@/schemas/project";

export type P2 = { x: number; y: number };
export type P3 = P2 & { z: number };
export type Ray = { origin: P3; dir: P3 };

const EPS = 1e-9;

export const dot = (a: P3, b: P3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const sub3 = (a: P3, b: P3): P3 => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});
export const add3 = (a: P3, b: P3): P3 => ({
  x: a.x + b.x,
  y: a.y + b.y,
  z: a.z + b.z,
});
export const mul3 = (a: P3, k: number): P3 => ({
  x: a.x * k,
  y: a.y * k,
  z: a.z * k,
});
export const len3 = (a: P3) => Math.hypot(a.x, a.y, a.z);
export const dist2 = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.y - b.y);
export const dist3 = (a: P3, b: P3) => len3(sub3(a, b));
export const unit3 = (a: P3): P3 => {
  const l = len3(a);
  return l < EPS ? { x: 0, y: 0, z: 1 } : mul3(a, 1 / l);
};

export function signedArea(poly: readonly P2[]) {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Orientamento antiorario: le normali dei lati puntano verso l'esterno. */
export const ccw = (poly: readonly P2[]): P2[] =>
  signedArea(poly) < 0 ? [...poly].reverse() : [...poly];

function segmentsCross(a: P2, b: P2, c: P2, d: P2) {
  const o = (p: P2, q: P2, r: P2) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(a, b, c),
    d2 = o(a, b, d),
    d3 = o(c, d, a),
    d4 = o(c, d, b);
  return d1 * d2 < -EPS && d3 * d4 < -EPS;
}

/** Poligono valido: almeno 3 vertici distinti, area non nulla, nessun lato che ne incrocia un altro. */
export function isSimple(poly: readonly P2[]) {
  if (poly.length < 3 || Math.abs(signedArea(poly)) < 1e-6) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    if (dist2(a, b) < 1e-6) return false;
    for (let j = i + 2; j < poly.length; j++) {
      if (i === 0 && j === poly.length - 1) continue;
      if (segmentsCross(a, b, poly[j], poly[(j + 1) % poly.length]))
        return false;
    }
  }
  return true;
}

export function pointInPolygon(p: P2, poly: readonly P2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

export const pointInProfile = (
  p: P2,
  profile: readonly P2[],
  holes: readonly (readonly P2[])[] = [],
) => pointInPolygon(p, profile) && !holes.some((h) => pointInPolygon(p, h));

export function rectangle(a: P2, b: P2): P2[] {
  return ccw([
    { x: a.x, y: a.y },
    { x: b.x, y: a.y },
    { x: b.x, y: b.y },
    { x: a.x, y: b.y },
  ]);
}

export function circle(center: P2, radius: number, segments = 32): P2[] {
  return Array.from({ length: segments }, (_, i) => ({
    x: center.x + radius * Math.cos((2 * Math.PI * i) / segments),
    y: center.y + radius * Math.sin((2 * Math.PI * i) / segments),
  }));
}

export function distanceToSegment(p: P2, a: P2, b: P2) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distanza con segno dal contorno: positiva fuori, negativa dentro. */
export function signedDistance(p: P2, poly: readonly P2[]) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++)
    best = Math.min(best, distanceToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return pointInPolygon(p, poly) ? -best : best;
}

/** Contorno parallelo con spigoli vivi: `d > 0` verso l'esterno. Null se il risultato degenera. */
export function offsetPolygon(poly: readonly P2[], d: number): P2[] | null {
  const p = ccw(poly);
  if (Math.abs(d) < 1e-6) return p;
  const lines = p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const l = dist2(a, b) || 1;
    const nx = (b.y - a.y) / l,
      ny = -(b.x - a.x) / l;
    return { a: { x: a.x + nx * d, y: a.y + ny * d }, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l };
  });
  const out: P2[] = [];
  for (let i = 0; i < lines.length; i++) {
    const prev = lines[(i + lines.length - 1) % lines.length],
      cur = lines[i];
    const cross = prev.dx * cur.dy - prev.dy * cur.dx;
    if (Math.abs(cross) < 1e-9) {
      out.push({ ...cur.a });
      continue;
    }
    const t = ((cur.a.x - prev.a.x) * cur.dy - (cur.a.y - prev.a.y) * cur.dx) / cross;
    out.push({ x: prev.a.x + prev.dx * t, y: prev.a.y + prev.dy * t });
  }
  if (!isSimple(out)) return null;
  // Verso errato: l'interno si è ribaltato (offset oltre la metà dello spessore).
  const area = signedArea(p),
    result = signedArea(out);
  if (result <= 0) return null;
  if (d < 0 ? result >= area : result <= area) return null;
  if (d < 0 && out.some((q) => !pointInPolygon(q, p))) return null;
  return out;
}

export type FaceKind = "top" | "bottom" | "side";
export type Face = {
  solidId: string;
  kind: FaceKind;
  /** Indice del lato (profilo esterno: 0..n-1; fori: n.. in sequenza). */
  index: number;
  /** Lato appartenente a un foro: non spostabile con Tira/Spingi. */
  hole: boolean;
  normal: P3;
  /** Poligono 3D della faccia (il piano per le facce orizzontali, il quadrilatero per i lati). */
  polygon: P3[];
  z: number;
};

export const solidTopZ = (s: Pick<Solid, "baseZ" | "heightM">) => s.baseZ + s.heightM;
export const isFlat = (s: Pick<Solid, "heightM">) => s.heightM < 1e-6;

export function solidFaces(solid: Solid): Face[] {
  const top = solidTopZ(solid),
    profile = ccw(solid.profile);
  const faces: Face[] = [
    {
      solidId: solid.id,
      kind: "top",
      index: 0,
      hole: false,
      normal: { x: 0, y: 0, z: 1 },
      polygon: profile.map((p) => ({ ...p, z: top })),
      z: top,
    },
  ];
  if (isFlat(solid)) return faces;
  faces.push({
    solidId: solid.id,
    kind: "bottom",
    index: 0,
    hole: false,
    normal: { x: 0, y: 0, z: -1 },
    polygon: profile.map((p) => ({ ...p, z: solid.baseZ })),
    z: solid.baseZ,
  });
  let index = 0;
  const ring = (poly: readonly P2[], hole: boolean) => {
    for (let i = 0; i < poly.length; i++, index++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length];
      const l = dist2(a, b) || 1;
      faces.push({
        solidId: solid.id,
        kind: "side",
        index,
        hole,
        // Anello orario per i fori: la destra del lato è già verso il vuoto.
        normal: { x: (b.y - a.y) / l, y: -(b.x - a.x) / l, z: 0 },
        polygon: [
          { ...a, z: solid.baseZ },
          { ...b, z: solid.baseZ },
          { ...b, z: top },
          { ...a, z: top },
        ],
        z: solid.baseZ,
      });
    }
  };
  ring(profile, false);
  for (const hole of solid.holes ?? []) ring(ccw(hole).reverse(), true);
  return faces;
}

export type PickResult = { face: Face; point: P3; t: number };

/** Faccia più vicina colpita dal raggio. A parità di distanza vince la faccia piana (sta sopra al volume). */
export function pickFace(
  solids: readonly Solid[],
  ray: Ray,
  floorId?: string,
): PickResult | null {
  let best: (PickResult & { flat: boolean }) | null = null;
  for (const solid of solids) {
    if (floorId && solid.floorId !== floorId) continue;
    const profile = ccw(solid.profile);
    for (const face of solidFaces(solid)) {
      const denom = dot(face.normal, ray.dir);
      if (Math.abs(denom) < 1e-9) continue;
      const anchor = face.polygon[0];
      const t = dot(face.normal, sub3(anchor, ray.origin)) / denom;
      if (t <= 0) continue;
      const point = add3(ray.origin, mul3(ray.dir, t));
      let hit = false;
      if (face.kind === "side") {
        const a = face.polygon[0],
          b = face.polygon[1];
        const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const s = l2 < EPS ? -1 : ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / l2;
        hit =
          s >= 0 && s <= 1 && point.z >= solid.baseZ - 1e-6 && point.z <= solidTopZ(solid) + 1e-6;
      } else hit = pointInProfile(point, profile, solid.holes);
      if (!hit) continue;
      const flat = isFlat(solid);
      if (
        !best ||
        t < best.t - 1e-6 ||
        (Math.abs(t - best.t) <= 1e-6 && flat && !best.flat)
      )
        best = { face, point, t, flat };
    }
  }
  return best && { face: best.face, point: best.point, t: best.t };
}

/** Distanza dal raggio al segmento: serve alla gomma e alla selezione delle linee. */
export function rayToSegment(ray: Ray, a: P3, b: P3) {
  const d1 = unit3(ray.dir),
    d2 = sub3(b, a),
    r = sub3(ray.origin, a);
  const aa = dot(d1, d1),
    bb = dot(d1, d2),
    cc = dot(d2, d2),
    dd = dot(d1, r),
    ee = dot(d2, r);
  const denom = aa * cc - bb * bb;
  let s = denom < EPS ? 0 : (bb * ee - cc * dd) / denom;
  s = Math.max(0, s);
  let u = cc < EPS ? 0 : (ee + bb * s) / cc;
  u = Math.max(0, Math.min(1, u));
  s = Math.max(0, bb * u - dd);
  const pr = add3(ray.origin, mul3(d1, s)),
    ps = add3(a, mul3(d2, u));
  return { distance: dist3(pr, ps), s };
}

/** Punto del raggio sul piano orizzontale z; null se il raggio è parallelo o punta altrove. */
export function rayOnPlane(ray: Ray, z: number): P3 | null {
  if (Math.abs(ray.dir.z) < 1e-9) return null;
  const t = (z - ray.origin.z) / ray.dir.z;
  if (t <= 0) return null;
  return { x: ray.origin.x + ray.dir.x * t, y: ray.origin.y + ray.dir.y * t, z };
}

/** Parametro `s` della retta anchor + s·dir più vicina al raggio (trascinamento lungo un asse). */
export function lineParameter(ray: Ray, anchor: P3, dir: P3) {
  const u = unit3(dir),
    v = unit3(ray.dir),
    w = sub3(anchor, ray.origin);
  const b = dot(u, v),
    d = dot(u, w),
    e = dot(v, w);
  const denom = 1 - b * b;
  return denom < 1e-9 ? 0 : (b * e - d) / denom;
}

export const clampHeight = (solid: Solid): Solid =>
  solid.heightM < 0
    ? { ...solid, baseZ: solid.baseZ + solid.heightM, heightM: -solid.heightM }
    : solid;

export function movePoint(p: P2, dx: number, dy: number): P2 {
  return { x: p.x + dx, y: p.y + dy };
}

export function moveSolid(solid: Solid, delta: P3): Solid {
  return {
    ...solid,
    profile: solid.profile.map((p) => movePoint(p, delta.x, delta.y)),
    holes: solid.holes?.map((h) => h.map((p) => movePoint(p, delta.x, delta.y))),
    baseZ: solid.baseZ + delta.z,
  };
}

export function rotateSolid(solid: Solid, center: P2, angle: number): Solid {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const turn = (p: P2): P2 => ({
    x: center.x + (p.x - center.x) * c - (p.y - center.y) * s,
    y: center.y + (p.x - center.x) * s + (p.y - center.y) * c,
  });
  return { ...solid, profile: solid.profile.map(turn), holes: solid.holes?.map((h) => h.map(turn)) };
}

export type EditResult = { solids: Solid[]; error?: string } ;

/** Tira/Spingi: sposta la faccia lungo la sua normale di `d` metri (negativo = spinge dentro). */
export function pushPull(solids: readonly Solid[], face: Face, d: number): EditResult {
  const solid = solids.find((s) => s.id === face.solidId);
  if (!solid) return { solids: [...solids], error: "Volume inesistente." };
  if (Math.abs(d) < 1e-6) return { solids: [...solids] };
  let next: Solid | null = null;
  if (face.kind === "top") {
    next = clampHeight({ ...solid, heightM: solid.heightM + d });
    // Spingere fino a pareggiare il fondo lascia una faccia piana: meglio un minimo visibile.
    if (next.heightM < 1e-3) next = { ...solid, heightM: 1e-3 };
  } else if (face.kind === "bottom") {
    const h = solid.heightM - d;
    if (h < 1e-3) next = { ...solid, baseZ: solid.baseZ + solid.heightM - 1e-3, heightM: 1e-3 };
    else next = { ...solid, baseZ: solid.baseZ + d, heightM: h };
  } else {
    if (face.hole)
      return { solids: [...solids], error: "Il lato di un foro non si sposta." };
    const profile = ccw(solid.profile),
      n = profile.length,
      i = face.index;
    const moved = profile.map((p, k) =>
      k === i || k === (i + 1) % n
        ? { x: p.x + face.normal.x * d, y: p.y + face.normal.y * d }
        : p,
    );
    if (!isSimple(moved) || signedArea(moved) <= 0)
      return { solids: [...solids], error: "Il lato non può spingersi fin lì: il profilo si incrocia." };
    next = { ...solid, profile: moved };
  }
  return { solids: solids.map((s) => (s.id === solid.id ? next! : s)) };
}

/** Contorno: su una faccia piana crea l'anello (verso l'esterno) o il nucleo (verso l'interno). */
export function offsetFace(
  solids: readonly Solid[],
  face: Face,
  d: number,
  newId: () => string,
): EditResult {
  const solid = solids.find((s) => s.id === face.solidId);
  if (!solid) return { solids: [...solids], error: "Volume inesistente." };
  if (Math.abs(d) < 1e-6) return { solids: [...solids] };
  if (face.kind !== "top")
    return { solids: [...solids], error: "Il contorno si applica a facce orizzontali." };
  const profile = ccw(solid.profile),
    z = solidTopZ(solid);
  if (d < 0) {
    const inner = offsetPolygon(profile, d);
    if (!inner || (solid.holes ?? []).some((h) => inner.some((p) => pointInPolygon(p, h))))
      return { solids: [...solids], error: "Contorno troppo grande: il profilo collassa." };
    const core: Solid = { id: newId(), floorId: solid.floorId, profile: inner, baseZ: z, heightM: 0 };
    const rest = isFlat(solid)
      ? solids.map((s) => (s.id === solid.id ? { ...s, holes: [...(s.holes ?? []), inner] } : s))
      : [...solids];
    return { solids: [...rest, core] };
  }
  if (!isFlat(solid))
    return { solids: [...solids], error: "Verso l'esterno solo su facce piane." };
  const outer = offsetPolygon(profile, d);
  if (!outer) return { solids: [...solids], error: "Contorno non valido." };
  const ring: Solid = {
    id: newId(),
    floorId: solid.floorId,
    profile: outer,
    holes: [profile],
    baseZ: z,
    heightM: 0,
  };
  return { solids: [...solids, ring] };
}

export function solidArea(s: Solid) {
  return (
    Math.abs(signedArea(s.profile)) -
    (s.holes ?? []).reduce((sum, h) => sum + Math.abs(signedArea(h)), 0)
  );
}
export const solidVolume = (s: Solid) => solidArea(s) * s.heightM;
