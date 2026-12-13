import type { Pillar, Point, Project, Room, Selection } from "@/schemas/project";
import { newId } from "@/domain/project";
import {
  area,
  cross,
  distance,
  lineIntersection,
  pointInPolygon,
  projection,
  signedArea,
  subtract,
} from "./primitives";
import { minimumCeilingHeightM } from "./ceilings";
import { projectDeviceEnvelopes } from "./device-envelope";
import { roomCeilingHeightM } from "../air-conditioning/elevation";
import { footprintCorners } from "./footprint";

export const isBeam = (p: Pillar) => p.kind === "beam";
/** Finto pilastro in cartongesso: pannelli perimetrali con interno vuoto. */
export const isCasing = (p: Pillar) => p.kind === "drywall";
/** Falsa trave cava in cartongesso: due fianchi, fondo aperto, interno attraversabile. */
export const isHollowBeam = (p: Pillar) => isBeam(p) && !!p.hollow;
/** Elemento cavo a pannelli (finto pilastro o falsa trave). */
export const isPanelled = (p: Pillar) => isCasing(p) || isHollowBeam(p);
/** Spessore dei pannelli del finto pilastro. */
export const DRYWALL_PANEL_M = 0.0125;
export const casingTooThin = (widthMm: number, depthMm: number) =>
  widthMm <= DRYWALL_PANEL_M * 2000 || depthMm <= DRYWALL_PANEL_M * 2000;
/** La falsa trave ha bisogno di 2 pannelli: sezione e altezza oltre 25 mm. */
export const beamCasingTooThin = (depthMm: number, heightMm: number) =>
  depthMm <= 25 || heightMm <= 25;

/** Passo dei tasti Numpad + / − sulla sezione di travi e false travi. */
export const BEAM_SECTION_STEP_MM = 50;

/** Sezione minima: i due pannelli da 12,5 mm della falsa trave più un margine. */
const BEAM_DEPTH_MIN_MM = 30;
/** Lo schema ferma `depthMm` a 10 m. */
const BEAM_DEPTH_MAX_MM = 10000;

const beamDepthMm = (beam: Pillar, deltaMm: number) =>
  Math.min(
    BEAM_DEPTH_MAX_MM,
    Math.max(BEAM_DEPTH_MIN_MM, Math.round(beam.depthMm + deltaMm)),
  );

/** Travi e false travi della selezione: il Numpad agisce su queste, non sui muri. */
export function selectedBeams(
  project: Project,
  selection: Selection[],
): Pillar[] {
  return selection
    .map((item) => project.pillars?.find((p) => p.id === item.id))
    .filter((p): p is Pillar => !!p && isBeam(p));
}

/** Il passo cambia davvero la sezione: al minimo o al massimo il tasto non fa nulla. */
export const beamSectionChanges = (beam: Pillar, deltaMm: number) =>
  isBeam(beam) && beamDepthMm(beam, deltaMm) !== beam.depthMm;

/**
 * Numpad + / −: la sezione in pianta della trave cresce o cala a passi. La
 * lunghezza resta quella disegnata e la falsa trave non scende sotto i pannelli.
 */
export function growBeamSection(
  project: Project,
  id: string,
  deltaMm: number,
): Project {
  const beam = project.pillars?.find((p) => p.id === id);
  if (!beam || !isBeam(beam)) return project;
  const depthMm = beamDepthMm(beam, deltaMm);
  if (depthMm === beam.depthMm) return project;
  return {
    ...project,
    pillars: project.pillars!.map((p) => (p.id === id ? { ...p, depthMm } : p)),
  };
}

export const pillarNoun = (p: Pillar) =>
  isHollowBeam(p)
    ? "falsa trave"
    : isBeam(p)
      ? "trave"
      : isCasing(p)
        ? "finto pilastro"
        : "pilastro";
export const pillarPlural = (p: Pillar) =>
  isHollowBeam(p)
    ? "false travi"
    : isBeam(p)
      ? "travi"
      : isCasing(p)
        ? "finti pilastri"
        : "pilastri";

/**
 * Quote [min, max] del volume: pilastro e finto pilastro partono dal pavimento,
 * la trave pende dalla faccia del controsoffitto (o dal solaio se assente).
 */
