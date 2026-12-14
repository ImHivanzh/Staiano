import type { Point, Project, Room } from "@/schemas/project";
import { airTerminalFaceWidthMm, airTerminalVariant, linearTerminalSlots } from "@/domain/air-terminals/geometry";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { ceilingBandPolygon, directEffectiveElevationM } from "./ceilings";
import { isSlotOnlyAtCeiling } from "./slot-ceiling";
import { clipToConvex, convexUnion } from "./pillars";
import {
  area,
  distance,
  lineIntersection,
  pointInPolygon,
  selfIntersects,
  signedArea,
} from "@/domain/geometry/primitives";
import { openRing } from "./ceiling-shell";

/** Il telaio copre il bordo: il foro resta sotto la cornice e mostra il plenum. */
const FRAME_COVER_M = 0.01;

/**
 * Fori nel controsoffitto sopra le bocchette a soffitto, in coordinate di
 * pianta. Senza foro il piano del cartongesso taglia le alette della griglia
 * (righe di z-fighting) e, guardando nelle fessure, si vede il cartongesso
 * invece del plenum.
 */
export function ceilingOpenings(project: Project, room: Room): Point[][] {
  const openings: Point[][] = [];
  // Una bocchetta diretta sul plenum resta "wall" nei dati ma è resa a
  // soffitto (DeviceMeshes): senza foro il cartongesso la copre da sotto.
  const directIds = new Set(
    (project.plenums ?? []).flatMap((plenum) =>
      plenum.directTerminalId ? [plenum.directTerminalId] : [],
    ),
  );
  for (const terminal of project.airTerminals) {
    if (
      terminal.roomId !== room.id ||
      (terminal.mounting !== "ceiling" && !directIds.has(terminal.id)) ||
      terminal.elevationM === null ||
      needsTerminalReconfiguration(terminal)
    )
      continue;
    const faceWidth = airTerminalFaceWidthMm(terminal) / 1000;
    const faceHeight = terminal.heightMm / 1000;
    const center = { x: terminal.position.x, y: terminal.position.y };
    // Assi della faccia: larghezza lungo la parete, altezza verso la stanza.
    const along = {
      x: Math.cos(terminal.rotation),
      y: Math.sin(terminal.rotation),
    };
    const across = {
      x: -Math.sin(terminal.rotation),
      y: Math.cos(terminal.rotation),
    };
    // Lineare a filo controsoffitto: un foro per feritoia, senza il rettangolo
    // del telaio (che in vista resta nascosto dal cartongesso).
    // Diretta sul fondo sopra il controsoffitto: la quota effettiva è il
    // piano del soffitto sotto l'impronta (clamp di syncAttachedPlenums),
    // anche se quella salvata è ancora la posa vecchia sul fondo.
    const ceilingTerminal = directIds.has(terminal.id)
      ? {
          ...terminal,
          mounting: "ceiling" as const,
          elevationM: directEffectiveElevationM(project, terminal),
        }
      : terminal;
    if (isSlotOnlyAtCeiling(project, room, ceilingTerminal)) {
      const variant = airTerminalVariant(terminal);
      if (!variant?.slotCount) continue;
      for (const slot of linearTerminalSlots(variant, faceWidth, faceHeight, 0)) {
        const [cx, cy] = slot.position;
        const [sx, sy] = slot.scale;
        const polygon: Point[] = (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as const
        ).map(([u, v]) => ({
          x: center.x + along.x * (cx + (u * sx) / 2) + across.x * (cy + (v * sy) / 2),
          y: center.y + along.y * (cx + (u * sx) / 2) + across.y * (cy + (v * sy) / 2),
        }));
        if (polygon.every((point) => pointInPolygon(point, room.polygon)))
          openings.push(polygon);
      }
      continue;
    }
    // Dirette: il collo dal fondo del plenum (sezione del foro = faccia
    // meno 12 mm) attraversa la lastra — il foro deve contenerlo, la cornice
    // (faccia piena) copre comunque il bordo con 6 mm/lato. Con la copertura
    // standard di 10 mm/lato il collo taglierebbe la lastra ai bordi.
    const coverM = directIds.has(terminal.id) ? 0.006 : FRAME_COVER_M;
    const width = faceWidth - coverM * 2;
    const height = faceHeight - coverM * 2;
    if (!(width > 0.01) || !(height > 0.01)) continue;
    const polygon: Point[] = [];
    if (terminal.shape === "circle") {
      const radius = Math.min(width, height) / 2;
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        polygon.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        });
      }
    } else {
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const)
        polygon.push({
          x:
            center.x +
            (along.x * (u * width)) / 2 +
            (across.x * (v * height)) / 2,
          y:
            center.y +
            (along.y * (u * width)) / 2 +
            (across.y * (v * height)) / 2,
        });
    }
    // Un foro che esce dalla stanza romperebbe la triangolazione del piano.
    if (polygon.every((point) => pointInPolygon(point, room.polygon)))
      openings.push(polygon);
  }
  return openings;
}

