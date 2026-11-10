import type { Project, Solid, SketchLine } from "@/schemas/project";
import {
  ccw,
  circle,
  dist2,
  dist3,
  isSimple,
  lineParameter,
  moveSolid,
  moveTopVertices,
  offsetFace,
  offsetPolygon,
  pushPull,
  rayOnPlane,
  rectangle,
  roofSolids,
  rotateSolid,
  signedDistance,
  solidFaces,
  splitSolid,
  sub3,
  type Face,
  type P2,
  type P3,
  type PickResult,
  type Ray,
  type RoofStyle,
} from "./geometry";
import { roofHeightAt, roofPlanes } from "../geometry/ceilings";
import { updateRoom } from "../project";

export type ToolName =
  | "select"
  | "line"
  | "rect"
  | "circle"
  | "pushpull"
  | "offset"
  | "move"
  | "rotate"
  | "roof"
  | "erase"
  | "tape"
  | "orbit"
  | "pan";

/** Facce del soffitto (o delle falde) delle stanze: Tira/Spingi e Tetto le usano come facce vere. */
export const ROOM_FACE = "room:";
export const isRoomFace = (solidId: string | undefined) =>
  !!solidId?.startsWith(ROOM_FACE);
const roomIdOf = (solidId: string) => solidId.slice(ROOM_FACE.length).split("|")[0];

export function roomFaceSolids(project: Project, floorId: string): Solid[] {
  return project.rooms
    .filter((room) => room.floorId === floorId && room.geometryStatus === "closed")
    .flatMap((room) =>
      room.roof
        ? roofPlanes(project, room).map((polygon, k) => ({
            id: `${ROOM_FACE}${room.id}|${k}`,
            floorId,
            profile: polygon.map((p) => ({ ...p, top: roofHeightAt(project, room, p) })),
            baseZ: room.heightM,
            heightM: 0,
          }))
        : [
            {
              id: `${ROOM_FACE}${room.id}`,
              floorId,
              profile: room.polygon,
              baseZ: room.heightM,
              heightM: 0,
            },
          ],
    );
}

/**
 * Faccia di appoggio per il tetto sull'intera casa: inviluppo convesso dei muri del piano,
 * allargato di mezzo spessore (filo esterno), alla quota della stanza più alta.
 */
export function houseFace(project: Project, floorId: string): Face | null {
  const walls = project.walls.filter((w) => w.floorId === floorId);
  const rooms = project.rooms.filter((r) => r.floorId === floorId);
  if (walls.length < 3 || !rooms.length) return null;
  const pts = walls.flatMap((w) => [w.start, w.end]).sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: P2, a: P2, b: P2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: P2[]) => {
    const out: P2[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  const thickness = Math.max(...walls.map((w) => w.thickness));
  const outline = offsetPolygon(hull, thickness / 2) ?? hull;
  if (outline.length < 3) return null;
  const z = Math.max(...rooms.map((r) => r.heightM));
  return {
    solidId: `${ROOM_FACE}casa`,
    kind: "top",
    index: 0,
    hole: false,
    normal: { x: 0, y: 0, z: 1 },
    polygon: outline.map((p) => ({ x: p.x, y: p.y, z })),
    z,
  };
}

/** Tira/Spingi sul soffitto della stanza: cambia l'altezza; sulla falda alza il colmo. */
function roomPushPull(project: Project, face: Face, d: number): { project: Project; error?: string } {
  const room = project.rooms.find((r) => r.id === roomIdOf(face.solidId));
  if (!room) return { project, error: "Stanza inesistente." };
  if (face.kind !== "top") return { project };
  if (room.roof) {
    const ridgeHeightM = room.roof.ridgeHeightM + d;
    if (ridgeHeightM <= room.heightM + 0.05 || ridgeHeightM > 30)
      return { project, error: "Il colmo deve restare sopra la gronda e sotto i 30 m." };
    return { project: updateRoom(project, room.id, { roof: { ...room.roof, ridgeHeightM } }) };
  }
  const heightM = room.heightM + d;
  if (heightM < 1.5 || heightM > 30)
    return { project, error: "Altezza della stanza fra 1,5 e 30 m." };
  // Lo schema rifiuta controsoffitti e fasce non sotto il soffitto: meglio dirlo qui.
  const lowest = Math.max(
    room.ceilingHeightM ?? 0,
    ...(room.ceilingBands ?? []).map((b) => b.elevationM),
  );
  if (heightM <= lowest)
    return {
      project,
      error: `Il soffitto deve restare sopra il controsoffitto (${lowest.toFixed(2)} m).`,
    };
  return { project: updateRoom(project, room.id, { heightM }) };
}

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
  /** Sposta su vertice o spigolo: i punti della faccia superiore da spostare. */
  targets?: P3[];
  roofStyle: RoofStyle;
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
  roofStyle: previous?.roofStyle ?? "gable",
});

