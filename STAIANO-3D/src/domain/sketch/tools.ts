import type { Project, Solid, SketchLine } from "@/schemas/project";
import {
  ccw,
  circle,
  dist2,
  dist3,
  isSimple,
  lineParameter,
  moveSolid,
  offsetFace,
  pushPull,
  rayOnPlane,
  rectangle,
  rotateSolid,
  signedDistance,
  solidFaces,
  sub3,
  type Face,
  type P2,
  type P3,
  type PickResult,
  type Ray,
} from "./geometry";

export type ToolName =
  | "select"
  | "line"
  | "rect"
  | "circle"
  | "pushpull"
  | "offset"
  | "move"
  | "rotate"
  | "erase"
  | "tape"
  | "orbit"
  | "pan";

/** Stato di un gesto in corso: serve anche al disegno provvisorio, calcolato con le stesse funzioni del risultato. */
export type Session = {
  tool: ToolName;
  pts: P3[];
  solidId?: string;
  face?: Face;
  lock: "x" | "y" | "z" | null;
  cursor: P3 | null;
  /** Distanza (m) o angolo (rad) letti dal trascinamento. */
  value: number;
  /** Testo digitato nella casella delle misure. */
  typed: string;
  lastDistance: number | null;
  measured: number | null;
  selectedId: string | null;
};

export const newSession = (
  tool: ToolName,
  previous?: Partial<Session>,
): Session => ({
  tool,
  pts: [],
  lock: null,
  cursor: null,
  value: 0,
  typed: "",
  lastDistance: previous?.lastDistance ?? null,
  measured: null,
  selectedId: previous?.selectedId ?? null,
});

export type Hit = { ray: Ray; cursor: P3; pick: PickResult | null; lineId: string | null };
export type Outcome = {
  session: Session;
  project?: Project;
  error?: string;
};

const EPS = 1e-6;
const solidsOf = (p: Project) => p.solids ?? [];
const linesOf = (p: Project) => p.sketchLines ?? [];
const withSolids = (p: Project, solids: Solid[]): Project => ({ ...p, solids });

/** Piano orizzontale su cui lavora lo strumento: quello del primo punto, o della faccia sotto il cursore. */
export function planeZ(s: Session, pick: PickResult | null) {
  if (s.pts.length) return s.pts[0].z;
  if (s.tool === "pushpull" || s.tool === "offset") return s.face?.z ?? 0;
  if (!pick) return 0;
  return pick.face.kind === "side" ? pick.point.z : pick.face.z;
}

/** Numero con unità opzionale: "2,5", "250cm", "2500mm". Metri se manca l'unità. */
export function parseLength(text: string): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  const unit = (m[2] ?? "m").toLowerCase();
  return unit === "mm" ? n / 1000 : unit === "cm" ? n / 100 : n;
}
export const parseTyped = (text: string): number[] | null => {
  const parts = text.split(/[;x]/i).map((part) => parseLength(part));
  return parts.length && parts.every((n) => n !== null) ? (parts as number[]) : null;
};