export function pillarSpanM(project: Project, p: Pillar): [number, number] {
  if (!isBeam(p)) return [0, p.heightMm / 1000];
  // La trave può stare a cavallo del muro: basta che l'impronta tocchi la stanza.
  const footprint = footprintCorners(
    p.position,
    p.widthMm / 1000,
    p.depthMm / 1000,
    p.rotation,
  );
  const rooms = project.rooms.filter(
    (r) =>
      r.floorId === p.floorId &&
      [p.position, ...footprint].some((point) =>
        pointInPolygon(point, r.polygon),
      ),
  );
  const tops = rooms
    .map((room) => minimumCeilingHeightM(project, room, footprint))
    .filter((value) => value > 0);
  const top = tops.length
    ? Math.min(...tops)
    : project.projectSettings.defaultHeightM;
  return [Math.max(0, top - p.heightMm / 1000), top];
}

export type CasingPanel = {
  /** Centro locale nel sistema del pilastro (x lungo la larghezza, y la profondità). */
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  /** Rotazione del pannello nel sistema del pilastro: assente = assi allineati. */
  rotation?: number;
  /** Banda verticale del pannello: se assente vale quella dell'elemento. */
  lowM?: number;
  highM?: number;
};

/** Un contorno appoggiato a un muro usa il muro come schiena, senza seconda lastra. */
function edgeHasBackingWall(
  pillar: Pillar,
  a: Point,
  b: Point,
  walls: Project["walls"],
) {
  const rotate = (point: Point): Point => ({
    x:
      pillar.position.x +
      point.x * Math.cos(pillar.rotation) -
      point.y * Math.sin(pillar.rotation),
    y:
      pillar.position.y +
      point.x * Math.sin(pillar.rotation) +
      point.y * Math.cos(pillar.rotation),
  });
  const start = rotate(a),
    end = rotate(b),
    edgeLength = distance(start, end);
  if (edgeLength < 1e-6) return false;
  return walls.some((wall) => {
    if (wall.floorId !== pillar.floorId) return false;
    const wallLength = distance(wall.start, wall.end);
    if (wallLength < 1e-6) return false;
    const alignment =
      Math.abs(
        (end.x - start.x) * (wall.end.x - wall.start.x) +
          (end.y - start.y) * (wall.end.y - wall.start.y),
      ) /
      (edgeLength * wallLength);
    if (alignment < 0.995) return false;
    const projectedStart = projection(start, wall.start, wall.end),
      projectedEnd = projection(end, wall.start, wall.end),
      tolerance = wall.thickness / 2 + 0.02;
    return (
      distance(start, projectedStart) <= tolerance &&
      distance(end, projectedEnd) <= tolerance &&
      distance(projectedStart, projectedEnd) >=
        Math.min(edgeLength, wallLength) * 0.8
    );
  });
}

/** Un pannello per lato del contorno, appoggiato dall'interno al filo esterno. */
function outlinePanels(
  profile: Point[],
  omitEdge: (a: Point, b: Point) => boolean = () => false,
): CasingPanel[] {
  const t = DRYWALL_PANEL_M;
  // L'interno del giro sta a sinistra dei lati orari: il verso si legge dall'area.
  const inward = signedArea(profile) >= 0 ? 1 : -1;
  return profile.flatMap((a, index) => {
    const b = profile[(index + 1) % profile.length];
    if (omitEdge(a, b)) return [];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy);
    if (length < 1e-6) return [];
    const offset = (t / 2) * inward;
    return [
      {
        x: (a.x + b.x) / 2 - (dy / length) * offset,
        y: (a.y + b.y) / 2 + (dx / length) * offset,
        // I lati si allungano di mezzo spessore: gli angoli restano chiusi.
        widthM: length + t,
        depthM: t,
        rotation: Math.atan2(dy, dx),
      },
    ];
  });
}

/**
 * Pannelli del finto pilastro: un lato per ogni tratto del contorno, salvo
 * quello appoggiato a un muro esistente. L'interno resta libero.
 */