export type Hit = {
  ray: Ray;
  cursor: P3;
  pick: PickResult | null;
  lineId: string | null;
  /** Spigolo o vertice della faccia superiore sotto il cursore (Sposta). */
  edge?: [P3, P3] | null;
  vertex?: P3 | null;
};
/** Il volume colpito, ignorando soffitti e falde delle stanze. */
const pickedSolid = (hit: Hit) =>
  isRoomFace(hit.pick?.face.solidId) ? undefined : hit.pick?.face.solidId;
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
  if (s.tool === "pushpull" || s.tool === "offset" || s.tool === "roof") return s.face?.z ?? 0;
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
  if (s.tool === "line" && s.pts.length === 1 && cursor) {
    // Da spigolo a spigolo della stessa faccia: la divide (base per il tetto a due falde).
    const split = splitSolid(solids, floorId, s.pts[0], cursor, newId);
    if (split) return { project: withSolids(project, split) };
  }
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
  if (s.tool === "pushpull" && s.face && isRoomFace(s.face.solidId))
    return roomPushPull(project, s.face, value(s));
  if (s.tool === "roof" && s.face) {
    const r = roofSolids(s.face.polygon, s.face.z, value(s), s.roofStyle, floorId, newId);
    return r.error ? { project, error: r.error } : { project: withSolids(project, [...solids, ...r.solids]) };
  }
  if (s.tool === "move" && s.targets && s.pts.length && cursor) {
    const delta =
      s.lock === "z"
        ? { x: 0, y: 0, z: cursor.z - s.pts[0].z }
        : sub3({ ...cursor, z: s.pts[0].z }, s.pts[0]);
    const r = moveTopVertices(solids, floorId, s.targets, delta);
    if (r.error) return { project, error: r.error };
    // Le linee libere attaccate ai punti spostati li seguono.
    const moved = (p: P3) =>
      s.targets!.some((t) => dist3(t, p) < 2e-3) ? { x: p.x + delta.x, y: p.y + delta.y, z: p.z + delta.z } : p;
    return {
      project: {
        ...withSolids(project, r.solids),
        sketchLines: project.sketchLines?.map((l) => ({ ...l, start: moved(l.start), end: moved(l.end) })),
      },
    };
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
  else if (s.tool === "roof" && s.face && s.pts.length)
    next.value = lineParameter(hit.ray, s.pts[0], { x: 0, y: 0, z: 1 });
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
  if (s.tool === "roof" && s.face) {
    const rise = effectiveValue(s);
    const r = roofSolids(s.face.polygon, s.face.z, rise, s.roofStyle, "", () => "");
    return `colmo ${m(rise)} · ${r.pitchDeg.toFixed(0)}°`;
  }
  if (s.tool === "pushpull" || s.tool === "offset") return m(Math.abs(effectiveValue(s))) ;
  if (s.tool === "move" && c) return m(dist3({ ...c, z: s.lock === "z" ? c.z : first.z }, first));
  if (s.tool === "rotate" && s.pts.length >= 2)
    return `${((Math.abs(angleValue(s)) * 180) / Math.PI).toFixed(1)}°`;
  return "";
}