const unit2 = (a: P2, b: P2): P2 => {
  const l = dist2(a, b);
  return l < EPS ? { x: 1, y: 0 } : { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};

/** Cursore effettivo: quello puntato, oppure quello imposto dal numero digitato. */
export function effectiveCursor(s: Session): P3 | null {
  const c = s.cursor;
  const typed = parseTyped(s.typed);
  if (!c || !typed || !s.pts.length) return c;
  const first = s.pts[0],
    last = s.pts.at(-1)!;
  if (s.tool === "line") {
    const d = unit2(last, c);
    return { x: last.x + d.x * typed[0], y: last.y + d.y * typed[0], z: last.z };
  }
  if (s.tool === "rect") {
    const sx = c.x >= first.x ? 1 : -1,
      sy = c.y >= first.y ? 1 : -1;
    return { x: first.x + sx * typed[0], y: first.y + sy * (typed[1] ?? typed[0]), z: first.z };
  }
  if (s.tool === "circle")
    return { x: first.x + typed[0], y: first.y, z: first.z };
  if (s.tool === "move") {
    const d = s.lock === "z" ? { x: 0, y: 0, z: c.z >= first.z ? 1 : -1 } : { ...unit2(first, c), z: 0 };
    return { x: first.x + d.x * typed[0], y: first.y + d.y * typed[0], z: first.z + d.z * typed[0] };
  }
  return c;
}

/** Distanza o angolo con cui lo strumento chiude il gesto: digitati (col segno del trascinamento) o trascinati. */
export function effectiveValue(s: Session): number {
  const typed = parseTyped(s.typed);
  if (!typed) return s.value;
  return (s.value < -1e-3 ? -1 : 1) * typed[0];
}
// Per l'angolo si digitano gradi, non metri.
const angleValue = (s: Session) => {
  const typed = parseTyped(s.typed);
  return typed ? ((s.value < -1e-3 ? -1 : 1) * typed[0] * Math.PI) / 180 : s.value;
};
const value = (s: Session) =>
  s.tool === "rotate" ? angleValue(s) : effectiveValue(s);

function flatSolid(project: Project, floorId: string, profile: P2[], z: number, id: string): Solid | null {
  const poly = ccw(profile);
  return isSimple(poly) ? { id, floorId, profile: poly, baseZ: z, heightM: 0 } : null;
}

type Make = () => string;

/** Progetto risultante dal gesto attuale: serve sia da anteprima sia da conferma. */
export function candidate(
  project: Project,
  floorId: string,
  s: Session,
  newId: Make,
): { project: Project; error?: string } {
  const cursor = effectiveCursor(s);
  const solids = solidsOf(project);
  const same = { project };
  if (s.tool === "line" && s.pts.length) {
    const pts = [...s.pts];
    if (cursor && dist3(cursor, pts.at(-1)!) > EPS) pts.push(cursor);
    if (pts.length > 3 && dist2(pts.at(-1)!, pts[0]) < 1e-4) {
      const face = flatSolid(project, floorId, pts.slice(0, -1), pts[0].z, newId());
      return face
        ? { project: withSolids(project, [...solids, face]) }
        : { project, error: "Le linee si incrociano: la faccia non si chiude." };
    }
    const lines: SketchLine[] = pts.slice(1).map((end, i) => ({
      id: newId(),
      floorId,
      start: pts[i],
      end,
    }));
    return { project: { ...project, sketchLines: [...linesOf(project), ...lines] } };
  }
  if ((s.tool === "rect" || s.tool === "circle") && s.pts.length && cursor) {
    const first = s.pts[0];
    const profile =
      s.tool === "rect"
        ? rectangle(first, cursor)
        : circle(first, dist2(first, cursor));
    if (dist2(first, cursor) < EPS || (s.tool === "rect" && (Math.abs(cursor.x - first.x) < EPS || Math.abs(cursor.y - first.y) < EPS)))
      return same;
    const face = flatSolid(project, floorId, profile, first.z, newId());
    return face ? { project: withSolids(project, [...solids, face]) } : same;
  }
  if (s.tool === "pushpull" && s.face) {
    const r = pushPull(solids, s.face, value(s));
    return { project: r.error ? project : withSolids(project, r.solids), error: r.error };
  }
  if (s.tool === "offset" && s.face) {
    const r = offsetFace(solids, s.face, value(s), newId);
    return { project: r.error ? project : withSolids(project, r.solids), error: r.error };
  }
  if (s.tool === "move" && s.solidId && s.pts.length && cursor) {
    const delta =
      s.lock === "z"
        ? { x: 0, y: 0, z: cursor.z - s.pts[0].z }
        : sub3({ ...cursor, z: s.pts[0].z }, s.pts[0]);
    return {
      project: withSolids(
        project,
        solids.map((o) => (o.id === s.solidId ? moveSolid(o, delta) : o)),
      ),
    };
  }
  if (s.tool === "rotate" && s.solidId && s.pts.length >= 2) {
    return {
      project: withSolids(
        project,
        solids.map((o) => (o.id === s.solidId ? rotateSolid(o, s.pts[0], value(s)) : o)),
      ),
    };
  }
  return same;
}

/** Aggiorna cursore e misure trascinate a ogni movimento del mouse. */
export function hover(s: Session, hit: Hit): Session {
  const next: Session = { ...s, cursor: hit.cursor };
  if (s.tool === "pushpull" && s.face && s.pts.length)
    next.value = lineParameter(hit.ray, s.pts[0], s.face.normal);
  else if (s.tool === "offset" && s.face && s.pts.length) {
    const p = rayOnPlane(hit.ray, s.face.z);
    if (p)
      next.value = signedDistance(
        p,
        s.face.polygon.map((q) => ({ x: q.x, y: q.y })),
      );
  } else if (s.tool === "move" && s.lock === "z" && s.pts.length)
    next.cursor = {
      ...s.pts[0],
      z: s.pts[0].z + lineParameter(hit.ray, s.pts[0], { x: 0, y: 0, z: 1 }),
    };
  else if (s.tool === "rotate" && s.pts.length >= 2) {
    const [c, ref] = s.pts;
    const a0 = Math.atan2(ref.y - c.y, ref.x - c.x),
      a1 = Math.atan2(hit.cursor.y - c.y, hit.cursor.x - c.x);
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    next.value = d;
  }
  return next;
}

/** Valore da mostrare nella casella delle misure. */
export function readout(s: Session): string {
  const m = (n: number) => `${n.toFixed(2)} m`;
  const c = effectiveCursor(s);
  if (s.tool === "tape" && s.measured !== null && !s.pts.length) return m(s.measured);
  if (!s.pts.length && !s.face) return s.measured !== null ? m(s.measured) : "";
  const first = s.pts[0];
  if (s.tool === "line" && c) return m(dist2(c, s.pts.at(-1)!));
  if (s.tool === "tape" && c) return m(dist3(c, first));
  if (s.tool === "rect" && c) return `${Math.abs(c.x - first.x).toFixed(2)} ; ${Math.abs(c.y - first.y).toFixed(2)}`;
  if (s.tool === "circle" && c) return m(dist2(c, first));
  if (s.tool === "pushpull" || s.tool === "offset") return m(Math.abs(effectiveValue(s))) ;
  if (s.tool === "move" && c) return m(dist3({ ...c, z: s.lock === "z" ? c.z : first.z }, first));
  if (s.tool === "rotate" && s.pts.length >= 2)
    return `${((Math.abs(angleValue(s)) * 180) / Math.PI).toFixed(1)}°`;
  return "";
}

export function hint(s: Session): string {
  switch (s.tool) {
    case "line":
      return s.pts.length
        ? "Clic per il punto successivo · torna al primo per chiudere la faccia · Invio termina · digita la lunghezza"
        : "Clic per iniziare la linea";
    case "rect":
      return s.pts.length ? "Clic per l'angolo opposto · digita larghezza;profondità" : "Clic sul primo angolo";
    case "circle":
      return s.pts.length ? "Clic per il raggio · digita il raggio" : "Clic sul centro";
    case "pushpull":
      return s.face ? "Muovi e clicca · digita la distanza" : "Clicca una faccia · doppio clic ripete l'ultima distanza";
    case "offset":
      return s.face ? "Muovi e clicca · digita la distanza" : "Clicca una faccia orizzontale";
    case "move":
      return s.pts.length ? "Clic sul punto di arrivo · ↑ blocca sul verticale · Ctrl copia · digita la distanza" : "Clicca il volume e il punto di partenza";
    case "rotate":
      return s.pts.length === 0 ? "Clicca il volume e il centro" : s.pts.length === 1 ? "Clic per la direzione di riferimento" : "Clic per l'angolo · digita i gradi";
    case "erase":
      return "Clicca un volume o una linea da cancellare";
    case "tape":
      return s.pts.length ? "Clic sul secondo punto" : "Clic sul primo punto";
    case "orbit":
      return "Trascina per orbitare";
    case "pan":
      return "Trascina per spostare la vista";
    default:
      return "Clicca un volume per selezionarlo · Canc lo elimina";
  }
}

const reset = (s: Session, extra: Partial<Session> = {}): Session => ({
  ...newSession(s.tool, s),
  ...extra,
});

/** Chiude una catena di linee aperta: le linee diventano spigoli liberi. */
export function finishLine(project: Project, floorId: string, s: Session, newId: Make): Outcome {
  if (s.tool !== "line" || s.pts.length < 2) return { session: reset(s) };
  const lines: SketchLine[] = s.pts.slice(1).map((end, i) => ({
    id: newId(),
    floorId,
    start: s.pts[i],
    end,
  }));
  return {
    session: reset(s),
    project: { ...project, sketchLines: [...linesOf(project), ...lines] },
  };
}

/** Clic (o Invio) sul punto indicato dall'ultimo movimento. */
export function click(
  project: Project,
  floorId: string,
  s0: Session,
  hit: Hit,
  newId: Make,
  options: { copy?: boolean } = {},
): Outcome {
  const s = hover(s0, hit);
  const c = effectiveCursor(s);
  const solids = solidsOf(project);
  switch (s.tool) {
    case "select":
      return { session: { ...s, selectedId: hit.pick?.face.solidId ?? null } };
    case "line": {
      if (!c) return { session: s };
      if (!s.pts.length) return { session: { ...s, pts: [c], typed: "" } };
      if (dist3(c, s.pts.at(-1)!) < EPS) return { session: s };
      const r = candidate(project, floorId, s, newId);
      if (r.error) return { session: s, error: r.error };
      if (s.pts.length >= 3 && dist2(c, s.pts[0]) < 1e-4)
        return { session: reset(s), project: r.project };
      return { session: { ...s, pts: [...s.pts, c], typed: "" } };
    }
    case "rect":
    case "circle": {
      if (!c) return { session: s };
      if (!s.pts.length) return { session: { ...s, pts: [c], typed: "" } };
      const r = candidate(project, floorId, s, newId);
      return r.project === project
        ? { session: s }
        : { session: reset(s), project: r.project };
    }
    case "pushpull":
    case "offset": {
      if (!s.face) {
        const face = hit.pick?.face;
        if (!face || (s.tool === "offset" && face.kind !== "top"))
          return { session: s, error: s.tool === "offset" ? "Scegli una faccia orizzontale." : undefined };
        return { session: { ...s, face, pts: [hit.pick!.point], value: 0, typed: "" } };
      }
      const v = value(s);
      if (Math.abs(v) < EPS) return { session: reset(s) };
      const r = candidate(project, floorId, s, newId);
      if (r.error) return { session: reset(s), error: r.error };
      return {
        session: reset(s, { lastDistance: s.tool === "pushpull" ? v : s.lastDistance }),
        project: r.project,
      };
    }
    case "move": {
      if (!s.pts.length) {
        const id = s.selectedId ?? hit.pick?.face.solidId;
        if (!id || !c) return { session: s };
        return { session: { ...s, solidId: id, pts: [c], typed: "" } };
      }
      const r = candidate(project, floorId, s, newId);
      if (!options.copy) return { session: reset(s, { selectedId: s.solidId ?? null }), project: r.project };
      const source = solids.find((o) => o.id === s.solidId);
      const moved = solidsOf(r.project).find((o) => o.id === s.solidId);
      return source && moved
        ? {
            session: reset(s),
            project: withSolids(project, [...solids, { ...moved, id: newId() }]),
          }
        : { session: reset(s) };
    }
    case "rotate": {
      if (!s.pts.length) {
        const id = s.selectedId ?? hit.pick?.face.solidId;
        if (!id || !c) return { session: s };
        return { session: { ...s, solidId: id, pts: [c], typed: "" } };
      }
      if (s.pts.length === 1) {
        if (!c || dist2(c, s.pts[0]) < EPS) return { session: s };
        return { session: { ...s, pts: [...s.pts, c], value: 0, typed: "" } };
      }
      const r = candidate(project, floorId, s, newId);
      return { session: reset(s), project: r.project };
    }
    case "erase": {
      if (hit.lineId)
        return {
          session: s,
          project: { ...project, sketchLines: linesOf(project).filter((l) => l.id !== hit.lineId) },
        };
      const id = hit.pick?.face.solidId;
      return id
        ? { session: { ...s, selectedId: null }, project: withSolids(project, solids.filter((o) => o.id !== id)) }
        : { session: s };
    }
    case "tape": {
      if (!c) return { session: s };
      if (!s.pts.length) return { session: { ...s, pts: [c], measured: null } };
      return { session: { ...s, pts: [], measured: dist3(c, s.pts[0]) } };
    }
    default:
      return { session: s };
  }
}

/** Doppio clic con Tira/Spingi: ripete l'ultima distanza sulla faccia sotto il cursore. */
export function repeatPushPull(project: Project, s: Session, hit: Hit): Outcome {
  const face = hit.pick?.face;
  if (s.tool !== "pushpull" || s.lastDistance === null || !face) return { session: s };
  const r = pushPull(solidsOf(project), face, s.lastDistance);
  return r.error
    ? { session: s, error: r.error }
    : { session: reset(s, { lastDistance: s.lastDistance }), project: withSolids(project, r.solids) };
}

export function deleteSelected(project: Project, s: Session): Outcome {
  if (!s.selectedId) return { session: s };
  return {
    session: { ...s, selectedId: null },
    project: withSolids(
      project,
      solidsOf(project).filter((o) => o.id !== s.selectedId),
    ),
  };
}

export const faceOf = (project: Project, solidId: string, kind: Face["kind"]) =>
  solidFaces(solidsOf(project).find((o) => o.id === solidId)!).find((f) => f.kind === kind);