export function casingPanels(
  p: Pillar,
  walls: Project["walls"] = [],
): CasingPanel[] {
  if (p.profile?.length)
    return outlinePanels(p.profile, (a, b) =>
      edgeHasBackingWall(p, a, b, walls),
    );
  const t = DRYWALL_PANEL_M;
  const widthM = p.widthMm / 1000,
    depthM = p.depthMm / 1000;
  if (widthM <= 2 * t || depthM <= 2 * t) return [];
  return [
    { x: 0, y: -(depthM / 2 - t / 2), widthM, depthM: t },
    { x: 0, y: depthM / 2 - t / 2, widthM, depthM: t },
    { x: -(widthM / 2 - t / 2), y: 0, widthM: t, depthM: depthM - 2 * t },
    { x: widthM / 2 - t / 2, y: 0, widthM: t, depthM: depthM - 2 * t },
  ];
}

/**
 * Due pannelli della falsa trave: i fianchi a tutta altezza. Il fondo resta
 * aperto, così il flessibile può scendere nella trave e uscire verso la
 * bocchetta; le testate sono aperte e il centro è vuoto.
 */
export function beamCasingPanels(
  p: Pillar,
  low: number,
  high: number,
): CasingPanel[] {
  const t = DRYWALL_PANEL_M;
  const widthM = p.widthMm / 1000,
    depthM = p.depthMm / 1000;
  if (depthM <= 2 * t || high - low <= t) return [];
  return [
    {
      x: 0,
      y: -(depthM / 2 - t / 2),
      widthM,
      depthM: t,
      lowM: low,
      highM: high,
    },
    { x: 0, y: depthM / 2 - t / 2, widthM, depthM: t, lowM: low, highM: high },
  ];
}

/** Centro del pannello in coordinate mondo, ruotato secondo il pilastro. */
export function casingPanelCenter(p: Pillar, panel: CasingPanel): Point {
  const cos = Math.cos(p.rotation),
    sin = Math.sin(p.rotation);
  return {
    x: p.position.x + panel.x * cos - panel.y * sin,
    y: p.position.y + panel.x * sin + panel.y * cos,
  };
}

/**
 * Apparecchi (bocchette, plenum, macchine, ventilconvettori, …) serviti
 * dall'interno dell'elemento cavo — falsa trave o finto pilastro: per il cavedio
 * basta che stiano nel suo ingombro in pianta e vicini al fondo aperto, non
 * dentro lo spessore dei pannelli.
 */
export function beamRecessedIds(project: Project, beam: Pillar): string[] {
  // Un pilastro pieno non ha un vano: il suo interno è sempre un ostacolo.
  if (!isBeam(beam) && !isCasing(beam)) return [];
  const hollow = isHollowBeam(beam);
  const footprint = pillarFootprint(beam);
  const [low, high] = pillarSpanM(project, beam);
  const floorM = hollow ? 0.5 : 0;
  const inside = (
    position: Point,
    z: number | null | undefined,
    floorId: string,
  ) =>
    floorId === beam.floorId &&
    pointInPolygon(position, footprint) &&
    (z == null || (z >= low - floorM - 1e-9 && z <= high + 1e-9));
  const roomHeight = (roomId: string) => {
    const room = project.rooms.find((r) => r.id === roomId);
    return room ? roomCeilingHeightM(room) : null;
  };
  const ids = new Set([
    ...project.airTerminals
      .filter((t) =>
        inside(t.position, t.elevationM ?? roomHeight(t.roomId), t.floorId),
      )
      .map((t) => t.id),
    ...project.plenums
      .filter((pl) => inside(pl.position, pl.elevationM, pl.floorId))
      .map((pl) => pl.id),
  ]);
  // Macchine e ogni altro apparecchio: il volume deve toccare la trave e il centro starci dentro.
  for (const e of projectDeviceEnvelopes(project))
    if (
      e.floorId === beam.floorId &&
      e.minZ < high &&
      e.maxZ > low &&
      pointInPolygon(
        {
          x: e.cornersXY.reduce((sum, c) => sum + c.x, 0) / e.cornersXY.length,
          y: e.cornersXY.reduce((sum, c) => sum + c.y, 0) / e.cornersXY.length,
        },
        footprint,
      )
    )
      ids.add(e.deviceId);
  return [...ids];
}