/** Istruzione del passo corrente, con il numero del passo: dice sempre cosa fare adesso. */
export function hint(s: Session): string {
  switch (s.tool) {
    case "line":
      return s.pts.length
        ? "2/2 · Clic sul punto successivo. Da spigolo a spigolo di una faccia la divide in due · torna al primo punto per chiudere · Invio termina · digita la lunghezza"
        : "1/2 · Clic dove inizia la linea";
    case "rect":
      return s.pts.length ? "2/2 · Clic sull'angolo opposto · digita larghezza;profondità (es. 4;3)" : "1/2 · Clic sul primo angolo (anche sul soffitto di una stanza)";
    case "circle":
      return s.pts.length ? "2/2 · Clic per il raggio · digita il raggio" : "1/2 · Clic sul centro";
    case "pushpull":
      return s.face
        ? isRoomFace(s.face.solidId)
          ? "2/2 · Muovi in su o in giù e clicca: cambia altezza della stanza o del colmo · digita la distanza"
          : "2/2 · Muovi e clicca · digita la distanza"
        : "1/2 · Clicca una faccia, anche il soffitto o la falda di una stanza · doppio clic ripete l'ultima distanza";
    case "offset":
      return s.face ? "2/2 · Muovi e clicca · digita la distanza" : "1/2 · Clicca una faccia orizzontale";
    case "move":
      if (s.pts.length)
        return s.targets
          ? "2/2 · ↑ asse blu per alzare (colmo) · → rosso · ← verde · clic sul punto di arrivo · digita la distanza"
          : "2/2 · Clic sul punto di arrivo · ↑ asse blu · Ctrl copia · digita la distanza";
      return "1/2 · Clicca un volume, uno spigolo o un vertice della faccia superiore";
    case "rotate":
      return s.pts.length === 0 ? "1/3 · Clicca il volume e il centro" : s.pts.length === 1 ? "2/3 · Clic per la direzione di riferimento" : "3/3 · Clic per l'angolo · digita i gradi";
    case "roof":
      return s.face
        ? `2/2 · Muovi in su e clicca per l'altezza del colmo · digita i metri · Tab: ${s.roofStyle === "gable" ? "a padiglione" : "a due falde"}`
        : `1/2 · Clicca una faccia orizzontale o il soffitto di una stanza · Maiusc+clic: tetto su tutta la casa · tetto ${s.roofStyle === "gable" ? "a due falde" : "a padiglione"} (Tab cambia)`;
    case "erase":
      return "Clicca un volume o una linea da cancellare";
    case "tape":
      return s.pts.length ? "2/2 · Clic sul secondo punto" : "1/2 · Clic sul primo punto";
    case "orbit":
      return "Trascina per orbitare · rotellina per lo zoom";
    case "pan":
      return "Trascina per spostare la vista";
    default:
      return "Clicca un volume per selezionarlo · Canc lo elimina · scegli uno strumento a sinistra";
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
  options: { copy?: boolean; whole?: boolean } = {},
): Outcome {
  const s = hover(s0, hit);
  const c = effectiveCursor(s);
  const solids = solidsOf(project);
  switch (s.tool) {
    case "select":
      return { session: { ...s, selectedId: pickedSolid(hit) ?? null } };
    case "line": {
      if (!c) return { session: s };
      if (!s.pts.length) return { session: { ...s, pts: [c], typed: "" } };
      if (dist3(c, s.pts.at(-1)!) < EPS) return { session: s };
      const r = candidate(project, floorId, s, newId);
      if (r.error) return { session: s, error: r.error };
      // Faccia divisa: il gesto finisce qui, come in SketchUp.
      if (s.pts.length === 1 && solidsOf(r.project).length > solids.length)
        return { session: reset(s), project: r.project };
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
    case "roof": {
      if (!s.face) {
        const face = options.whole ? houseFace(project, floorId) : hit.pick?.face;
        const horizontal = face?.kind === "top" && face.polygon.every((p) => Math.abs(p.z - face.z) < 1e-4);
        if (!face || !horizontal)
          return {
            session: s,
            error: options.whole
              ? "Servono muri e stanze sul piano per il tetto sull'intera casa."
              : "Scegli una faccia orizzontale o il soffitto piano di una stanza.",
          };
        const anchor = { x: hit.cursor.x, y: hit.cursor.y, z: face.z };
        return { session: { ...s, face, pts: [anchor], value: 0, typed: "" } };
      }
      const r = candidate(project, floorId, s, newId);
      if (r.error) return { session: s, error: r.error };
      return { session: reset(s), project: r.project };
    }
    case "pushpull":
    case "offset": {
      if (!s.face) {
        const face = hit.pick?.face;
        if (!face || (s.tool === "offset" && (face.kind !== "top" || isRoomFace(face.solidId))))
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
        // Vertice o spigolo della faccia superiore: si sposta solo quello (colmo, falde).
        if (hit.vertex)
          return { session: { ...s, targets: [hit.vertex], pts: [hit.vertex], typed: "" } };
        if (hit.edge && c)
          return { session: { ...s, targets: [...hit.edge], pts: [c], typed: "" } };
        const id = s.selectedId ?? pickedSolid(hit);
        if (!id || !c) return { session: s };
        return { session: { ...s, solidId: id, pts: [c], typed: "" } };
      }
      const r = candidate(project, floorId, s, newId);
      if (s.targets)
        return r.error
          ? { session: s, error: r.error }
          : { session: reset(s), project: r.project };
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
        const id = s.selectedId ?? pickedSolid(hit);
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
      const id = pickedSolid(hit);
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
  if (s.tool !== "pushpull" || s.lastDistance === null || !face || isRoomFace(face.solidId)) return { session: s };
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
