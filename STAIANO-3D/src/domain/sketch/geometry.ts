import type { Solid } from "@/schemas/project";

/** `top`: quota assoluta della faccia superiore su quel vertice (falde inclinate). */
export type P2 = { x: number; y: number; top?: number };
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
/** Quota della faccia superiore sul vertice: diversa per vertice sulle falde inclinate. */
export const vertexTop = (s: Pick<Solid, "baseZ" | "heightM">, p: P2) =>
  p.top ?? solidTopZ(s);
export const isSloped = (s: Pick<Solid, "profile">) =>
  s.profile.some((p) => p.top !== undefined);

/** Normale di Newell: robusta anche per poligoni non perfettamente piani. */
export function polygonNormal(poly: readonly P3[]): P3 {
  let n = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    n = {
      x: n.x + (a.y - b.y) * (a.z + b.z),
      y: n.y + (a.z - b.z) * (a.x + b.x),
      z: n.z + (a.x - b.x) * (a.y + b.y),
    };
  }
  return unit3(n);
}

export function solidFaces(solid: Solid): Face[] {
  const top = solidTopZ(solid),
    profile = ccw(solid.profile);
  const topPolygon = profile.map((p) => ({ ...p, z: vertexTop(solid, p) }));
  const sloped = isSloped(solid);
  const faces: Face[] = [
    {
      solidId: solid.id,
      kind: "top",
      index: 0,
      hole: false,
      normal: sloped ? polygonNormal(topPolygon) : { x: 0, y: 0, z: 1 },
      polygon: topPolygon,
      // Falda: la quota più alta, così il disegno non finisce sotto il tetto.
      z: sloped ? Math.max(...topPolygon.map((p) => p.z)) : top,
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
          { ...b, z: hole ? top : vertexTop(solid, b) },
          { ...a, z: hole ? top : vertexTop(solid, a) },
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
        const height =
          face.polygon[3].z + (face.polygon[2].z - face.polygon[3].z) * s;
        hit =
          s >= 0 && s <= 1 && point.z >= solid.baseZ - 1e-6 && point.z <= height + 1e-6;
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

export function movePoint(p: P2, dx: number, dy: number, dz = 0): P2 {
  return p.top === undefined
    ? { x: p.x + dx, y: p.y + dy }
    : { x: p.x + dx, y: p.y + dy, top: p.top + dz };
}

export function moveSolid(solid: Solid, delta: P3): Solid {
  return {
    ...solid,
    profile: solid.profile.map((p) => movePoint(p, delta.x, delta.y, delta.z)),
    holes: solid.holes?.map((h) => h.map((p) => movePoint(p, delta.x, delta.y))),
    baseZ: solid.baseZ + delta.z,
  };
}

export function rotateSolid(solid: Solid, center: P2, angle: number): Solid {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const turn = (p: P2): P2 => ({
    ...p,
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
  if (face.kind === "top" && isSloped(solid)) {
    // Falda: Tira/Spingi la alza o abbassa in verticale, pendenza invariata.
    if (isFlat(solid))
      return { solids: [...solids], error: "Una faccia inclinata si alza con Sposta (↑)." };
    const profile = solid.profile.map((p) => ({ ...p, top: vertexTop(solid, p) + d }));
    if (profile.some((p) => p.top < solid.baseZ + 1e-3))
      return { solids: [...solids], error: "La falda scenderebbe sotto la base del volume." };
    next = { ...solid, profile, heightM: Math.max(1e-3, solid.heightM + d) };
  } else if (face.kind === "top") {
    next = clampHeight({ ...solid, heightM: solid.heightM + d });
    // Spingere fino a pareggiare il fondo lascia una faccia piana: meglio un minimo visibile.
    if (next.heightM < 1e-3) next = { ...solid, heightM: 1e-3 };
  } else if (face.kind === "bottom" && isSloped(solid)) {
    if (solid.profile.some((p) => vertexTop(solid, p) < solid.baseZ + d + 1e-3))
      return { solids: [...solids], error: "Il fondo supererebbe la falda." };
    next = { ...solid, baseZ: solid.baseZ + d, heightM: Math.max(1e-3, solid.heightM - d) };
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
        ? { ...p, x: p.x + face.normal.x * d, y: p.y + face.normal.y * d }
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
  if (face.kind !== "top" || isSloped(solid))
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
export const solidVolume = (s: Solid) =>
  solidArea(s) *
  (isSloped(s)
    ? s.profile.reduce((sum, p) => sum + vertexTop(s, p) - s.baseZ, 0) / s.profile.length
    : s.heightM);

const near = (a: P3, b: P3) =>
  Math.hypot(a.x - b.x, a.y - b.y) < 1e-4 && Math.abs(a.z - b.z) < 2e-3;

/** Vertici della faccia superiore in 3D (antiorari): spigoli e vertici che Sposta può prendere. */
export function topRing(solid: Solid): P3[] {
  return ccw(solid.profile).map((p) => ({ x: p.x, y: p.y, z: vertexTop(solid, p) }));
}

/** Anello del profilo con `p` inserito sul suo lato; indice del punto, o null se `p` non sta sul contorno superiore. */
function insertOnTop(solid: Solid, ring: P2[], p: P3): { ring: P2[]; index: number } | null {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const za = vertexTop(solid, a),
      zb = vertexTop(solid, b);
    if (dist2(a, p) < 1e-4 && Math.abs(za - p.z) < 2e-3) return { ring, index: i };
    if (distanceToSegment(p, a, b) > 1e-4) continue;
    const t = dist2(a, p) / (dist2(a, b) || 1);
    if (t <= 0 || t >= 1 || Math.abs(za + (zb - za) * t - p.z) > 2e-3) continue;
    const point: P2 = isSloped(solid) ? { x: p.x, y: p.y, top: p.z } : { x: p.x, y: p.y };
    return { ring: [...ring.slice(0, i + 1), point, ...ring.slice(i + 1)], index: i + 1 };
  }
  return null;
}

/**
 * Linea da spigolo a spigolo della stessa faccia superiore: la divide in due, come SketchUp.
 * Primo passo del tetto a due falde: si divide la faccia, poi si alza la linea con Sposta.
 */
export function splitSolid(
  solids: readonly Solid[],
  floorId: string,
  a: P3,
  b: P3,
  newId: () => string,
): Solid[] | null {
  if (dist2(a, b) < 1e-4) return null;
  for (const solid of solids) {
    if (solid.floorId !== floorId || solid.holes?.length) continue;
    const withA = insertOnTop(solid, ccw(solid.profile), a);
    if (!withA) continue;
    const withB = insertOnTop(solid, withA.ring, b);
    if (!withB) continue;
    const ring = withB.ring;
    // Inserire b prima di a sposta l'indice di a.
    const ia = withB.index <= withA.index && withB.ring.length > withA.ring.length ? withA.index + 1 : withA.index;
    const ib = withB.index;
    if (ia === ib) continue;
    const arc = (from: number, to: number) => {
      const out: P2[] = [];
      for (let k = from; ; k = (k + 1) % ring.length) {
        out.push(ring[k]);
        if (k === to) return out;
      }
    };
    const one = arc(ia, ib),
      two = arc(ib, ia);
    if (one.length < 3 || two.length < 3) continue;
    if (!pointInPolygon({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ring)) continue;
    if (!isSimple(one) || !isSimple(two) || signedArea(one) <= 0 || signedArea(two) <= 0) continue;
    return solids.flatMap((s) =>
      s.id === solid.id
        ? [
            { ...solid, profile: one },
            { ...solid, id: newId(), profile: two },
          ]
        : [s],
    );
  }
  return null;
}

/**
 * Sposta vertici della faccia superiore (un vertice o i due estremi di uno spigolo)
 * in tutti i volumi che li condividono: alzando il colmo si alzano entrambe le falde.
 */
export function moveTopVertices(
  solids: readonly Solid[],
  floorId: string,
  targets: readonly P3[],
  delta: P3,
): EditResult {
  let touched = false;
  const out: Solid[] = [];
  for (const solid of solids) {
    if (solid.floorId !== floorId) {
      out.push(solid);
      continue;
    }
    let hit = false;
    const raise = Math.abs(delta.z) > 1e-9 || isSloped(solid);
    const moved = ccw(solid.profile).map((p): P2 => {
      const at = { x: p.x, y: p.y, z: vertexTop(solid, p) };
      const target = targets.some((t) => near(t, at));
      hit ||= target;
      const z = at.z + (target ? delta.z : 0);
      const x = p.x + (target ? delta.x : 0),
        y = p.y + (target ? delta.y : 0);
      // Appena una quota cambia, tutte diventano esplicite: la falda resta coerente.
      return raise ? { x, y, top: z } : { x, y };
    });
    if (!hit) {
      out.push(solid);
      continue;
    }
    touched = true;
    if (solid.holes?.length && raise)
      return { solids: [...solids], error: "Un volume con fori non si inclina." };
    if (!isSimple(moved) || signedArea(moved) <= 0)
      return { solids: [...solids], error: "Il profilo si incrocia: spostamento non valido." };
    if (!isFlat(solid) && moved.some((p) => vertexTop(solid, p) < solid.baseZ + 1e-3))
      return { solids: [...solids], error: "La falda scenderebbe sotto la base del volume." };
    const heightM = isFlat(solid)
      ? 0
      : Math.max(1e-3, Math.max(...moved.map((p) => vertexTop(solid, p))) - solid.baseZ);
    out.push({ ...solid, profile: moved, heightM });
  }
  return touched ? { solids: out } : { solids: [...solids], error: "Nessuno spigolo da spostare." };
}

export type RoofStyle = "gable" | "hip";

const isConvex = (poly: readonly P2[]) =>
  poly.every((a, i) => {
    const b = poly[(i + 1) % poly.length],
      c = poly[(i + 2) % poly.length];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) >= -1e-9;
  });

/**
 * Tetto su una faccia orizzontale: a due falde o a padiglione sui quadrilateri,
 * a piramide sulle altre facce convesse. Ogni falda è un volume con la base sulla faccia.
 */
export function roofSolids(
  outline: readonly P2[],
  z: number,
  rise: number,
  style: RoofStyle,
  floorId: string,
  newId: () => string,
): { solids: Solid[]; error?: string; pitchDeg: number } {
  const poly = ccw(outline.map((p) => ({ x: p.x, y: p.y })));
  if (rise < 0.01) return { solids: [], error: "Alza il colmo per creare il tetto.", pitchDeg: 0 };
  if (!isSimple(poly) || !isConvex(poly))
    return {
      solids: [],
      error: "Il tetto automatico vale per facce convesse: dividi prima la faccia con Linea.",
      pitchDeg: 0,
    };
  const make = (pts: P2[]): Solid => ({
    id: newId(),
    floorId,
    profile: pts.map((p) => ({ x: p.x, y: p.y, top: p.top ?? z })),
    baseZ: z,
    heightM: rise,
  });
  const ridge = (p: P2): P2 => ({ x: p.x, y: p.y, top: z + rise });
  const mid = (a: P2, b: P2): P2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  if (poly.length === 4) {
    // Il colmo corre parallelo ai lati lunghi.
    const k = dist2(poly[0], poly[1]) >= dist2(poly[1], poly[2]) ? 0 : 1;
    const [v0, v1, v2, v3] = [0, 1, 2, 3].map((i) => poly[(i + k) % 4]);
    const m1 = mid(v1, v2),
      m2 = mid(v3, v0);
    const half = Math.min(dist2(v1, v2), dist2(v3, v0)) / 2;
    const pitchDeg = (Math.atan2(rise, half) * 180) / Math.PI;
    if (style === "gable")
      return {
        solids: [make([v0, v1, ridge(m1), ridge(m2)]), make([ridge(m2), ridge(m1), v2, v3])],
        pitchDeg,
      };
    const length = dist2(m1, m2);
    if (length > 2 * half + 1e-6) {
      const ux = (m1.x - m2.x) / length,
        uy = (m1.y - m2.y) / length;
      const r1 = ridge({ x: m2.x + ux * half, y: m2.y + uy * half }),
        r2 = ridge({ x: m1.x - ux * half, y: m1.y - uy * half });
      return {
        solids: [make([v0, v1, r2, r1]), make([v1, v2, r2]), make([v2, v3, r1, r2]), make([v3, v0, r1])],
        pitchDeg,
      };
    }
  }
  const c = ridge({
    x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
    y: poly.reduce((s, p) => s + p.y, 0) / poly.length,
  });
  const apothem = Math.min(
    ...poly.map((a, i) => distanceToSegment(c, a, poly[(i + 1) % poly.length])),
  );
  return {
    solids: poly.map((a, i) => make([a, poly[(i + 1) % poly.length], c])),
    pitchDeg: (Math.atan2(rise, apothem) * 180) / Math.PI,
  };
}