/**
 * Finto pilastro che contiene il punto (e la quota): il suo vano è un cavedio.
 * `includeHollowBeam`: anche la falsa trave cava vale come cavedio (solo il fit
 * dei plenum da bocchetta lo chiede; rotte e collisioni restano sul default).
 */
export function casingAt(
  project: Project,
  floorId: string,
  point: Point,
  elevationM?: number | null,
  includeHollowBeam = false,
): Pillar | undefined {
  return (project.pillars ?? []).find((pillar) => {
    if (
      pillar.floorId !== floorId ||
      !(isCasing(pillar) || (includeHollowBeam && isHollowBeam(pillar)))
    )
      return false;
    if (!pointInPolygon(point, pillarFootprint(pillar))) return false;
    if (elevationM == null) return true;
    const [low, high] = pillarSpanM(project, pillar);
    return elevationM >= low - 1e-9 && elevationM <= high + 1e-9;
  });
}

export const pillarFootprint = (p: Pillar) => {
  if (!p.profile?.length)
    return footprintCorners(
      p.position,
      p.widthMm / 1000,
      p.depthMm / 1000,
      p.rotation,
    );
  const cos = Math.cos(p.rotation),
    sin = Math.sin(p.rotation);
  return p.profile.map((point) => ({
    x: p.position.x + point.x * cos - point.y * sin,
    y: p.position.y + point.x * sin + point.y * cos,
  }));
};

/** `inner` è contenuto in `outer` (area più piccola e intersezione piena): un rivestimento. */
export function pillarFootprintContains(outer: Pillar, inner: Pillar): boolean {
  if (outer.floorId !== inner.floorId) return false;
  const outerFootprint = pillarFootprint(outer),
    innerFootprint = pillarFootprint(inner),
    innerArea = area(innerFootprint);
  if (innerArea <= 1e-9 || area(outerFootprint) <= innerArea + 1e-9)
    return false;
  const intersection = clipToConvex(innerFootprint, outerFootprint);
  return (
    intersection.length >= 3 && Math.abs(area(intersection) - innerArea) <= 1e-9
  );
}

/** Toglie i pilastri contenuti in un rivestimento: non si contano due volte. */
export function outerPillars(pillars: Pillar[]): Pillar[] {
  return pillars.filter(
    (p) =>
      !pillars.some(
        (other) =>
          other.id !== p.id &&
          (isCasing(p) || isCasing(other)) &&
          pillarFootprintContains(other, p),
      ),
  );
}

/** Clip the room to a convex pillar, retaining physical net usable area. */
export function pillarAreaInRoom(pillar: Pillar, polygon: Point[]) {
  const polygonInRoom = clipToConvex(polygon, pillarFootprint(pillar));
  return polygonInRoom.length >= 3 ? area(polygonInRoom) : 0;
}

/**
 * I pilastri non hanno roomId: l'appartenenza è geometrica, così la trave a
 * cavallo del muro conta per entrambe le stanze. Il test su centro e vertici
 * copre i profili drywall concavi, che il clipping convesso può perdere.
 */
export function pillarInRoom(pillar: Pillar, room: Room): boolean {
  if (pillar.floorId !== room.floorId) return false;
  if (pillarAreaInRoom(pillar, room.polygon) > 1e-9) return true;
  return [pillar.position, ...pillarFootprint(pillar)].some((point) =>
    pointInPolygon(point, room.polygon),
  );
}

// shortcut: il ritaglio presume il contorno del pilastro convesso; un profilo
// disegnato concavo può sbagliare l'area netta, passare a un clip generale.
export function clipToConvex(polygon: Point[], clip: Point[]) {
  const orientation =
    clip.reduce((sum, p, i) => sum + cross(p, clip[(i + 1) % clip.length]), 0) >
    0
      ? 1
      : -1;
  let output = polygon;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i],
      b = clip[(i + 1) % clip.length];
    const inside = (p: Point) =>
      orientation * cross(subtract(b, a), subtract(p, a)) >= -1e-8;
    const input = output;
    output = [];
    if (!input.length) break;
    let previous = input.at(-1)!;
    for (const current of input) {
      if (inside(current) !== inside(previous)) {
        const intersection = lineIntersection(previous, current, a, b);
        if (intersection) output.push(intersection);
      }
      if (inside(current)) output.push(current);
      previous = current;
    }
  }
  return output;
}