/**
 * Inset uniforme per-spigolo: ogni lato spostato verso l'interno di `insetM`,
 * i vertici sono le intersezioni dei lati offset consecutivi (pattern di
 * rooms.ts). Null se l'inset collassa il poligono (fascia più sottile di
 * 2×inset): il chiamante ricade sull'impronta piena.
 */
function insetPolygon(polygon: Point[], insetM: number): Point[] | null {
  const ring = openRing(polygon);
  if (ring.length < 3) return null;
  const orientation = signedArea(ring) >= 0 ? 1 : -1;
  const lines = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const v = { x: b.x - a.x, y: b.y - a.y };
    const len = Math.hypot(v.x, v.y);
    if (len < 1e-12) return null;
    // Normale interna: a sinistra del verso se CCW, a destra se CW.
    const n = {
      x: (orientation * -v.y * insetM) / len,
      y: (orientation * v.x * insetM) / len,
    };
    return [
      { x: a.x + n.x, y: a.y + n.y },
      { x: b.x + n.x, y: b.y + n.y },
    ] as const;
  });
  if (lines.some((line) => !line)) return null;
  const inset: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const previous = lines[(i - 1 + ring.length) % ring.length]!;
    const current = lines[i]!;
    const hit = lineIntersection(previous[0], previous[1], current[0], current[1]);
    if (hit) inset.push(hit);
    else if (distance(previous[1], current[0]) < 1e-5) inset.push(current[0]);
    else return null;
  }
  if (
    inset.length < 3 ||
    Math.sign(signedArea(inset)) !== orientation ||
    Math.abs(signedArea(inset)) < 1e-9 ||
    selfIntersects(inset) ||
    inset.some((p) => !pointInPolygon(p, ring))
  )
    return null;
  return inset;
}

/**
 * Fori del piano misurato (controsoffitto a ceilingHeightM): le impronte
 * fascia — il cui top sta alla stessa quota nel guscio — sono ritagliate
 * come fori inset 2 mm per lato (un inset per-spigolo, non lo scaling verso
 * il centroide di clipOpeningToPolygon che lascia alle estremità strip
 * complanari col top fascia), altrimenti i due piani complanari sfarfallano.
 * Un foro terminale che interseca esattamente una fascia si fonde nel
 * foro-impronta di quella fascia (unione piena, niente foro sovrapposto in
 * ShapeGeometry): resta anche il foro nella faccia inferiore della fascia.
 * Quello che interseca due o più fasce esce per intero. Le impronte sono
 * rettangoli convessi, il test di intersezione è l'area del clip
 * Sutherland–Hodgman esistente.
 */
export function measuredCeilingOpenings(
  project: Project,
  room: Room,
): Point[][] {
  const openings = ceilingOpenings(project, room);
  const bands = (room.ceilingBands ?? [])
    .map((band) => ceilingBandPolygon(project, room, band))
    .filter((polygon) => polygon.length >= 3);
  if (!bands.length) return openings;
  const bandHoles = bands.map(
    (polygon) => insetPolygon(polygon, 0.002) ?? polygon,
  );
  const kept: Point[][] = [];
  for (const hole of openings) {
    const hits = bands
      .map((polygon, index) =>
        area(clipToConvex(hole, polygon)) > 1e-8 ? index : -1,
      )
      .filter((index) => index >= 0);
    if (!hits.length) kept.push(hole);
    else if (hits.length === 1)
      bandHoles[hits[0]] = convexUnion(bandHoles[hits[0]], hole);
  }
  return [...kept, ...bandHoles];
}