/**
 * Facce di travi e pilastri come segmenti: stessi riferimenti di snap dei muri.
 * Ogni trave aggiunge anche il suo asse (con lo spessore della sezione), così
 * gli estremi e la linea d'asse attirano come quelli di un muro.
 */
export const structuralSnapSegments = (project: Project, floorId: string) =>
  (project.pillars ?? [])
    .filter((p) => p.floorId === floorId)
    .flatMap((p) => {
      const c = pillarFootprint(p);
      const faces: { start: Point; end: Point; thickness?: number }[] = c.map(
        (a, i) => ({ start: a, end: c[(i + 1) % c.length] }),
      );
      if (p.kind === "beam") {
        const half = p.widthMm / 2000;
        const dx = Math.cos(p.rotation) * half,
          dy = Math.sin(p.rotation) * half;
        faces.push({
          start: { x: p.position.x - dx, y: p.position.y - dy },
          end: { x: p.position.x + dx, y: p.position.y + dy },
          thickness: p.depthMm / 1000,
        });
      }
      return faces;
    });

/** Trave o pilastro disegnato con lo strumento muro: il segmento è l'asse lungo, `sectionMm` la larghezza. */
export function addPillarFromSegment(
  project: Project,
  floorId: string,
  kind: "pillar" | "beam" | "drywall" | "beamCasing",
  start: Point,
  end: Point,
  sectionMm: number,
  /** Catena della falsa trave disegnata a più tratti: un solo TRV. */
  chainId?: string,
): Project {
  const lengthMm = Math.round(
    Math.hypot(end.x - start.x, end.y - start.y) * 1000,
  );
  if (lengthMm < 50 || lengthMm > 10000)
    throw new Error("Lunghezza compresa tra 0,05 e 10 m.");
  const position = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const room = project.rooms.find(
    (r) =>
      r.floorId === floorId &&
      [position, start, end].some((point) => pointInPolygon(point, r.polygon)),
  );
  const rotation = Math.atan2(end.y - start.y, end.x - start.x);
  return addPillar(project, floorId, {
    ...(kind === "beamCasing"
      ? { kind: "beam" as const, hollow: true }
      : kind === "beam"
        ? { kind: "beam" as const }
        : kind === "drywall"
          ? { kind: "drywall" as const }
          : {}),
    ...(chainId ? { chainId } : {}),
    position,
    rotation,
    widthMm: lengthMm,
    depthMm: sectionMm,
    heightMm:
      kind === "beam" || kind === "beamCasing"
        ? 300
        : kind === "drywall"
          ? Math.round(
              (room
                ? minimumCeilingHeightM(
                    project,
                    room,
                    footprintCorners(
                      position,
                      lengthMm / 1000,
                      sectionMm / 1000,
                      rotation,
                    ),
                  )
                : project.projectSettings.defaultHeightM) * 1000,
            )
          : Math.round(
              (room?.heightM ?? project.projectSettings.defaultHeightM) * 1000,
            ),
  });
}

export function addPillar(
  project: Project,
  floorId: string,
  input: Omit<Pillar, "id" | "floorId" | "locked">,
): Project {
  if (!project.floors.some((f) => f.id === floorId))
    throw new Error("Piano inesistente.");
  if (
    ![input.widthMm, input.depthMm, input.heightMm].every(
      (v) => Number.isFinite(v) && v > 0 && v <= 30000,
    )
  )
    throw new Error("Dimensioni pilastro positive necessarie.");
  if (input.kind === "drywall" && casingTooThin(input.widthMm, input.depthMm))
    throw new Error("Il finto pilastro deve essere più largo di 25 mm.");
  if (
    input.kind === "beam" &&
    input.hollow &&
    beamCasingTooThin(input.depthMm, input.heightMm)
  )
    throw new Error(
      "La falsa trave deve avere sezione e altezza maggiori di 25 mm.",
    );
  return {
    ...project,
    pillars: [
      ...(project.pillars ?? []),
      { ...input, id: newId(), floorId, locked: false },
    ],
  };
}
