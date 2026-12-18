import type { Duct, Plenum, Point, Project } from "@/schemas/project";
import { Box3, Vector3 } from "three";
import { newId } from "@/domain/project";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import {
  bodies,
  routeSegmentBody,
  segmentBodyDistance,
  SOFT_HOSE_CONTACT_M,
  HOSE_COLLAR_CONTACT_M,
  type Body,
} from "./duct-bodies";
import {
  ceilingSurfaces,
  segmentHitsCeilingSurface,
  type CeilingSurface,
} from "./ceiling-surfaces";
import { fewestWallRooms, routeWithFewestHoles } from "./fewest-holes";
import { nudgeRoute } from "./route-nudge";
import {
  machinePlenum,
  machinePlenums,
  placedPlenumGeometry,
} from "./placement";
import {
  drillsSolidWall,
  floorRoutingPolygons,
  withSolidWalls,
  indoorRoute,
  segmentInsideFloor,
} from "@/domain/geometry/indoor-route";
import { flexibleDuctCurve } from "./flexible-curve";
import {
  flexibleDuctOuterRadiusM,
  flexibleDuctSquashedRadiusM,
} from "@/domain/catalogs/flexible-ducts";
import { wallCavityGeometry, wallCavityPolygons } from "./wall-cavity";
import { layeredPath } from "../geometry/grid-router";
import { roofHeightAt } from "../geometry/ceilings";
import { footprintCorners } from "@/domain/geometry/footprint";
import { casingAt } from "@/domain/geometry/pillars";
import {
  pointInPolygon,
  lineIntersection,
  onSegment,
} from "../geometry/primitives";
import { linearRunMembers } from "../air-terminals/linear-run";
import { needsTerminalReconfiguration } from "../air-terminals/legacy";
import {
  attachedPlenumPorts,
  plenumConnectionSide,
  syncAttachedPlenums,
  terminalPlenum,
  type PlenumConnectionSide,
} from "./attached-plenums";
import { connectTerminalOnPlan } from "./graphic-installation";
import { portMouthMm, type MachinePlenumPort } from "./machine-plenum";
import { segmentDistance } from "../geometry/segment-distance";

export type RoutePoint = Point & { elevationM: number };

/** Il tratto entra nel poligono, anche solo tagliandone un angolo. */
function segmentEntersPolygon(a: Point, b: Point, polygon: Point[]) {
  if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true;
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i],
      d = polygon[(i + 1) % polygon.length],
      hit = lineIntersection(a, b, c, d);
    if (hit && onSegment(hit, a, b) && onSegment(hit, c, d)) return true;
  }
  return false;
}

/** Il tubo (asse più raggio) entra o sfiora il poligono? */
function hoseEntersPolygon(
  a: Point,
  b: Point,
  polygon: Point[],
  radius: number,
) {
  if (segmentEntersPolygon(a, b, polygon)) return true;
  if (radius <= 0) return false;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.hypot(dx, dy);
  if (length < 1e-9) return false;
  const nx = (-dy / length) * radius,
    ny = (dx / length) * radius;
  return (
    segmentEntersPolygon(
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      polygon,
    ) ||
    segmentEntersPolygon(
      { x: a.x - nx, y: a.y - ny },
      { x: b.x - nx, y: b.y - ny },
      polygon,
    )
  );
}

const portMouthM = (port: MachinePlenumPort) =>
  portMouthMm(port).map((v) => v / 1000) as [number, number, number];

/**
 * Abbina gli stacchi per posizione, non per indice: se i due corpi si guardano
 * "sinistra" e "destra" locali si scambiano e i tubi si incrocerebbero. Ordina
 * entrambi i lati trasversalmente alla direzione macchina→plenum e li accoppia
 * per rango. Restituisce, per ogni stacco di partenza, l'indice d'arrivo.
 */
export function uncrossedPairs(
  starts: RoutePoint[],
  ends: RoutePoint[],
  /** Direzione (in pianta) con cui i tubi escono dagli stacchi: con essa si cerca l'abbinamento a minor incrocio. */
  exit?: Point,
): number[] {
  const k = Math.min(starts.length, ends.length);
  const identity = Array.from({ length: k }, (_, i) => i);
  if (k < 2) return identity;
  if (exit && k <= 7) return fewestCrossings(starts, ends, exit, k);
  const mean = (list: RoutePoint[], axis: "x" | "y") =>
    list.slice(0, k).reduce((sum, p) => sum + p[axis], 0) / k;
  const dx = mean(ends, "x") - mean(starts, "x");
  const dy = mean(ends, "y") - mean(starts, "y");
  if (Math.hypot(dx, dy) < 1e-6) return identity;
  // Proiezione perpendicolare alla direzione media; a parità (stacchi
  // allineati lungo il flusso) conta la posizione lungo il flusso, così
  // l'abbinamento non dipende dall'ordine casuale degli id.
  const order = (list: RoutePoint[]) =>
    [...identity].sort((a, b) => {
      const pa = list[a],
        pb = list[b],
        perpA = pa.y * dx - pa.x * dy,
        perpB = pb.y * dx - pb.x * dy;
      if (Math.abs(perpA - perpB) > 1e-9) return perpA - perpB;
      const alongA = pa.x * dx + pa.y * dy,
        alongB = pb.x * dx + pb.y * dy;
      if (Math.abs(alongA - alongB) > 1e-9) return alongA - alongB;
      return pa.x - pb.x || pa.y - pb.y;
    });
  const from = order(starts);
  const to = order(ends);
  const pairs = [...identity];
  from.forEach((start, rank) => (pairs[start] = to[rank]));
  return pairs;
}

/** Prova ogni abbinamento: tubo = stacco → tratto d'uscita → arrivo in linea retta; vince il minimo di incroci, poi la lunghezza. */
function fewestCrossings(
  starts: RoutePoint[],
  ends: RoutePoint[],
  exit: Point,
  k: number,
): number[] {
  const lead = 0.3;
  const crosses = (a: Point, b: Point, c: Point, d: Point) => {
    const side = (p: Point, q: Point, r: Point) =>
      Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    return (
      side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
    );
  };
  const legs = (i: number, j: number): [Point, Point, Point] => [
    starts[i],
    { x: starts[i].x + exit.x * lead, y: starts[i].y + exit.y * lead },
    ends[j],
  ];
  let best: number[] = Array.from({ length: k }, (_, i) => i);
  let bestCost = Infinity;
  const used = new Array<boolean>(k).fill(false);
  const pick: number[] = [];
  const search = () => {
    if (pick.length === k) {
      let crossings = 0,
        length = 0;
      for (let i = 0; i < k; i++) {
        const [s, m, e] = legs(i, pick[i]);
        length +=
          Math.hypot(m.x - s.x, m.y - s.y) + Math.hypot(e.x - m.x, e.y - m.y);
        for (let j = i + 1; j < k; j++) {
          const [s2, m2, e2] = legs(j, pick[j]);
          for (const [a, b] of [
            [s, m],
            [m, e],
          ] as const)
            for (const [c, d] of [
              [s2, m2],
              [m2, e2],
            ] as const)
              if (crosses(a, b, c, d)) crossings++;
        }
      }
      const cost = crossings * 1000 + length;
      if (cost < bestCost) {
        bestCost = cost;
        best = [...pick];
      }
      return;
    }
    for (let j = 0; j < k; j++) {
      if (used[j]) continue;
      used[j] = true;
      pick.push(j);
      search();
      pick.pop();
      used[j] = false;
    }
  };
  search();
  return best;
}

function machineStarts(
  project: Project,
  systemId: string,
  terminalId: string,
): RoutePoint[] {
  const terminal = project.airTerminals.find((t) => t.id === terminalId);
  const plenum = terminal && machinePlenum(project, systemId, terminal.use);
  if (!plenum) return [];
  if (!placedPlenumGeometry(project, plenum) && plenum.attachmentId)
    return attachedPlenumPorts(project, plenum).map((port) => ({
      x: port.x,
      y: port.y,
      elevationM: port.elevationM,
    }));
  return (
    placedPlenumGeometry(project, plenum)
      ?.ports.filter((p) => p.branch.terminalIds.includes(terminalId))
      .map((port) => plenumLocalToPlan(plenum, portMouthM(port))) ?? []
  );
}

/**
 * Stacco del plenum macchina da cui parte il tubo, e quali stacchi condivide:
 * solo per il plenum agganciato senza geometria propria, dove qualunque stacco
 * può servire qualunque ramo.
 */
export function machinePortOf(
  project: Project,
  duct: Duct,
): { plenumId: string; index: number } | null {
  const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
  const plenum = terminal && machinePlenum(project, duct.systemId, terminal.use);
  if (!plenum?.attachmentId || placedPlenumGeometry(project, plenum))
    return null;
  const from = ductRoute(project, duct)[0];
  if (!from) return null;
  const index = machineStarts(project, duct.systemId, duct.terminalId!).findIndex(
    (start) =>
      Math.hypot(
        start.x - from.x,
        start.y - from.y,
        start.elevationM - from.elevationM,
      ) < 0.01,
  );
  return index < 0 ? null : { plenumId: plenum.id, index };
}

/** L'inversione è sicura solo quando entrambi gli stacchi appartengono alla coppia. */
export function canReverseMachinePorts(project: Project, systemId: string, terminalId: string): boolean {
  const terminal = project.airTerminals.find((item) => item.id === terminalId);
  const machine = terminal && machinePlenum(project, systemId, terminal.use);
  if (!terminal || !machine || machineStarts(project, systemId, terminalId).length !== 2) return false;
  const geometry = placedPlenumGeometry(project, machine);
  if (geometry) {
    const assigned = geometry.ports.filter((port) => port.branch.terminalIds.includes(terminalId));
    return assigned.length === 2 && assigned.every((port) => port.branch.terminalIds.length === 1);
  }
  const ends = project.airTerminals.filter((item) => item.systemId === systemId && item.use === terminal.use)
    .flatMap((item) => {
      const body = terminalPlenum(project, item);
      return body ? attachedPlenumPorts(project, body).map(() => item.id) : [];
    });
  return ends.length === 2 && ends.every((id) => id === terminalId);
}

/**
 * Più bocchette sulla stessa macchina: ogni ramo parte dal proprio stacco del
 * plenum macchina (abbinamento per posizione, senza incroci) invece di
 * sovrapporsi tutti sul primo. Solo per il plenum agganciato alla macchina.
 */
function sharedMachineStart(
  project: Project,
  systemId: string,
  terminal: Project["airTerminals"][number],
  portIndex: number,
  starts: RoutePoint[],
  reverseMachinePorts = false,
): RoutePoint | undefined {
  const plenum = machinePlenum(project, systemId, terminal.use);
  if (
    !plenum?.attachmentId ||
    starts.length < 2 ||
    placedPlenumGeometry(project, plenum)
  )
    return undefined;
  const ends = project.airTerminals
    .filter((t) => t.systemId === systemId && t.use === terminal.use)
    .flatMap((t) => {
      const body = terminalPlenum(project, t);
      return body
        ? attachedPlenumPorts(project, body).map((port, i) => ({
            ...port,
            key: `${t.id}:${i}`,
          }))
        : [];
    });
  const index = ends.findIndex((e) => e.key === `${terminal.id}:${portIndex}`);
  if (index < 0) return undefined;
  const side = plenumConnectionSide(project, plenum, 0);
  const direction = collarLead({ x: 0, y: 0, elevationM: 0 }, plenum, side, 1);
  const exit =
    Math.hypot(direction.x, direction.y) > 0.5 ? direction : undefined;
  const paired = uncrossedPairs(starts, ends, exit).indexOf(index);
  const selected = paired >= 0 ? paired : index % starts.length;
  return starts[reverseMachinePorts && starts.length === 2 ? 1 - selected : selected];
}

/**
 * Start on a real outlet of the machine plenum, never on the machine casing.
 * `portIndex` è lo stacco del plenum della bocchetta: parte dallo stacco
 * macchina che gli sta di fronte, senza incroci.
 */
function machineDuctStart(
  project: Project,
  systemId: string,
  terminalId: string,
  portIndex = 0,
  reverseMachinePorts = false,
  machinePort?: number,
): RoutePoint | null {
  const starts = machineStarts(project, systemId, terminalId);
  // Scelta salvata; se lo stacco non esiste più si torna all'abbinamento.
  if (machinePort !== undefined && starts[machinePort])
    return starts[machinePort];
  const terminal = project.airTerminals.find((t) => t.id === terminalId);
  const shared =
    terminal &&
    sharedMachineStart(project, systemId, terminal, portIndex, starts, reverseMachinePorts);
  if (shared) return shared;
  const body = terminal && terminalPlenum(project, terminal);
  const source = terminal && machinePlenum(project, systemId, terminal.use);
  const out = source
    ? collarLead(
        { x: 0, y: 0, elevationM: 0 },
        source,
        plenumConnectionSide(project, source, portIndex),
        1,
      )
    : null;
  const exit =
    out && Math.hypot(out.x, out.y) > 0.5 ? { x: out.x, y: out.y } : undefined;
  const paired = uncrossedPairs(
    starts,
    body ? attachedPlenumPorts(project, body) : [],
    exit,
  ).indexOf(portIndex);
  const index = paired >= 0 ? paired : portIndex;
  return starts[reverseMachinePorts && starts.length === 2 ? 1 - index : index] ?? null;
}

function collarLead(
  point: RoutePoint,
  plenum: Plenum,
  side: PlenumConnectionSide,
  lead: number,
): RoutePoint {
  const across = side === "left" ? -1 : side === "right" ? 1 : 0;
  const forward = side === "rear" ? -1 : side === "front" ? 1 : 0;
  return {
    x:
      point.x +
      (across * Math.cos(plenum.rotation) -
        forward * Math.sin(plenum.rotation)) *
        lead,
    y:
      point.y +
      (across * Math.sin(plenum.rotation) +
        forward * Math.cos(plenum.rotation)) *
        lead,
    elevationM:
      point.elevationM +
      (side === "top" ? lead : side === "bottom" ? -lead : 0),
  };
}

function flexibleCollarLeads(
  project: Project,
  systemId: string,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  diameterMm: number,
  leadMultiplier = 1.1,
  targetPortIndex = 0,
  /** Raccordo sul collare d'arrivo: più corto se i collari sono già distanziati. */
  targetLeadMultiplier = leadMultiplier,
) {
  const source = machinePlenum(project, systemId, terminal.use);
  const target = terminalPlenum(project, terminal);
  if (!source || !target) return null;
  // Leave both collars straight before bending, so the hose cannot cut through either body.
  const lead = Math.max(0.1, (leadMultiplier * diameterMm) / 1000);
  const targetLead = Math.max(0.1, (targetLeadMultiplier * diameterMm) / 1000);
  const sourceGeometry = placedPlenumGeometry(project, source);
  // The hose leaves along the face of the machine-plenum collar it starts from.
  const sourceSide: PlenumConnectionSide = sourceGeometry
    ? (sourceGeometry.ports
        .map((port) => {
          const mouth = plenumLocalToPlan(source, portMouthM(port));
          return {
            face: port.face ?? "front",
            distance: Math.hypot(
              mouth.x - start.x,
              mouth.y - start.y,
              mouth.elevationM - start.elevationM,
            ),
          };
        })
        .sort((a, b) => a.distance - b.distance)[0]?.face ?? "front")
    : plenumConnectionSide(project, source, targetPortIndex);
  const targetSide = plenumConnectionSide(project, target, targetPortIndex);
  const from = collarLead(start, source, sourceSide, lead);
  const to = collarLead(end, target, targetSide, targetLead);
  return { source, target, from, to, lead, sourceSide, targetSide };
}

/** Corpi del piano, riusati fra le proposte della stessa modifica del progetto. */
const floorBodyCache = new WeakMap<Project, Map<string, Body[]>>();
function routingBodies(
  project: Project,
  floorId: string,
  voidPartitions = false,
): Body[] {
  let floors = floorBodyCache.get(project);
  if (!floors) floorBodyCache.set(project, (floors = new Map()));
  const key = `${floorId}:${voidPartitions}`;
  let volumes = floors.get(key);
  if (!volumes)
    floors.set(
      key,
      (volumes = bodies(
        project,
        new Set([floorId]),
        new Map(),
        voidPartitions,
      )),
    );
  return volumes;
}

/**
 * Canali rigidi come volumi orientati. Il controllo collisioni li conosce già;
 * senza, il flessibile automatico ci passava attraverso e nasceva già rosso.
 * I flessibili restano gestiti da `prior` (assi, non scatole).
 */
const rigidDuctCache = new WeakMap<Project, Map<string, Body[]>>();
/** Un canale rigido automatico può passare dal calcolo flessibile: niente cicli. */
const resolvingRigid = new WeakSet<Duct>();
function rigidDuctVolumes(
  project: Project,
  floorId: string,
  excludeDuctId?: string,
): Body[] {
  let floors = rigidDuctCache.get(project);
  if (!floors) rigidDuctCache.set(project, (floors = new Map()));
  const cacheKey = `${floorId}:${excludeDuctId ?? ""}`;
  const cached = floors.get(cacheKey);
  if (cached) return cached;
  const volumes: Body[] = [];
  // Un canale che si sta già calcolando più in alto nella catena non entra
  // negli ostacoli: il risultato parziale non vale la pena di essere salvato.
  let skipped = false;
  for (const duct of project.ducts ?? []) {
    if (duct.id === excludeDuctId || duct.kind !== "rigid") continue;
    const plenum = project.plenums.find((item) => item.id === duct.plenumId);
    if (plenum?.floorId !== floorId) continue;
    if (resolvingRigid.has(duct)) {
      skipped = true;
      continue;
    }
    let points: RoutePoint[];
    try {
      resolvingRigid.add(duct);
      points = ductRoute(project, duct);
    } finally {
      // Un'eccezione non deve lasciare il canale marcato per sempre: verrebbe
      // saltato da ogni calcolo successivo.
      resolvingRigid.delete(duct);
    }
    if (points.length < 2) continue;
    const widthM =
      duct.shape === "circle"
        ? (duct.diameterMm ?? 0) / 1000
        : (duct.widthMm ?? 0) / 1000;
    const heightM =
      duct.shape === "circle"
        ? (duct.diameterMm ?? 0) / 1000
        : (duct.heightMm ?? 0) / 1000;
    if (widthM <= 0 || heightM <= 0) continue;
    for (let i = 1; i < points.length; i++) {
      const body = routeSegmentBody(
        duct.id,
        floorId,
        `canale ${duct.id}`,
        new Vector3(points[i - 1].x, points[i - 1].elevationM, points[i - 1].y),
        new Vector3(points[i].x, points[i].elevationM, points[i].y),
        widthM,
        heightM,
      );
      if (body) volumes.push(body);
    }
  }
  // Con un canale saltato il risultato è incompleto: in cache resterebbe un
  // elenco di ostacoli mancante per sempre.
  if (!skipped) floors.set(cacheKey, volumes);
  return volumes;
}

/**
 * Stessa regola dei controlli di collisione: il percorso può toccare i corpi a
 * cui è collegato solo al collare, non attraversarli. Serve a scartare le curve
 * che poi l'editor segnerebbe in rosso.
 */
function crossesBody(
  samples: Vector3[],
  radius: number,
  volumes: Array<Body | CeilingSurface>,
  startIds: string[],
  endIds: string[],
) {
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(lengths[i - 1] + samples[i].distanceTo(samples[i - 1]));
  const total = lengths.at(-1) ?? 0;
  const bounds = new Box3().setFromPoints(samples).expandByScalar(radius);
  for (const body of volumes) {
    if (!bounds.intersectsBox(body.bounds)) continue;
    // Bocchetta o plenum servito dall'interno del vano: i pannelli si possono
    // attraversare solo nella zona del collare, come nel controllo collisioni.
    // A metà tratta il pannello è un ostacolo come gli altri: saltarlo del
    // tutto faceva mordere la curva allo spigolo del pannello (falso pulito).
    const recessedAtStart =
      "recessedIds" in body &&
      body.recessedIds?.some((id) => startIds.includes(id));
    const recessedAtEnd =
      "recessedIds" in body &&
      body.recessedIds?.some((id) => endIds.includes(id));
    for (let i = 1; i < samples.length; i++) {
      let lo = lengths[i - 1],
        hi = lengths[i];
      if (
        startIds.includes(body.deviceId) ||
        recessedAtStart ||
        body.deviceId.startsWith("ceiling:")
      )
        lo = Math.max(lo, radius + HOSE_COLLAR_CONTACT_M);
      if (
        endIds.includes(body.deviceId) ||
        recessedAtEnd ||
        body.deviceId.startsWith("ceiling:")
      )
        hi = Math.min(
          hi,
          total -
            radius -
            (recessedAtEnd ? HOSE_COLLAR_CONTACT_M : 0.065),
        );
      if (hi <= lo) continue;
      const span = lengths[i] - lengths[i - 1];
      const a = samples[i - 1]
          .clone()
          .lerp(samples[i], span ? (lo - lengths[i - 1]) / span : 0),
        b = samples[i - 1]
          .clone()
          .lerp(samples[i], span ? (hi - lengths[i - 1]) / span : 1);
      if (
        "triangles" in body
          ? segmentHitsCeilingSurface(a, b, radius, body)
          : segmentBodyDistance(a, b, body) <
            (radius -
              1e-5 -
              (endIds.includes(body.deviceId) ? SOFT_HOSE_CONTACT_M : 0)) **
              2
      )
        return true;
    }
  }
  return false;
}

function manualFlexibleRoute(
  project: Project,
  duct: Duct,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  targetPortIndex = 0,
): RoutePoint[] {
  const leads = flexibleCollarLeads(
    project,
    duct.systemId,
    terminal,
    start,
    end,
    duct.diameterMm ?? 160,
    1.1,
    targetPortIndex,
  );
  // Nessun punto salvato dentro il margine del collare: altrimenti il tubo
  // rientra verso la bocca e arriva storto. Il tratto finale resta il raccordo
  // dritto, lungo quanto basta a entrare in asse.
  const margin = Math.max(0.1, (1.1 * (duct.diameterMm ?? 160)) / 1000) * 1.05;
  const clearOfCollar = (point: RoutePoint) =>
    Math.hypot(
      point.x - start.x,
      point.y - start.y,
      point.elevationM - start.elevationM,
    ) > margin &&
    Math.hypot(
      point.x - end.x,
      point.y - end.y,
      point.elevationM - end.elevationM,
    ) > margin;
  const waypoints = duct.waypoints.filter(clearOfCollar);
  // Senza curve resta il tubo dritto fra i collari, così non sparisce dalla scena.
  return leads ? [start, leads.from, ...waypoints, leads.to, end] : [];
}

/**
 * Asse campionato di un tubo già tracciato: i flessibili successivi lo evitano.
 * `cells` è l'indice uniforme dei suoi tratti: senza, ogni tubo nuovo confronta
 * tutti i propri tratti con tutti quelli dei precedenti (O(n·m)).
 */
type HoseTrace = {
  points: Vector3[];
  radius: number;
  bounds: Box3;
  /** Chiave della cella → indici `j` dei tratti (tratto `j-1` → `j`). */
  cells: Map<number, number[]>;
  /** AABB di ogni tratto (3 valori per tratto): scarta le coppie lontane senza calcolare la distanza. */
  low: Float64Array;
  high: Float64Array;
};

/** Lato della cella dell'indice dei tubi (m): ~6 diametri di un flessibile da 160 mm. */
const HOSE_CELL_M = 0.25;
/** Celle per asse della chiave numerica (17 bit): ±16 km con celle da 0,25 m. */
const HOSE_CELLS_PER_AXIS = 1 << 17;
const HOSE_CELL_OFFSET = HOSE_CELLS_PER_AXIS >> 1;

/** Chiave numerica della cella: fuori scala le celle si fondono, mai si perdono coppie. */
function hoseCellKey(ix: number, iy: number, iz: number): number {
  const x = Math.min(
    HOSE_CELLS_PER_AXIS - 1,
    Math.max(0, ix + HOSE_CELL_OFFSET),
  );
  const y = Math.min(
    HOSE_CELLS_PER_AXIS - 1,
    Math.max(0, iy + HOSE_CELL_OFFSET),
  );
  const z = Math.min(
    HOSE_CELLS_PER_AXIS - 1,
    Math.max(0, iz + HOSE_CELL_OFFSET),
  );
  return (x * HOSE_CELLS_PER_AXIS + y) * HOSE_CELLS_PER_AXIS + z;
}

/** Indice dei tratti del tubo, costruito una volta sola in `hoseTrace`. */
function hoseSegmentIndex(points: Vector3[]) {
  const cells = new Map<number, number[]>();
  const count = Math.max(0, points.length - 1);
  const low = new Float64Array(count * 3);
  const high = new Float64Array(count * 3);
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1],
      b = points[j];
    const x0 = Math.min(a.x, b.x),
      x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y),
      y1 = Math.max(a.y, b.y);
    const z0 = Math.min(a.z, b.z),
      z1 = Math.max(a.z, b.z);
    const at = (j - 1) * 3;
    low[at] = x0;
    low[at + 1] = y0;
    low[at + 2] = z0;
    high[at] = x1;
    high[at + 1] = y1;
    high[at + 2] = z1;
    // Il tratto sta in tutte le celle toccate dal suo AABB: nessuna coppia sfugge.
    const ix0 = Math.floor(x0 / HOSE_CELL_M),
      ix1 = Math.floor(x1 / HOSE_CELL_M);
    const iy0 = Math.floor(y0 / HOSE_CELL_M),
      iy1 = Math.floor(y1 / HOSE_CELL_M);
    const iz0 = Math.floor(z0 / HOSE_CELL_M),
      iz1 = Math.floor(z1 / HOSE_CELL_M);
    for (let ix = ix0; ix <= ix1; ix++)
      for (let iy = iy0; iy <= iy1; iy++)
        for (let iz = iz0; iz <= iz1; iz++) {
          const key = hoseCellKey(ix, iy, iz);
          const list = cells.get(key);
          if (list) list.push(j);
          else cells.set(key, [j]);
        }
  }
  return { cells, low, high };
}

function hoseTrace(
  points: RoutePoint[],
  diameterMm: number,
  flexibleProductId?: string,
): HoseTrace | null {
  const rounded = flexibleDuctCurve(points, diameterMm, flexibleProductId);
  if (!rounded) return null;
  const radius = flexibleDuctOuterRadiusM(diameterMm, flexibleProductId);
  const samples = rounded.curve.getSpacedPoints(
    Math.max(8, Math.ceil(rounded.curve.getLength() / 0.04)),
  );
  return {
    points: samples,
    radius,
    bounds: new Box3().setFromPoints(samples).expandByScalar(radius),
    ...hoseSegmentIndex(samples),
  };
}

/**
 * Stessa regola dei controlli: collide se gli assi distano meno della somma dei
 * raggi (le superfici si compenetrano). Invece di confrontare ogni tratto del
 * tubo con ogni tratto di tutti i tubi precedenti si consulta l'indice dei
 * tratti: la formula resta la stessa e l'esito è identico, cambia solo quante
 * coppie si provano.
 */
function crossesHoses(samples: Vector3[], radius: number, prior: HoseTrace[]) {
  if (!prior.length) return false;
  const bounds = new Box3().setFromPoints(samples).expandByScalar(radius);
  for (const other of prior) {
    if (!bounds.intersectsBox(other.bounds)) continue;
    const otherPoints = other.points;
    const cells = other.cells;
    if (otherPoints.length < 2 || !cells.size) continue;
    // 5 mm di schiacciamento ammesso; oltre le superfici si compenetrano.
    const reach = radius + other.radius - 0.005;
    const limit = reach ** 2;
    // Il tratto candidato si cerca nelle celle del suo AABB allargato di
    // `reach` (più 1e-9 per l'arrotondamento in virgola mobile): se due tratti
    // distano meno di `limit`, la loro coppia di punti più vicini cade dentro
    // l'AABB allargato, quindi nelle stesse celle. Nessun falso negativo; si
    // testano poi solo i tratti davvero vicini, con la stessa formula di prima.
    const span = reach + 1e-9;
    const low = other.low;
    const high = other.high;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      const ax0 = Math.min(a.x, b.x);
      const ax1 = Math.max(a.x, b.x);
      const ay0 = Math.min(a.y, b.y);
      const ay1 = Math.max(a.y, b.y);
      const az0 = Math.min(a.z, b.z);
      const az1 = Math.max(a.z, b.z);
      const ix0 = Math.floor((ax0 - span) / HOSE_CELL_M);
      const ix1 = Math.floor((ax1 + span) / HOSE_CELL_M);
      const iy0 = Math.floor((ay0 - span) / HOSE_CELL_M);
      const iy1 = Math.floor((ay1 + span) / HOSE_CELL_M);
      const iz0 = Math.floor((az0 - span) / HOSE_CELL_M);
      const iz1 = Math.floor((az1 + span) / HOSE_CELL_M);
      for (let ix = ix0; ix <= ix1; ix++)
        for (let iy = iy0; iy <= iy1; iy++)
          for (let iz = iz0; iz <= iz1; iz++) {
            const bucket = cells.get(hoseCellKey(ix, iy, iz));
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const j = bucket[k];
              const at = (j - 1) * 3;
              // Scarto economico prima della formula completa: la distanza fra
              // gli AABB è un limite inferiore, se supera `limit` i tratti sono lontani.
              const gx = Math.max(low[at] - ax1, ax0 - high[at], 0);
              const gy = Math.max(low[at + 1] - ay1, ay0 - high[at + 1], 0);
              const gz = Math.max(low[at + 2] - az1, az0 - high[at + 2], 0);
              if (gx * gx + gy * gy + gz * gz >= limit) continue;
              if (
                segmentDistance(a, b, otherPoints[j - 1], otherPoints[j]) <
                limit
              )
                return true;
            }
          }
    }
  }
  return false;
}

/**
 * Sposta di lato i vertici interni del percorso (gli estremi restano sui collari):
 * serve a far correre in corsie parallele più tubi che seguono lo stesso corridoio.
 */
function laneShifted(route: Point[], offset: number): Point[] | null {
  if (route.length < 3) return null;
  const normal = (p: Point, q: Point) => {
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    return length > 1e-9
      ? { x: -(q.y - p.y) / length, y: (q.x - p.x) / length }
      : null;
  };
  const result = [route[0]];
  for (let i = 1; i < route.length - 1; i++) {
    const before = normal(route[i - 1], route[i]);
    const after = normal(route[i], route[i + 1]);
    if (!before || !after) return null;
    const miter = 1 + before.x * after.x + before.y * after.y;
    if (miter < 0.3) return null;
    result.push({
      x: route[i].x + ((before.x + after.x) * offset) / miter,
      y: route[i].y + ((before.y + after.y) * offset) / miter,
    });
  }
  result.push(route.at(-1)!);
  return result;
}

/**
 * Corsia parallela per un tratto rettilineo, senza vertici interni da spostare.
 * Gli estremi restano sui collari (shift solo a metà): spostare anche gli
 * estremi lasciava l'approccio finale disallineato al collare, col ricciolo
 * di rientro alla discesa.
 */
function straightLane(route: Point[], offset: number): Point[] | null {
  if (route.length !== 2) return null;
  const [from, to] = route,
    length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1e-6) return null;
  const nx = -(to.y - from.y) / length,
    ny = (to.x - from.x) / length;
  return [
    from,
    {
      x: (from.x + to.x) / 2 + nx * offset,
      y: (from.y + to.y) / 2 + ny * offset,
    },
    to,
  ];
}

/**
 * Cappio sul collare di partenza: il tubo esce, si allontana e poi torna verso
 * il plenum. È la «U» che non si può installare; una curva normale verso il
 * percorso non torna indietro.
 */
function loopsAtStart(points: RoutePoint[], start: RoutePoint) {
  if (points.length < 3) return false;
  const lead = points[1],
    ox = lead.x - start.x,
    oy = lead.y - start.y,
    length = Math.hypot(ox, oy);
  if (length < 1e-6) return false;
  const ux = ox / length,
    uy = oy / length;
  for (let i = 2; i < Math.min(5, points.length - 1); i++) {
    const along = (points[i].x - start.x) * ux + (points[i].y - start.y) * uy,
      next =
        (points[i + 1].x - start.x) * ux + (points[i + 1].y - start.y) * uy;
    // Esce oltre il lead lungo la direzione del collare e poi torna indietro:
    // è la «U». Un percorso che gira verso il terminale non rientra.
    if (along > length + 0.1 && next < along - 0.1) return true;
  }
  return false;
}

/** Cappio sul collare di arrivo: si allontana dalla bocchetta e poi rientra. */
function loopsAtEnd(points: RoutePoint[], end: RoutePoint) {
  const distance = (point: RoutePoint) =>
    Math.hypot(point.x - end.x, point.y - end.y);
  for (let i = Math.max(1, points.length - 5); i < points.length - 1; i++) {
    const current = distance(points[i]),
      before = distance(points[i - 1]),
      after = distance(points[i + 1]);
    if (current > before + 0.1 && current > after + 0.1) return true;
  }
  return false;
}

/**
 * Ingombro del muro per il percorso. Un muro divisorio con una stanza non
 * scelta si usa solo dalla metà della stanza scelta: il tubo non deve
 * camminare nel muro della stanza accanto, che l'operatore non ha incluso.
 */
function routeWallPolygons(
  project: Project,
  floorId: string,
  wall: Project["walls"][number],
  selected: Set<string>,
): Point[][] {
  const dx = wall.end.x - wall.start.x,
    dy = wall.end.y - wall.start.y,
    length = Math.hypot(dx, dy);
  if (length < 1e-6) return [];
  const center = {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    },
    angle = Math.atan2(dy, dx),
    full = [footprintCorners(center, length, wall.thickness, angle)];
  const rooms = project.rooms.filter(
    (room) =>
      room.floorId === floorId &&
      room.geometryStatus === "closed" &&
      room.wallIds.includes(wall.id),
  );
  // Muro solo di stanze scelte (o esterno): tutto lo spessore è percorso.
  if (!rooms.some((room) => !selected.has(room.id))) return full;
  const nx = -dy / length,
    ny = dx / length,
    sides = new Set(
      rooms
        .filter((room) => selected.has(room.id))
        .map((room) =>
          Math.sign(
            (room.centroid.x - center.x) * nx +
              (room.centroid.y - center.y) * ny,
          ),
        )
        .filter((side) => side !== 0),
    );
  if (!sides.size) return full;
  return [...sides].map((side) =>
    footprintCorners(
      {
        x: center.x + (nx * side * wall.thickness) / 4,
        y: center.y + (ny * side * wall.thickness) / 4,
      },
      length,
      wall.thickness / 2,
      angle,
    ),
  );
}

/**
 * Poligoni di instradamento limitati alle stanze scelte: il flessibile non può
 * uscirne. `null` se anche una sola stanza non esiste o non è chiusa.
 */
export function routeRoomPolygons(
  project: Project,
  floorId: string,
  roomIds: string[],
): Point[][] | null {
  if (!roomIds.length) return null;
  const rooms = project.rooms.filter(
    (item) =>
      item.floorId === floorId &&
      roomIds.includes(item.id) &&
      item.geometryStatus === "closed",
  );
  if (rooms.length !== new Set(roomIds).size) return null;
  // I muri delle stanze scelte fanno parte del percorso: senza il loro spessore
  // due stanze adiacenti restano due poligoni separati e il tubo non ha varco
  // (il vincolo fallirebbe sempre e tornerebbe il percorso libero).
  const selected = new Set(rooms.map((room) => room.id));
  const walls = project.walls.filter(
    (wall) =>
      wall.floorId === floorId &&
      rooms.some((room) => room.wallIds.includes(wall.id)),
  );
  return withSolidWalls(project, floorId, [
    ...rooms.flatMap((room) => [
      room.polygon,
      ...wallCavityPolygons(project, floorId, room.id),
    ]),
    ...walls.flatMap((wall) =>
      routeWallPolygons(project, floorId, wall, selected),
    ),
  ]);
}

/** Compatibilità: la preferenza «stessa stanza» è un percorso di una stanza. */
export function sameRoomRoutingPolygons(
  project: Project,
  floorId: string,
  roomId: string,
): Point[][] | null {
  return routeRoomPolygons(project, floorId, [roomId]);
}

/** Nessun ripiego può bucare un muro che l'operatore ha dichiarato pieno. */
function flexibleConnectionRoute(
  ...args: Parameters<typeof unrestrictedConnectionRoute>
): RoutePoint[] {
  const [project, , terminal] = args,
    points = unrestrictedConnectionRoute(...args);
  return drillsSolidWall(project, terminal.floorId, points) ? [] : points;
}

function unrestrictedConnectionRoute(
  project: Project,
  systemId: string,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  diameterMm: number,
  targetPortIndex = 0,
  flexibleProductId?: string,
  prior: HoseTrace[] = [],
  excludeDuctId?: string,
  allowLoops = false,
  strictLane = false,
  /** Stanze in cui il tubo deve restare, se esiste un percorso che ci sta. */
  routeRoomIds?: string[],
  /** Ventaglio: i rami escono dritti e si distanziano invece di convergere. */
  fanRouting = false,
): RoutePoint[] {
  const route = flexibleConnectionChoice(
    project,
    systemId,
    terminal,
    start,
    end,
    diameterMm,
    targetPortIndex,
    flexibleProductId,
    prior,
    excludeDuctId,
    allowLoops,
    strictLane,
    routeRoomIds,
    fanRouting,
  );
  if (!fanRouting) return route;
  // Ventaglio vuoto: il percorso normale (lead più corti) può ancora passare.
  if (!route.length)
    return flexibleConnectionChoice(
      project,
      systemId,
      terminal,
      start,
      end,
      diameterMm,
      targetPortIndex,
      flexibleProductId,
      prior,
      excludeDuctId,
      allowLoops,
      strictLane,
      routeRoomIds,
      false,
    );
  // Il ventaglio allarga il raccordo: se il ramo finisce addosso a un tubo già
  // tracciato, la corsia propria non esiste e si torna al percorso normale.
  // Toccarsi in due davanti al plenum è peggio di un ramo che converge.
  const trace = hoseTrace(route, diameterMm, flexibleProductId);
  if (!trace || !crossesHoses(trace.points, trace.radius, prior)) return route;
  // Il ripiego resta senza ventaglio (più corto, converge davanti al plenum).
  const plain = flexibleConnectionChoice(
    project,
    systemId,
    terminal,
    start,
    end,
    diameterMm,
    targetPortIndex,
    flexibleProductId,
    prior,
    excludeDuctId,
    allowLoops,
    strictLane,
    routeRoomIds,
    false,
  );
  if (!plain.length) return route;
  const plainTrace = hoseTrace(plain, diameterMm, flexibleProductId);
  return !plainTrace ||
    !crossesHoses(plainTrace.points, plainTrace.radius, prior)
    ? plain
    : route;
}

function flexibleConnectionChoice(
  project: Project,
  systemId: string,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  diameterMm: number,
  targetPortIndex = 0,
  flexibleProductId?: string,
  prior: HoseTrace[] = [],
  excludeDuctId?: string,
  allowLoops = false,
  strictLane = false,
  routeRoomIds?: string[],
  fanRouting = false,
): RoutePoint[] {
  const attempt = (voidPartitions: boolean, roomIds?: string[]) =>
    flexibleRouteTier(
      project,
      systemId,
      terminal,
      start,
      end,
      diameterMm,
      targetPortIndex,
      flexibleProductId,
      prior,
      voidPartitions,
      excludeDuctId,
      allowLoops,
      strictLane,
      roomIds,
      fanRouting,
    );
  // Stanze scelte: il percorso resta lì. Non si allarga alle stanze confinanti
  // per avere un giro «pulito»: il tubo che entra in una stanza non scelta è
  // l'errore che l'operatore vede in pianta, mentre una piega in più dentro le
  // stanze scelte si può spostare. Il ripiego vincolato è quindi il risultato.
  let restrictedFallback:
    | { points: RoutePoint[]; clean: boolean; bodyClear: boolean; cost: number }
    | undefined;
  if (routeRoomIds?.length) {
    const restrictedStrict = attempt(false, routeRoomIds);
    if (restrictedStrict.clean) return restrictedStrict.points;
    const restrictedRelaxed = attempt(true, routeRoomIds);
    if (restrictedRelaxed.clean) return restrictedRelaxed.points;
    restrictedFallback =
      restrictedStrict.points.length &&
      (restrictedStrict.bodyClear || !restrictedRelaxed.bodyClear)
        ? restrictedStrict
        : restrictedRelaxed.points.length
          ? restrictedRelaxed
          : restrictedStrict;
  }
  const strict = attempt(false);
  // Un percorso pulito che gira largo attorno a un corpo non è la risposta: se
  // supera il diretto di mezzo metro è un cappio, e il vuoto sopra i muri
  // divisori (tier rilassato, con la ricerca in quota) può offrire la corsia
  // corta. Prima il tier rilassato partiva solo se lo strict non era pulito,
  // quindi il cappio pulito aveva sempre l'ultima parola.
  const straight = Math.hypot(end.x - start.x, end.y - start.y);
  const looped = strict.clean && strict.cost > straight + 0.5;
  const relaxed = strict.clean && !looped ? null : attempt(true);
  // Il percorso libero più corto non vale un tubo dentro una stanza che
  // l'operatore non ha scelto: se ne taglia una e il vincolo ha un percorso,
  // vince quello (anche solo sfiorando un corpo: si vede e si sposta).
  const otherRooms = routeRoomIds?.length
    ? project.rooms
        .filter(
          (room) =>
            room.floorId === terminal.floorId &&
            room.geometryStatus === "closed" &&
            !routeRoomIds.includes(room.id),
        )
        .map((room) => room.polygon)
    : [];
  const leavesRooms = (points: RoutePoint[]) =>
    otherRooms.length > 0 &&
    points.some(
      (point, index) =>
        index > 0 &&
        otherRooms.some((polygon) =>
          hoseEntersPolygon(points[index - 1], point, polygon, 0.02),
        ),
    );
  const preferred =
    relaxed?.clean && (!strict.clean || relaxed.cost < strict.cost - 0.05)
      ? relaxed.points
      : strict.clean
        ? strict.points
        : null;
  // La stanza scelta vale più di un giro libero più corto: se il percorso libero
  // attraversa una stanza che l'operatore non ha scelto e il vincolo ne offre uno
  // dentro le stanze (anche solo sfiorando un corpo), vince quello.
  if (preferred && restrictedFallback?.points.length && leavesRooms(preferred))
    return restrictedFallback.points;
  if (preferred) return preferred;
  // Nessun percorso pulito: meglio restare nelle stanze scelte con un corpo
  // sfiorato che uscire, ma solo se il vincolo era esplicito.
  if (restrictedFallback?.points.length) return restrictedFallback.points;
  // Se nessuno dei due è pulito resta il percorso stretto senza corpi: non si
  // scavalcano i muri soltanto per evitare un tubo.
  // Ultima risorsa prima di un tubo dentro un corpo: passare ovalizzati.
  const squeezed = strict.squeezed ?? relaxed?.squeezed;
  if (!strict.bodyClear && !relaxed?.bodyClear && squeezed) return squeezed;
  return strict.bodyClear
    ? strict.points
    : relaxed?.bodyClear
      ? relaxed.points
      : strict.points;
}

function flexibleRouteTier(
  project: Project,
  systemId: string,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  diameterMm: number,
  targetPortIndex: number,
  flexibleProductId: string | undefined,
  prior: HoseTrace[],
  voidPartitions: boolean,
  excludeDuctId?: string,
  allowLoops = false,
  /** Corsia propria: niente diagonali, scostamenti o salite sopra il gemello. */
  strictLane = false,
  /** Se valorizzato, il percorso resta nelle stanze indicate (se esistono). */
  routeRoomIds?: string[],
  /** Ventaglio: i rami escono dritti e si distanziano invece di convergere. */
  fanRouting = false,
): {
  points: RoutePoint[];
  clean: boolean;
  bodyClear: boolean;
  cost: number;
  /** Il migliore che passa solo ovalizzandosi: si usa se non c'è di pulito. */
  squeezed?: RoutePoint[];
} {
  // Plenum a parete senza intercapedine: resta dietro il muro e il flessibile
  // non può attraversarlo. Prima la geometria mancante mascherava il caso con
  // un percorso vuoto; ora il percorso non esiste finché non si dichiara il
  // cartongesso (o si sposta il plenum dalla parte della stanza).
  if (terminal.mounting === "wall") {
    const wall = project.walls.find(
      (item) =>
        item.id === terminal.wallId && item.floorId === terminal.floorId,
    );
    const body = terminalPlenum(project, terminal);
    if (wall && body && !wallCavityGeometry(project, terminal)) {
      const dx = wall.end.x - wall.start.x,
        dy = wall.end.y - wall.start.y,
        length = Math.hypot(dx, dy);
      if (length > 1e-6) {
        const nx = -dy / length,
          ny = dx / length,
          mid = {
            x: (wall.start.x + wall.end.x) / 2,
            y: (wall.start.y + wall.end.y) / 2,
          },
          side = Math.sign(
            (terminal.position.x - mid.x) * nx +
              (terminal.position.y - mid.y) * ny,
          );
        if (side) {
          // Distanza dal filo del muro verso la stanza: se il centro del
          // plenum è dentro o oltre il muro, senza intercapedine non c'è varco.
          const towardRoom = { x: nx * side, y: ny * side },
            plenumDistance =
              (body.position.x - mid.x) * towardRoom.x +
              (body.position.y - mid.y) * towardRoom.y,
            // Uno stacco superiore/inferiore si raggiunge dal vuoto, senza
            // attraversare il muro: solo gli stacchi orizzontali lo richiedono.
            // Eccezione: sulla faccia alta il foro deve entrare nella faccia
            // (Ø ≤ profondità del corpo); se il collare sta nel muro pieno il
            // foro è impossibile e il percorso non deve aprirsi attraverso il
            // vano della griglia per raggiungerlo: rotta vuota + avviso.
            portSide = plenumConnectionSide(project, body, targetPortIndex);
          const holeImpossible =
            (portSide === "top" || portSide === "bottom") &&
            (body.portDiameterMm ?? 160) > body.depthMm;
          if (
            ((portSide !== "top" && portSide !== "bottom") ||
              holeImpossible) &&
            plenumDistance < wall.thickness / 2 - 0.02
          )
            return {
              points: [],
              clean: false,
              bodyClear: false,
              cost: Infinity,
            };
        }
      }
    }
  }
  let fallback:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Percorso a V scartato: si usa solo se nessun'altra traccia esiste, per non
  // lasciare il tubo senza percorso.
  let hairpinFallback:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Corpo sfiorato ma nessun altro tubo incrociato: meglio del percorso più corto.
  let fallbackHoseFree:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Passa solo ovalizzandosi contro un ostacolo: meglio di ogni percorso che
  // lo attraversa, peggio di uno che passa a sezione tonda.
  let squeezedClean:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Libero da corpi ma a contatto con un altro tubo: meglio di un percorso che attraversa un muro.
  let hoseTouching:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Ripieghi ammessi solo dalle rilassature R1 (drop oltre il tetto storico,
  // esenzione collare allargata, braccio perpendicolare, «U»/ritorno finale
  // in collisione): scelti solo se nessun bucket storico ha ricevuto nulla,
  // così le geometrie già presenti (e le priori degli altri tubi) non cambiano.
  let relaxedFallback:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  // Curva senza punti-lead (E2): ultimo ripiego, dopo relaxedFallback.
  let strippedFallback:
    { points: RoutePoint[]; length: number; cost: number } | undefined;
  const volumes = [
    ...routingBodies(project, terminal.floorId, voidPartitions),
    ...rigidDuctVolumes(project, terminal.floorId, excludeDuctId),
    ...ceilingSurfaces(project, terminal.floorId),
  ];
  // Invarianti della bocchetta: fuori dal ciclo dei moltiplicatori, altrimenti
  // poligoni e stanze si ricostruiscono tre volte per ogni tentativo.
  // Il vincolo vale solo se entrambi gli estremi stanno nelle stanze scelte (o
  // nelle loro intercapedini): altrimenti `indoorRoute` tornerebbe il segmento
  // diretto e il vincolo farebbe attraversare i muri invece di evitarli.
  const routePolygons = routeRoomIds?.length
    ? (() => {
        const polygons = routeRoomPolygons(
          project,
          terminal.floorId,
          routeRoomIds,
        );
        const inside = (point: RoutePoint) =>
          !!polygons?.some(
            (polygon) =>
              pointInPolygon(point, polygon) ||
              polygon.some((a, index) =>
                onSegment(point, a, polygon[(index + 1) % polygon.length]),
              ),
          );
        return polygons && inside(start) && inside(end) ? polygons : null;
      })()
    : null;
  // Intercapedini percorribili: terminale, plenum macchina e stanze di
  // passaggio scelte. Prima solo la stanza del terminale: un tratto in
  // cavità su un muro intermedio usciva dai poligoni e il candidato moriva.
  const cavityRoomIds = [
    ...new Set(
      [
        terminal.roomId,
        machinePlenum(project, systemId, terminal.use)?.roomId,
        terminalPlenum(project, terminal)?.roomId,
        ...(routeRoomIds ?? []),
      ].filter((id): id is string => !!id),
    ),
  ];
  const polygons =
    routePolygons ??
    withSolidWalls(project, terminal.floorId, [
      ...floorRoutingPolygons(project, terminal.floorId),
      ...wallCavityPolygons(project, terminal.floorId, cavityRoomIds),
    ]);
  // Stanze che l'operatore non ha scelto: col ventaglio il flessibile non ci
  // entra nemmeno tagliandone l'angolo. Il plenum e la bocchetta sono sempre in
  // `routeRoomIds`, quindi qui restano solo gli ambienti di passaggio.
  const forbidden =
    fanRouting && routePolygons?.length
      ? project.rooms
          .filter(
            (room) =>
              room.floorId === terminal.floorId &&
              room.geometryStatus === "closed" &&
              !routeRoomIds?.includes(room.id),
          )
          .map((room) => room.polygon)
      : undefined;
  const floorRooms = project.rooms.filter(
    (room) => room.floorId === terminal.floorId,
  );
  // Si provano tutte le uscite del collare, dalla più corta, e si tiene la
  // migliore: la prima che si raccorda non è necessariamente la più semplice.
  let bestRouteClean:
    | {
        points: RoutePoint[];
        cost: number;
        score: number;
        length: number;
        span: number;
      }
    | undefined;
  let bestRouteTurn:
    | {
        points: RoutePoint[];
        cost: number;
        score: number;
        length: number;
        span: number;
      }
    | undefined;
  const target = terminalPlenum(project, terminal);
  // Gemelli anche quando i due rami non sono ancora salvati (proposta): il
  // plenum della bocchetta con più stacchi significa due flessibili.
  const twin =
    (target?.portCount ?? 1) > 1 ||
    (project.ducts ?? []).some(
      (duct) =>
        duct.id !== excludeDuctId &&
        duct.kind === "flexible" &&
        duct.terminalId === terminal.id,
    );
  // Due tubi sullo stesso terminale devono uscire paralleli dal plenum:
  // l'uscita corta li fa convergere subito.
  // Ventaglio: raccordo lungo dal collare e corsie parallele, così i rami si
  // aprono subito invece di convergere davanti agli stacchi vicini.
  const leadMultipliers = twin || fanRouting ? [3, 4] : [1.1, 2, 3, 4];
  // Cavità a parete: se nessun lead normale produce un candidato in un
  // bucket (clean/cleanTurn/fallbackHoseFree/hoseTouching/fallback/hairpin),
  // un ultimo tentativo usa il lead sul collare clampato alla profondità
  // disponibile. Solo in quel caso le geometrie che già funzionano restano
  // invariate. Prima il salvataggio scattava solo se nessun lead aveva
  // superato il gate: un lead "nato" ma morto a valle lasciava il vuoto.
  type CavityInfo = {
    depth: number;
    radius: number;
    endDepth: number;
    axisDepth: number;
    mouthFits: boolean;
  };
  let cavityInfo: CavityInfo | undefined;
  let cavityGateBlocked: CavityInfo | undefined;
  const hasCavity = !!wallCavityGeometry(project, terminal);
  for (const leadMultiplier of [...leadMultipliers, null]) {
    const rescue = leadMultiplier === null;
    if (rescue) {
      const anyBucket =
        bestRouteClean ||
        bestRouteTurn ||
        fallback ||
        fallbackHoseFree ||
        hoseTouching ||
        hairpinFallback ||
        relaxedFallback ||
        strippedFallback;
      if (
        !hasCavity ||
        !cavityInfo ||
        anyBucket ||
        (!cavityGateBlocked && !cavityInfo.mouthFits)
      )
        break;
    }
    const sourceMultiplier = rescue ? leadMultipliers[0] : leadMultiplier!;
    // Lead d'arrivo clampato: lungo l'asse del collare la profondità del
    // punto di raccordo non deve superare fondo meno raggio (min 0,1 m).
    // Collari verticali/laterali: il lead non sposta la profondità, resta
    // quello del primo tentativo e sotto si clampa il punto in pianta.
    const rescueInfo = rescue ? (cavityGateBlocked ?? cavityInfo) : undefined;
    const rescueTargetLead =
      rescue && rescueInfo
        ? rescueInfo.axisDepth > 1e-6
          ? Math.max(
              0.1,
              (rescueInfo.depth - rescueInfo.radius - rescueInfo.endDepth) /
                rescueInfo.axisDepth,
            )
          : Math.max(0.1, (1.1 * diameterMm) / 1000)
        : undefined;
    const leads = flexibleCollarLeads(
      project,
      systemId,
      terminal,
      start,
      end,
      diameterMm,
      sourceMultiplier,
      targetPortIndex,
      // Due stacchi sullo stesso plenum d'arrivo sono già distanziati: un
      // raccordo lungo li riporterebbe sulla corsia del ramo gemello.
      rescue
        ? (rescueTargetLead! * 1000) / diameterMm
        : twin
          ? 1.1
          : undefined,
    );
    if (!leads)
      return { points: [], clean: false, bodyClear: false, cost: Infinity };
    const { source, target, from, lead, sourceSide, targetSide } = leads;
    let to = leads.to;
    const cavityGeometry = wallCavityGeometry(project, terminal);
    const cavity = cavityGeometry?.polygon;
    if (cavity) {
      const depth = cavityGeometry!.depthM;
      const normal = {
        x: -cavityGeometry!.normal.x,
        y: -cavityGeometry!.normal.y,
      };
      const radius = flexibleDuctOuterRadiusM(diameterMm, flexibleProductId);
      let toDepth =
        (to.x - cavity[0].x) * normal.x + (to.y - cavity[0].y) * normal.y;
      const endDepth =
        (end.x - cavity[0].x) * normal.x + (end.y - cavity[0].y) * normal.y;
      const axis = collarLead(
        { x: 0, y: 0, elevationM: 0 },
        target,
        targetSide,
        1,
      );
      const info: CavityInfo = {
        depth,
        radius,
        endDepth,
        axisDepth: axis.x * normal.x + axis.y * normal.y,
        mouthFits: endDepth + radius <= depth + 1e-6,
      };
      cavityInfo = info;
      // Bocca più fonda del raccordo clampato: spostare `to` lungo la
      // normale lo metterebbe dietro la bocca creando un'inversione. Oltre
      // 2 cm di eccedenza si rinuncia allo spostamento normale (lead minimo
      // lungo l'asse del collare) e il gate è assolto: i candidati del
      // salvataggio li classifica crossesBody. Sotto i 2 cm il piccolo
      // arretramento resta assorbito dalla piega (caso plenum spinto Ø200).
      const behindMouth = rescue && endDepth - (depth - radius) > 0.02;
      if (rescue && !behindMouth) {
        // Bocca a filo del fondo: il raccordo resta entro il fondo con lo
        // scostamento in pianta della sola eccedenza sul raggio.
        const excess = toDepth + radius - depth;
        if (excess > 0) {
          to = {
            ...to,
            x: to.x - normal.x * excess,
            y: to.y - normal.y * excess,
          };
          toDepth -= excess;
        }
      }
      // Nel salvataggio la clausola sulla profondità del plenum cade quando
      // la bocca sta nella cavità (è già garantito da cavityGateBlocked o
      // da mouthFits in cavityInfo): un plenum più profondo della cavità ma
      // con bocca che sta merita comunque il tentativo clampato. Bocca che
      // non sta: il salvataggio non parte (vuoto by-design, es. -0,05).
      const gateBlocked = rescue
        ? !behindMouth && toDepth + radius > depth + 1e-6
        : depth < target.depthMm / 1000 || toDepth + radius > depth + 1e-6;
      if (gateBlocked) {
        if (!rescue && (depth >= target.depthMm / 1000 || info.mouthFits))
          cavityGateBlocked = info;
        continue;
      }
    }
    const startIds = [
      source.id,
      ...(project.hvacSystems
        .find((s) => s.id === systemId)
        ?.indoorUnits.map((u) => u.id) ?? []),
    ];
    const endIds = [
      target.id,
      terminal.id,
      terminal.wallId,
      terminal.ceilingBandId,
    ].filter((id): id is string => !!id);
    const sourceAngle =
      source.rotation +
      (sourceSide === "left" || sourceSide === "right" ? Math.PI / 2 : 0);
    const lateralAngle =
      target.rotation +
      (targetSide === "left" || targetSide === "right" ? Math.PI / 2 : 0);
    // Fra i collari il tubo corre nel vuoto sopra il controsoffitto, senza bucarlo né toccare il solaio.
    const hoseRadius = flexibleDuctOuterRadiusM(diameterMm, flexibleProductId);
    // Quota minima e massima dell'asse in un punto: sopra il controsoffitto di
    // ogni stanza che lo contiene e sotto il solaio. Anche la stanza della
    // bocchetta, di qualunque tipo: mandata e ripresa corrono nel vuoto e
    // scendono solo sul collare. Il margine tiene la discesa lontana dal pannello.
    const ringDistance = (point: Point, polygon: Point[]) =>
      Math.min(
        ...polygon.map((a, index) => {
          const b = polygon[(index + 1) % polygon.length],
            dx = b.x - a.x,
            dy = b.y - a.y,
            length2 = dx * dx + dy * dy,
            t = length2
              ? Math.max(
                  0,
                  Math.min(
                    1,
                    ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2,
                  ),
                )
              : 0;
          return Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y);
        }),
      );
    const spanAt = (point: Point, forceVoid = false): [number, number] => {
      let low = -Infinity,
        high = Infinity;
      const here = floorRooms.filter((room) =>
        pointInPolygon(point, room.polygon),
      );
      // Nel vuoto del muro il punto può non stare in nessun poligono: valgono le
      // stanze vicine, così la quota rispetta anche il controsoffitto più basso.
      const near = here.length
        ? here
        : floorRooms.filter((room) => ringDistance(point, room.polygon) < 0.45);
      const floorElevation =
        project.floors.find((floor) => floor.id === terminal.floorId)
          ?.elevationM ?? 0;
      for (const room of near.length
        ? near
        : floorRooms.filter((room) => room.id === terminal.roomId)) {
        const roof = roofHeightAt(project, room, point);
        const ceiling = room.ceilingHeightM ?? -Infinity;
        const margin = Math.min(
          0.02,
          Math.max(0.002, (roof - ceiling - 2 * hoseRadius) / 2),
        );
        // Se i due collari sono sotto il controsoffitto il tubo non deve essere
        // spinto nel vuoto sopra il pannello: resta nella stanza, sul pavimento.
        // Nel tier rilassato il vuoto sopra i muri deve restare raggiungibile:
        // la banda bassa vale solo per il percorso stretto.
        const belowCeiling =
          !forceVoid &&
          !voidPartitions &&
          Number.isFinite(ceiling) &&
          Math.max(from.elevationM, to.elevationM) + hoseRadius + margin <
            ceiling - 0.05;
        const roomLow = floorElevation + hoseRadius + margin;
        const roomHigh = belowCeiling
          ? ceiling - hoseRadius - margin
          : roof - hoseRadius - margin;
        if (belowCeiling && roomLow <= roomHigh) {
          low = Math.max(low, roomLow);
          high = Math.min(high, roomHigh);
        } else {
          low = Math.max(low, ceiling + hoseRadius + margin);
          high = Math.min(high, roof - hoseRadius - margin);
        }
      }
      // Il pavimento è un limite fisico: una stanza senza controsoffitto
      // dichiarato lascia aperto il vuoto sopra i muri, ma il tubo non può
      // scendere sotto la quota del piano. Senza questo limite la quota
      // candidata `ostacolo - raggio` finiva sotto lo zero.
      return [Math.max(low, floorElevation + hoseRadius), high];
    };
    const inVoid = (elevation: number, point: Point) => {
      const [low, high] = spanAt(point);
      // Nel muro fra due stanze con controsoffitti diversi l'intervallo può
      // essere vuoto: resta alto, sopra il controsoffitto più alto, e scende
      // appena entrato nella stanza bassa invece di tagliare il pannello.
      if (low <= high) return Math.min(high, Math.max(low, elevation));
      return Number.isFinite(low) ? low : elevation;
    };
    // I profili `rest:` appoggiano il tubo sopra il controsoffitto: non vanno
    // riportati nella banda bassa della stanza.
    const inVoidAbove = (elevation: number, point: Point) => {
      const [low, high] = spanAt(point, true);
      if (low <= high) return Math.min(high, Math.max(low, elevation));
      return Number.isFinite(low) ? low : elevation;
    };
    // Gli stacchi dall'alto o dal basso restano verticali; quelli laterali si alzano nel vuoto.
    const leadInVoid = (
      point: RoutePoint,
      side: PlenumConnectionSide,
    ): RoutePoint =>
      side === "top" || side === "bottom"
        ? point
        : { ...point, elevationM: inVoid(point.elevationM, point) };
    // Se la bocchetta sta molto più in basso, il tubo resta alla quota del vuoto e scende solo sull'ultimo tratto.
    const descends = to.elevationM < from.elevationM - 0.05;
    // Bocchetta a parete con controparete in una stanza con controsoffitto: il tubo poggia sul
    // controsoffitto e scende solo nell'intercapedine, dove il controsoffitto non c'è.
    const terminalRoom = floorRooms.find((room) => room.id === terminal.roomId);
    const restLevel =
      cavity &&
      terminal.mounting === "wall" &&
      terminalRoom?.ceilingHeightM != null
        ? terminalRoom.ceilingHeightM + hoseRadius + 0.005
        : null;
    // Quote d'appoggio dalla più bassa: la curva che scende nell'intercapedine sfiora il bordo del pannello.
    const restProfiles =
      restLevel === null
        ? []
        : [0, 0.025, 0.05, 0.08].map((extra) => `rest:${restLevel + extra}`);
    // Plenum dentro un finto pilastro: il flessibile scende nel cavedio, ma la
    // curva prima di scendere sfiora il bordo del controsoffitto. Il tratto
    // orizzontale sale con un profilo dedicato, senza superare l'altezza utile
    // del vuoto (solaio meno ingombro del tubo): altrimenti il candidato alto
    // viene scartato e resta la discesa che taglia il controsoffitto.
    const casingLevel =
      !cavity &&
      terminal.mounting === "wall" &&
      terminalRoom?.ceilingHeightM != null &&
      casingAt(project, terminal.floorId, target.position, target.elevationM)
        ? terminalRoom.ceilingHeightM + hoseRadius + 0.005
        : null;
    const casingRoofMax =
      casingLevel == null || !terminalRoom
        ? null
        : roofHeightAt(project, terminalRoom, terminal.position) -
          hoseRadius -
          0.01;
    const casingProfiles =
      casingLevel == null || casingRoofMax == null
        ? []
        : [
            // +0,45 e il tetto vuoto solo con gemello o priori: senza, l'asse
            // deve stare sopra l'ingombro del tubo già in corsia, non solo
            // sopra il controsoffitto. Il filtro sotto e il clamp di
            // inVoidAbove tengono il solaio.
            ...new Set([
              casingLevel + 0.17,
              casingLevel + 0.21,
              ...(twin || prior.length
                ? [casingLevel + 0.45, casingRoofMax]
                : []),
            ]),
          ]
            .filter(
              (level) =>
                level > casingLevel + 1e-6 && level <= casingRoofMax + 1e-6,
            )
            .map((level) => `climb:${level}`);
    // Bocchetta a parete su muro pieno: il tubo resta nel vuoto fino a sopra il
    // collare e scende in verticale. La discesa dolce del flessibile non serve,
    // e con un salto alto le due corse parallele si toccherebbero.
    const wallDrop =
      !cavity &&
      terminal.mounting === "wall" &&
      (targetSide === "top" || targetSide === "bottom");
    // Anche in salita il tubo resta alto fino alla bocchetta: la rampa lineare
    // attraverserebbe il controsoffitto della stanza con la quota più alta.
    // Stessa quota ai due collari: il tubo resta in piano e sale solo
    // sull'ultimo tratto, invece di salire e scendere a metà percorso.
    const levelRun = Math.abs(from.elevationM - to.elevationM) < 0.12;
    // In salita il tubo corre basso e sale poco prima del collare: la rampa
    // lineare lo terrebbe alto per tutta la tratta.
    const ascends = to.elevationM > from.elevationM + 0.12;
    // Corsia a terra con salita locale: solo dove un incrocio in pianta può
    // chiedere quota (gemello, priori o cavedio); altrove coinciderebbe col
    // profilo basso esistente e costerebbe solo tempo di calcolo.
    const bumpBase = casingLevel ?? restLevel ?? from.elevationM;
    const profiles: string[] = descends
      ? [
          ...restProfiles,
          ...(casingLevel != null || twin || prior.length ? ["bump"] : []),
          ...casingProfiles,
          // Quota piatta sopra il pannello fino al cavedio, poi discesa verticale:
          // resta disponibile anche quando nel vuoto non c'è spazio per salire.
          ...(casingLevel != null ? [`rest:${casingLevel}`] : []),
          ...(wallDrop ? [`rest:${from.elevationM}`] : ["late"]),
          "linear",
        ]
      : levelRun
        ? [
            "flat",
            // A pari quota il bump serve come in discesa: in un cavedio a
            // corsia unica in pianta il secondo ramo Ø248 deve salire sopra
            // l'ingombro del primo invece di restare affiancato in collisione.
            // Il bump è penalizzato in quota (heightPenalty), quindi in
            // pianta libera continua a vincere il profilo basso.
            ...(casingLevel != null || twin || prior.length ? ["bump"] : []),
            "late",
            "linear",
          ]
        : ascends
          ? ["rise", "linear"]
          : ["late", "linear"];
    // Incrocio in pianta fra i segmenti ab e cd (x, pianoY): t su ab, u su cd.
    const planCross = (
      a: Point,
      b: Point,
      c: Point,
      d: Point,
    ): { t: number; u: number } | null => {
      const rx = b.x - a.x,
        ry = b.y - a.y,
        sx = d.x - c.x,
        sy = d.y - c.y,
        det = rx * sy - ry * sx;
      if (Math.abs(det) < 1e-12) return null;
      const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / det,
        u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / det;
      return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
    };
    // Coppia di punti più vicini fra ab e cd in pianta (t su ab, u su cd):
    // gli incroci mancati di poco (spigolo sfiorato entro l'ingombro) contano
    // come incrocio, la corsia deve salire anche lì.
    // Punto più vicino senza oggetti né funzioni per chiamata: qui passa gran
    // parte del tempo del router.
    const planClosest = (
      a: Point,
      b: Point,
      c: Point,
      d: Point,
    ): { t: number; u: number; dist: number } => {
      const hit = planCross(a, b, c, d);
      if (hit) return { t: hit.t, u: hit.u, dist: 0 };
      const abx = b.x - a.x,
        aby = b.y - a.y,
        cdx = d.x - c.x,
        cdy = d.y - c.y,
        ab = abx * abx + aby * aby,
        cd = cdx * cdx + cdy * cdy;
      let t = 0,
        u = 0,
        dist = Infinity;
      const onAB = (p: Point, atU: number) => {
        const k =
          ab > 1e-12
            ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / ab))
            : 0;
        const gap = Math.hypot(p.x - (a.x + abx * k), p.y - (a.y + aby * k));
        if (gap < dist) {
          t = k;
          u = atU;
          dist = gap;
        }
      };
      const onCD = (p: Point, atT: number) => {
        const k =
          cd > 1e-12
            ? Math.max(0, Math.min(1, ((p.x - c.x) * cdx + (p.y - c.y) * cdy) / cd))
            : 0;
        const gap = Math.hypot(p.x - (c.x + cdx * k), p.y - (c.y + cdy * k));
        if (gap < dist) {
          t = atT;
          u = k;
          dist = gap;
        }
      };
      onAB(c, 0);
      onAB(d, 1);
      onCD(a, 0);
      onCD(b, 1);
      return { t, u, dist };
    };
    /** Riquadri più distanti di `reach`: la coppia non può interessare. */
    const apart = (a: Point, b: Point, c: Point, d: Point, reach: number) =>
      Math.max(a.x, b.x) + reach < Math.min(c.x, d.x) ||
      Math.max(c.x, d.x) + reach < Math.min(a.x, b.x) ||
      Math.max(a.y, b.y) + reach < Math.min(c.y, d.y) ||
      Math.max(c.y, d.y) + reach < Math.min(a.y, b.y);
    /**
     * Corsia bassa con bump locali: quota di riposo ovunque, salita solo in
     * corrispondenza degli incroci planimetrici con tubi priori o corpi
     * attraversati. La finestra sale con pendenza ≤25° (24° ≈ π/7,5) e
     * plateau dimensionato sull'ingombro incrociato, così i raccordi del
     * flessibile (raggio obiettivo 2D) stanno dentro le tratte: se la
     * finestra non ci sta (incrocio troppo vicino a un collare) il candidato
     * muore in curva/collisione e vincono i profili alti esistenti.
     */
    const bumpedRoute = (shaped: Point[]): RoutePoint[] => {
      const cum = [0];
      for (let i = 1; i < shaped.length; i++)
        cum.push(
          cum[i - 1] +
            Math.hypot(
              shaped[i].x - shaped[i - 1].x,
              shaped[i].y - shaped[i - 1].y,
            ),
        );
      type Bump = { lo: number; hi: number; rise: number; top: number };
      const bumps: Bump[] = [];
      const addBump = (center: number, half: number, top: number) => {
        if (top <= bumpBase + 0.002) return;
        const rise = Math.max(
          0.85,
          (top - bumpBase) / Math.tan((25 * Math.PI) / 180),
        );
        // Salita che comincerebbe prima del collare: troncata dal raccordo
        // diventa uno spike ripido (ricciolo a inizio percorso), non un bump.
        // Si scarta il bump: quella corsia resta sporca e vincono gli altri
        // candidati (corsia spostata con salita piena o profilo alto dolce).
        if (center - half - rise < 0) return;
        bumps.push({ lo: center - half, hi: center + half, rise, top });
      };
      const segLen = (i: number) =>
        Math.hypot(
          shaped[i].x - shaped[i - 1].x,
          shaped[i].y - shaped[i - 1].y,
        );
      // Incroci coi tubi già tracciati (prior): bump trapezoidale sul punto
      // più vicino (incrocio vero o avvicinamento entro l'ingombro); la quota
      // richiesta è sopra l'asse dell'altro tubo, ingombri compresi.
      for (const hose of prior) {
        const pts = hose.points;
        for (let j = 1; j < pts.length; j++) {
          const c = { x: pts[j - 1].x, y: pts[j - 1].z },
            d = { x: pts[j].x, y: pts[j].z },
            priorPlanLen = Math.hypot(d.x - c.x, d.y - c.y);
          for (let i = 1; i < shaped.length; i++) {
            const a = shaped[i - 1],
              b = shaped[i];
            if (priorPlanLen < 1e-6) {
              // Tratto verticale dell'altro tubo: in pianta è un punto; se la
              // corsia ci passa sopra entro l'ingombro, la quota va sopra la
              // cima del tratto (il raccordo curva lo lavora già in discesa:
              // la verifica in curva resta giudice).
              const vx = b.x - a.x,
                vy = b.y - a.y,
                ll = vx * vx + vy * vy;
              if (ll < 1e-12) continue;
              const t = Math.max(
                0,
                Math.min(
                  1,
                  ((c.x - a.x) * vx + (c.y - a.y) * vy) / ll,
                ),
              );
              if (
                Math.hypot(a.x + vx * t - c.x, a.y + vy * t - c.y) >
                hoseRadius + hose.radius + 0.02
              )
                continue;
              addBump(
                cum[i - 1] + t * segLen(i),
                hoseRadius + hose.radius + 0.06,
                Math.max(pts[j - 1].y, pts[j].y) +
                  hoseRadius +
                  hose.radius +
                  0.03,
              );
              continue;
            }
            if (apart(a, b, c, d, hoseRadius + hose.radius + 0.02)) continue;
            const hit = planClosest(a, b, c, d);
            if (hit.dist > hoseRadius + hose.radius + 0.02) continue;
            const cross = Math.abs(
              ((b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)) /
                (segLen(i) * priorPlanLen || 1),
            );
            addBump(
              cum[i - 1] + hit.t * segLen(i),
              (hoseRadius + hose.radius + 0.04) / Math.max(cross, 0.25),
              pts[j - 1].y +
                (pts[j].y - pts[j - 1].y) * hit.u +
                hoseRadius +
                hose.radius +
                0.03,
            );
          }
        }
      }
      // Attraversamenti dei corpi (plenum, pilastri pieni): in pianta la
      // corsia entra nell'impronta; la quota richiesta è sopra il tetto.
      for (const body of volumes) {
        if (
          "triangles" in body ||
          startIds.includes(body.deviceId) ||
          endIds.includes(body.deviceId)
        )
          continue;
        const poly = body.cornersXY;
        if (poly.length < 3) continue;
        const top = body.maxZ + hoseRadius + 0.03;
        if (top <= bumpBase + 0.002) continue;
        let sIn = Infinity,
          sOut = -Infinity,
          nearS = Infinity,
          nearHalf = 0,
          nearDist = Infinity;
        for (let i = 1; i < shaped.length; i++) {
          const a = shaped[i - 1],
            b = shaped[i],
            ts = [0, 1];
          for (let e = 0; e < poly.length; e++) {
            if (apart(a, b, poly[e], poly[(e + 1) % poly.length], hoseRadius + 0.02))
              continue;
            const hit = planCross(a, b, poly[e], poly[(e + 1) % poly.length]);
            if (hit) ts.push(hit.t);
            // Sfioramento entro l'ingombro (spigolo mancato di pochi mm):
            // senza entrata nel poligono serve comunque il bump sul punto
            // più vicino al corpo.
            const c0 = poly[e],
              d0 = poly[(e + 1) % poly.length],
              near = planClosest(a, b, c0, d0);
            if (near.dist < hoseRadius + 0.02 && near.dist < nearDist) {
              nearDist = near.dist;
              const edgeLen = Math.hypot(d0.x - c0.x, d0.y - c0.y);
              const sin = Math.abs(
                ((b.x - a.x) * (d0.y - c0.y) - (b.y - a.y) * (d0.x - c0.x)) /
                  (segLen(i) * edgeLen || 1),
              );
              nearS = cum[i - 1] + near.t * segLen(i);
              nearHalf = (hoseRadius + 0.06) / Math.max(sin, 0.25);
            }
          }
          ts.sort((x, y) => x - y);
          for (let k = 0; k + 1 < ts.length; k++) {
            const mid = {
              x: a.x + (b.x - a.x) * ((ts[k] + ts[k + 1]) / 2),
              y: a.y + (b.y - a.y) * ((ts[k] + ts[k + 1]) / 2),
            };
            if (!pointInPolygon(mid, poly)) continue;
            sIn = Math.min(sIn, cum[i - 1] + ts[k] * segLen(i));
            sOut = Math.max(sOut, cum[i - 1] + ts[k + 1] * segLen(i));
          }
        }
        if (Number.isFinite(sIn))
          addBump(
            (sIn + sOut) / 2,
            (sOut - sIn) / 2 + hoseRadius + 0.06,
            top,
          );
        else if (Number.isFinite(nearS)) addBump(nearS, nearHalf, top);
      }
      return shaped.map((point, i) => {
        if (Math.hypot(point.x - from.x, point.y - from.y) <= 0.02)
          return { ...point, elevationM: from.elevationM };
        const base = inVoidAbove(bumpBase, point),
          s = cum[i];
        let z = base;
        const totalLen = cum.at(-1) ?? 0;
        for (const bump of bumps) {
          let f =
            s < bump.lo - bump.rise || s > bump.hi + bump.rise
              ? 0
              : s < bump.lo
                ? (s - (bump.lo - bump.rise)) / bump.rise
                : s > bump.hi
                  ? (bump.hi + bump.rise - s) / bump.rise
                  : 1;
          // Bump vicino alla discesa nel cavedio: ridiscendere a rest prima
          // del collare fa tagliare al raccordo lo spigolo del foro (la
          // curva arriva in piano solo se il plateau la porta al punto di
          // discesa). Sotto 1 m dalla fine il plateau prosegue fino in fondo.
          if (
            s > bump.hi &&
            casingLevel != null &&
            totalLen - (bump.hi + bump.rise) < 1.0
          )
            f = 1;
          if (f <= 0) continue;
          const top = inVoidAbove(bump.top, point);
          z = Math.max(z, base + (top - base) * f);
        }
        return { ...point, elevationM: z };
      });
    };
    // Quanto il profilo sta sopra la corsia bassa, lungo l'arco: penalità di
    // scoring per i profili alti (climb) e per il bump, così a parità di
    // pulizia vince chi resta basso più a lungo.
    const heightPenalty = (pts: RoutePoint[], base: number) => {
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1],
          b = pts[i];
        total +=
          Math.hypot(b.x - a.x, b.y - a.y, b.elevationM - a.elevationM) *
          Math.max(0, (a.elevationM + b.elevationM) / 2 - base - 0.02);
      }
      return total;
    };
    const lateDescent = (route: Point[]): RoutePoint[] => {
      const high = Math.max(from.elevationM, to.elevationM);
      const count = route.length;
      const result = route.map((point, i) => ({
        ...point,
        elevationM: inVoid(i === count - 1 ? to.elevationM : high, point),
      }));
      const last = route[count - 1],
        before = route[count - 2],
        length = Math.hypot(before.x - last.x, before.y - last.y),
        drop = result[count - 2].elevationM - result[count - 1].elevationM;
      // Pendenza di discesa mite: il flessibile non deve piegare troppo stretto.
      const run = Math.min(length * 0.9, Math.max(0, drop) * 1.7);
      if (run > 0.05)
        result.splice(count - 1, 0, {
          x: last.x + ((before.x - last.x) * run) / length,
          y: last.y + ((before.y - last.y) * run) / length,
          elevationM: result[count - 2].elevationM,
        });
      return result;
    };
    const lateAscent = (route: Point[]): RoutePoint[] => {
      const count = route.length;
      const result = route.map((point, i) => ({
        ...point,
        elevationM: inVoid(
          i === count - 1 ? to.elevationM : from.elevationM,
          point,
        ),
      }));
      const last = route[count - 1],
        before = route[count - 2],
        length = Math.hypot(before.x - last.x, before.y - last.y),
        rise = result[count - 1].elevationM - result[count - 2].elevationM;
      const run = Math.min(length * 0.9, Math.max(0, rise) * 1.7);
      if (run > 0.05)
        result.splice(count - 1, 0, {
          x: last.x + ((before.x - last.x) * run) / length,
          y: last.y + ((before.y - last.y) * run) / length,
          elevationM: result[count - 2].elevationM,
        });
      return result;
    };
    const candidates: {
      points: RoutePoint[];
      length: number;
      cost: number;
      score: number;
    }[] = [];
    const clean: typeof candidates = [];
    // Cappio finale attorno a una fascia: può essere l'unico percorso pulito,
    // ma non deve mai essere un ripiego in collisione.
    const cleanTurn: typeof candidates = [];
    /**
     * Un flessibile non può tornare indietro a V: un'inversione a gomito è
     * sempre un errore di traccia, non una piega. Restano ammesse solo le
     * inversioni sul collare, dove il tubo gira attorno al corpo del plenum.
     */
    const hairpin = (points: RoutePoint[], from: Point, to: Point) => {
      for (let i = 1; i < points.length - 1; i++) {
        const a = points[i - 1],
          b = points[i],
          c = points[i + 1];
        const ux = b.x - a.x,
          uy = b.y - a.y,
          vx = c.x - b.x,
          vy = c.y - b.y,
          lu = Math.hypot(ux, uy),
          lv = Math.hypot(vx, vy);
        if (lu < 0.06 || lv < 0.06) continue;
        if ((ux * vx + uy * vy) / (lu * lv) >= -0.72) continue;
        const collar =
          Math.hypot(b.x - from.x, b.y - from.y) < hoseRadius + 0.35 ||
          Math.hypot(b.x - to.x, b.y - to.y) < hoseRadius + 0.35;
        if (!collar) return true;
      }
      return false;
    };
    const planTurns = (plan: Point[], gradual = false) => {
      let turns = 0;
      for (let i = 1; i < plan.length - 1; i++) {
        const a = plan[i - 1],
          b = plan[i],
          c = plan[i + 1],
          ux = b.x - a.x,
          uy = b.y - a.y,
          vx = c.x - b.x,
          vy = c.y - b.y,
          lu = Math.hypot(ux, uy),
          lv = Math.hypot(vx, vy);
        if (lu < 1e-6 || lv < 1e-6) continue;
        const cosine = Math.max(
          -1,
          Math.min(1, (ux * vx + uy * vy) / (lu * lv)),
        );
        if (cosine < 0.7) turns++;
        if (gradual) turns += Math.acos(cosine) / Math.PI;
      }
      return turns;
    };
    /**
     * Verifica un percorso proposto (curve, quote, corpi, altri tubi) e lo
     * classifica per i ripieghi. `plan` è la traccia in pianta: un cappio non
     * è un percorso, quindi viene scartato prima ancora delle collisioni.
     */
    const tryPoints = (points: RoutePoint[], plan: Point[], extraCost = 0) => {
      const build = (list: RoutePoint[]) =>
        flexibleDuctCurve(list, diameterMm, flexibleProductId);
      let rounded = build(points);
      // Due tratte corte attorno a un vertice non lasciano spazio al raccordo e
      // la curva non esiste: senza questo ripasso il candidato spariva in blocco
      // e restava solo il giro lungo, che è il cappio da evitare. Si toglie il
      // vertice con la tratta più corta finché la curva si costruisce; il
      // percorso resta poi verificato da corpi, tubi e poligoni qui sotto.
      // Tetto: tutti i vertici rimovibili (protetti solo i due punti-lead dei
      // collari), non più dodici fissi: le tracce fitte ne hanno di più. Chi
      // nasce solo oltre i dodici drop è ammesso ma declassato a ripiego:
      // non deve spostare i percorsi puliti già esistenti.
      let dropped = 0;
      let lengthRelaxed = false;
      for (; !rounded; dropped++) {
        let at = -1,
          shortest = Infinity;
        for (let i = 1; i < points.length - 1; i++) {
          // I due punti dei collari restano: il tubo deve uscire dritto dallo
          // stacco, la piega viene solo dopo.
          if (i === 1 || i === points.length - 2) continue;
          const before = points[i - 1],
            here = points[i],
            after = points[i + 1],
            length = Math.min(
              Math.hypot(
                here.x - before.x,
                here.y - before.y,
                here.elevationM - before.elevationM,
              ),
              Math.hypot(
                after.x - here.x,
                after.y - here.y,
                after.elevationM - here.elevationM,
              ),
            );
          if (length < shortest) {
            shortest = length;
            at = i;
          }
        }
        if (at < 0) break;
        // Il vecchio loop si fermava a 5 punti: oltre, candidato rilassato.
        if (points.length <= 5) lengthRelaxed = true;
        points = points.filter((_, i) => i !== at);
        plan = points.map((point) => ({ x: point.x, y: point.y }));
        rounded = build(points);
      }
      // Ultimo ripiego curva: i punti-lead dei collari possono essere la
      // causa (tratta finale corta in discesa). Senza di loro la direzione
      // al collare si sacrifica, ma la curva esiste: il candidato si
      // registra solo come ripiego in collisione, mai pulito.
      const dropsRelaxed = dropped > 12 || lengthRelaxed;
      let leadStripped = false;
      if (!rounded && points.length >= 4) {
        const stripped = points.filter(
          (_, i) => i !== 1 && i !== points.length - 2,
        );
        const built = build(stripped);
        if (built) {
          rounded = built;
          points = stripped;
          plan = points.map((point) => ({ x: point.x, y: point.y }));
          leadStripped = true;
        }
      }
      if (!rounded) return;
      // Il campionamento a 15 cm può saltare uno sconfinamento di pochi
      // centimetri: la traccia in pianta si controlla tratto per tratto.
      const atCollar = (point: Point) =>
        Math.hypot(point.x - start.x, point.y - start.y) < hoseRadius + 0.35 ||
        Math.hypot(point.x - end.x, point.y - end.y) < hoseRadius + 0.35;
      if (
        forbidden?.some((polygon) =>
          plan.some(
            (point, index) =>
              index > 0 &&
              !atCollar(point) &&
              !atCollar(plan[index - 1]) &&
              hoseEntersPolygon(plan[index - 1], point, polygon, hoseRadius),
          ),
        )
      )
        return;
      const length = rounded.curve.getLength();
      // Collari alla stessa quota: una salita e discesa a metà percorso è un
      // artefatto, non una necessità. Costa più di un percorso in piano.
      const elevationRange =
        Math.max(...points.map((point) => point.elevationM)) -
        Math.min(...points.map((point) => point.elevationM));
      // Col ventaglio un ramo che taglia in diagonale non è una corsia: se ne
      // sta dritto sul suo asse e gira. La linea di vista libera accorcia ogni
      // tratto obliquo e vincerebbe sempre, quindi la si fa pagare cara.
      const diagonalRun = (plan: Point[]) =>
        fanRouting && !strictLane
          ? plan
              .slice(1)
              .reduce(
                (sum, q, i) =>
                  Math.abs(q.x - plan[i].x) > 0.15 &&
                  Math.abs(q.y - plan[i].y) > 0.15
                    ? sum + Math.hypot(q.x - plan[i].x, q.y - plan[i].y)
                    : sum,
                0,
              )
          : 0;
      const planTurnCost = planTurns(plan) * 0.45;
      const cost =
        length +
        planTurnCost +
        (levelRun ? elevationRange * 0.8 : 0) +
        diagonalRun(plan) * 0.6 +
        extraCost;
      // Rank clean alternatives using every bend, including collar leads and
      // gradual turns. Loop thresholds and collision fallbacks retain cost.
      const score = cost - planTurnCost + planTurns(points, true) * 0.45;
      if (
        clean.length &&
        score >= clean[0].score &&
        cost >= Math.min(...clean.map((candidate) => candidate.cost))
      )
        return;
      const samples = rounded.curve.getSpacedPoints(
        Math.max(24, Math.ceil(length / 0.05)),
      );
      // Tetto forato: non si scarta il candidato, si declassa (roofHit entra
      // nella classificazione bodyHit sotto). In un vuoto stretto la quota
      // resta sopra il solaio per costruzione di spanAt: scartare tutto
      // lasciava il flessibile senza percorso pur esistendo una traccia.
      const roofHit =
        terminal.mounting === "wall" &&
        samples.some((point) => {
          const here = { x: point.x, y: point.z };
          const containing = project.rooms.filter(
            (room) =>
              room.floorId === terminal.floorId &&
              pointInPolygon(here, room.polygon),
          );
          const rooms = containing.length
            ? containing
            : project.rooms.filter((room) => room.id === terminal.roomId);
          return (
            point.y + hoseRadius >
            Math.max(
              ...rooms.map((room) => roofHeightAt(project, room, here)),
            ) +
              1e-6
          );
        });
      // Il collare può stare nel corpo del plenum, oltre il filo del muro:
      // lì l'ingombro del tubo è coperto dal plenum stesso. Stessa soglia
      // di atCollar/hairpin (raggio + 0,35), non 0,12: i punti appena fuori
      // dal collare morivano qui pur essendo nel corpo del plenum.
      const nearCollar = (point: { x: number; z: number }) =>
        Math.hypot(point.x - start.x, point.z - start.y) < hoseRadius + 0.35 ||
        Math.hypot(point.x - end.x, point.z - end.y) < hoseRadius + 0.35;
      const nearCollarStrict = (point: { x: number; z: number }) =>
        Math.hypot(point.x - start.x, point.z - start.y) < hoseRadius + 0.12 ||
        Math.hypot(point.x - end.x, point.z - end.y) < hoseRadius + 0.12;
      // Chi passa solo grazie all'esenzione allargata o al braccio
      // perpendicolare è ammesso ma declassato a ripiego (planRelaxed):
      // i percorsi puliti esistenti restano gli stessi.
      let planRelaxed = false;
      // L'asse è già campionato fitto; l'ingombro laterale si controlla ogni
      // 15 cm, sufficiente per muri e pilastri e molto più economico. Bracci
      // assiali storici; se falliscono, il diametro perpendicolare alla
      // direzione reale del tratto (disco del tubo) può ancora stare dentro.
      if (
        !samples.every((point, index) => {
          if (point.y < hoseRadius) return false;
          if (index % 3 !== 0 || nearCollarStrict(point)) return true;
          const axial =
            segmentInsideFloor(
              { x: point.x - hoseRadius, y: point.z },
              { x: point.x + hoseRadius, y: point.z },
              polygons,
            ) &&
            segmentInsideFloor(
              { x: point.x, y: point.z - hoseRadius },
              { x: point.x, y: point.z + hoseRadius },
              polygons,
            );
          if (axial) return true;
          if (nearCollar(point)) {
            planRelaxed = true;
            return true;
          }
          const prev = samples[Math.max(0, index - 1)],
            next = samples[Math.min(samples.length - 1, index + 1)];
          let dx = next.x - prev.x,
            dz = next.z - prev.z;
          const len = Math.hypot(dx, dz);
          if (len < 1e-9) return false;
          dx /= len;
          dz /= len;
          const px = -dz * hoseRadius,
            pz = dx * hoseRadius;
          if (
            segmentInsideFloor(
              { x: point.x - px, y: point.z - pz },
              { x: point.x + px, y: point.z + pz },
              polygons,
            )
          ) {
            planRelaxed = true;
            return true;
          }
          return false;
        })
      ) {
        return;
      }
      if (
        !samples.slice(1).every((point, i) => {
          if (nearCollarStrict(samples[i]) || nearCollarStrict(point))
            return true;
          if (
            segmentInsideFloor(
              { x: samples[i].x, y: samples[i].z },
              { x: point.x, y: point.z },
              polygons,
            )
          )
            return true;
          if (nearCollar(samples[i]) || nearCollar(point)) {
            planRelaxed = true;
            return true;
          }
          return false;
        })
      ) {
        return;
      }
      // Forcina storica: registrata solo dopo i controlli plan, e solo per
      // candidati costruiti con le regole storiche. Quelli nati dai drop
      // estesi o senza punti-lead proseguono e finiscono nei bucket
      // rilassati; una forcina fuori poligono muore qui e non scavalca
      // relaxedFallback nella scelta finale.
      if (hairpin(points, from, to) && !dropsRelaxed && !leadStripped) {
        if (!hairpinFallback || cost < hairpinFallback.cost)
          hairpinFallback = { points, length, cost };
        return;
      }
      const candidate = { points, length, cost, score };
      const trace = rounded.curve.getSpacedPoints(
        Math.min(
          4096,
          Math.max(2, Math.ceil(length / Math.max(0.04, hoseRadius / 2))),
        ),
      );
      // Fra due curve di pari lunghezza vince quella che non attraversa un
      // corpo: il percorso proposto non nasce già in collisione.
      const bodyHit = crossesBody(trace, hoseRadius, volumes, startIds, endIds);
      const hoseHit = crossesHoses(
        rounded.curve.getSpacedPoints(Math.max(8, Math.ceil(length / 0.06))),
        hoseRadius,
        prior,
      );
      // Classificazione: tetto forato conta come corpo colpito (fallbackHoseFree).
      // Ammissioni rilassate (drop oltre il tetto storico, esenzione collare
      // allargata, braccio perpendicolare), «U» sul collare in collisione (E8)
      // e ultimo tratto che torna indietro in collisione (E9) non si
      // scartano più, ma vanno nei bucket relaxedFallback/strippedFallback:
      // scelti solo se nessun bucket storico ha ricevuto nulla, così le
      // geometrie già presenti non si spostano e un percorso in collisione
      // segnalata resta presente quando è l'unica traccia.
      const relaxedHit = dropsRelaxed || planRelaxed;
      const effectiveBodyHit = bodyHit || roofHit || relaxedHit;
      const loopHit =
        !allowLoops &&
        (((bodyHit || hoseHit) && loopsAtStart(points, start)) ||
          (hoseHit && loopsAtEnd(points, end)));
      const registerRelaxed = () => {
        if (!relaxedFallback || candidate.cost < relaxedFallback.cost)
          relaxedFallback = candidate;
      };
      const registerStripped = () => {
        if (!strippedFallback || candidate.cost < strippedFallback.cost)
          strippedFallback = candidate;
      };
      const last = plan.at(-1),
        before = plan.at(-2);
      const endTurnsBack =
        !!last &&
        !!before &&
        (last.x - before.x) * (to.x - last.x) +
          (last.y - before.y) * (to.y - last.y) <
          -1e-6;
      if (endTurnsBack) {
        if (!effectiveBodyHit && !hoseHit && !leadStripped && !loopHit)
          cleanTurn.unshift(candidate);
        else if (leadStripped) registerStripped();
        else registerRelaxed();
        return;
      }
      if (leadStripped) registerStripped();
      else if (loopHit || relaxedHit) registerRelaxed();
      else {
        candidates.push(candidate);
        // shortcut: solo per i plenum in un finto pilastro, dove il vuoto non
        // basta al tubo tondo; altrove cambierebbe percorsi che oggi vanno bene.
        if (
          casingLevel != null &&
          bodyHit &&
          !hoseHit &&
          !roofHit &&
          (!squeezedClean || candidate.cost < squeezedClean.cost) &&
          !crossesBody(
            trace,
            flexibleDuctSquashedRadiusM(diameterMm, flexibleProductId),
            volumes,
            startIds,
            endIds,
          )
        )
          squeezedClean = candidate;
        if (!effectiveBodyHit) {
          if (!hoseHit) {
            if (!clean.length || score < clean[0].score) clean.unshift(candidate);
            else clean.push(candidate);
          } else if (!hoseTouching || candidate.cost < hoseTouching.cost)
            hoseTouching = candidate;
        } else if (
          // Anche senza un percorso pulito il tubo non deve intrecciarsi
          // con gli altri: meglio un corpo sfiorato che due canali incrociati.
          !hoseHit &&
          (!fallbackHoseFree || candidate.cost < fallbackHoseFree.cost)
        )
          fallbackHoseFree = candidate;
      }
    };
    // Si prova prima il percorso diretto (nessuno spostamento laterale): se è pulito è
    // anche il più corto, e si evitano le altre otto combinazioni di curve.
    // Il flessibile deve uscire dritto dal collare e girare solo dopo. Prima lo
    // scostamento laterale si applicava direttamente al punto di sgancio, quindi
    // il tubo partiva già obliquo e la curva stretta sul collare diventava un
    // cappio (la «S» che si vedeva in vista 3D).
    const straightOut = (
      point: RoutePoint,
      away: Point,
      offset: number,
    ): RoutePoint[] => {
      if (!offset) return [];
      const dx = point.x - away.x,
        dy = point.y - away.y,
        length = Math.hypot(dx, dy);
      if (length < 1e-6) return [];
      const run = Math.abs(offset);
      return [
        {
          x: point.x + (dx / length) * run,
          y: point.y + (dy / length) * run,
          elevationM: point.elevationM,
        },
      ];
    };
    offsets: for (const sourceOffset of [0, -2 * lead, 2 * lead]) {
      for (const targetOffset of [0, -2 * lead, 2 * lead]) {
        if (clean.length && (sourceOffset || targetOffset)) break offsets;
        const a = {
          x: from.x + Math.cos(sourceAngle) * sourceOffset,
          y: from.y + Math.sin(sourceAngle) * sourceOffset,
        };
        const b = {
          x: to.x + Math.cos(lateralAngle) * targetOffset,
          y: to.y + Math.sin(lateralAngle) * targetOffset,
        };
        // Dalla più corta: trovata una variante pulita, le più lunghe non possono batterla.
        const planLength = (route: Point[]) =>
          route
            .slice(1)
            .reduce(
              (sum, q, i) =>
                sum + Math.hypot(q.x - route[i].x, q.y - route[i].y),
              0,
            );
        // Scarto laterale fra la corsia di partenza e il raccordo d'arrivo.
        const slip = Math.abs(
          (b.x - a.x) * Math.cos(sourceAngle) +
            (b.y - a.y) * Math.sin(sourceAngle),
        );
        const routes = [
          indoorRoute(project, terminal.floorId, a, b, polygons),
          indoorRoute(project, terminal.floorId, b, a, polygons).reverse(),
          // Corsia propria: diagonale solo se il raccordo è quasi sulla stessa
          // linea; altrimenti i due tubi si taglierebbero davanti al plenum.
          ...(!strictLane || slip < 0.05 ? [[a, b]] : []),
        ].sort((x, y) => planLength(x) - planLength(y));
        // Con altri tubi già tracciati (o col ventaglio richiesto) si provano
        // anche corsie parallele.
        if ((prior.length || fanRouting) && !strictLane) {
          // Corsia assegnata allo stacco macchina: due rami vicini non devono
          // scegliere tutti la stessa linea. Il segno e la distanza vengono
          // dalla posizione reale dello stacco rispetto al centro del plenum.
          const source = machinePlenum(project, systemId, terminal.use);
          if (source) {
            const wx = Math.cos(source.rotation),
              wy = Math.sin(source.rotation),
              along =
                (start.x - source.position.x) * wx +
                (start.y - source.position.y) * wy;
            if (Math.abs(along) > 0.05) {
              // Corsia uguale allo stacco: il ramo scende dritto sulla propria
              // linea. Una corsia più larga dello stacco piega il tubo verso il
              // vicino e i due si toccano lungo il corridoio.
              const laneShift = Math.max(-0.6, Math.min(0.6, along));
              const length = Math.hypot(b.x - a.x, b.y - a.y);
              if (length > 0.5) {
                // Corsia lungo l'asse largo del plenum macchina.
                const mid = {
                  x: (a.x + b.x) / 2 + wx * laneShift,
                  y: (a.y + b.y) / 2 + wy * laneShift,
                };
                routes.unshift([
                  ...indoorRoute(project, terminal.floorId, a, mid, polygons),
                  ...indoorRoute(
                    project,
                    terminal.floorId,
                    mid,
                    b,
                    polygons,
                  ).slice(1),
                ]);
              }
            }
          }
          for (const shift of [0.15, -0.15, 0.3, -0.3, 0.45, -0.45])
            for (const base of routes.slice(0, 2)) {
              const lane =
                laneShifted(base, shift) ?? straightLane(base, shift);
              if (lane) routes.push(lane);
            }
        }
        for (const { route, profile } of routes.flatMap((item) =>
          profiles.map((kind) => ({ route: item, profile: kind })),
        )) {
          if (route.length < 2) continue;
          // Punti fitti: la quota cambia dove cambia la stanza, non a metà rampa.
          const shapedBase = densifyPlan(route);
          const shapedVariants: Point[][] = [shapedBase];
          for (const shaped of shapedVariants) {
            const shapedTyped =
              profile === "late"
                ? lateDescent(shaped)
                : profile === "bump"
                  ? bumpedRoute(shaped)
                  : profile === "rise"
                    ? lateAscent(shaped)
                    : profile === "flat"
                      ? to.elevationM >= from.elevationM
                        ? lateAscent(shaped)
                        : lateDescent(shaped)
                      : profile.startsWith("climb:")
                        ? // Salita dolce dal vuoto, completata prima del collare: la
                          // curva che scende nel cavedio deve arrivare in piano.
                          // Il raccordo d'uscita resta orizzontale: il tubo deve
                          // lasciare il collare dritto (e il percorso congelato
                          // deve poter essere ricostruito tale e quale).
                          shaped.map((point, i) => {
                            const level = Number(profile.slice(6));
                            if (
                              Math.hypot(point.x - from.x, point.y - from.y) <=
                              0.02
                            )
                              return { ...point, elevationM: from.elevationM };
                            const ramp = Math.min(
                              1,
                              i / Math.max(1, (shaped.length - 1) * 0.6),
                            );
                            return {
                              ...point,
                              elevationM: inVoidAbove(
                                from.elevationM +
                                  (level - from.elevationM) * ramp,
                                point,
                              ),
                            };
                          })
                        : profile.startsWith("rest:")
                          ? shaped.map((point) => ({
                              ...point,
                              elevationM: inVoidAbove(
                                Math.max(
                                  Number(profile.slice(5)),
                                  from.elevationM,
                                ),
                                point,
                              ),
                            }))
                          : shaped.map((point, i) => ({
                              ...point,
                              elevationM: inVoid(
                                from.elevationM +
                                  ((to.elevationM - from.elevationM) * i) /
                                    Math.max(1, shaped.length - 1),
                                point,
                              ),
                            }));
            const points = withoutRepeats([
              start,
              leadInVoid(from, sourceSide),
              ...straightOut(leadInVoid(from, sourceSide), start, sourceOffset),
              ...shapedTyped,
              ...straightOut(leadInVoid(to, targetSide), end, targetOffset),
              leadInVoid(to, targetSide),
              end,
            ]);
            // Penalità quota solo per i profili che salgono dal vuoto (bump e
            // climb): gli altri profili storici non cambiano punteggio.
            const extraCost =
              profile === "bump"
                ? heightPenalty(shapedTyped, bumpBase) * 0.8
                : profile.startsWith("climb:") && casingLevel != null
                  ? heightPenalty(shapedTyped, casingLevel) * 1.6
                  : 0;
            tryPoints(points, shaped, extraCost);
          }
        }
      }
    }
    // Un percorso pulito ma molto più lungo del diretto è un cappio: la ricerca
    // in quota deve poterlo battere anche nel tier stretto, altrimenti il primo
    // giro «pulito» attorno a un corpo resta per sempre l'unico candidato.
    const straightSpan = Math.hypot(to.x - from.x, to.y - from.y);
    const bestCleanCost = clean.length
      ? Math.min(...clean.map((item) => item.cost))
      : Infinity;
    const looped = bestCleanCost > straightSpan + 0.5;
    // Il ripiego in quota serve soprattutto quando il vuoto sopra i muri
    // divisori è unico (tier rilassato): nel tier stretto i muri a tutta altezza
    // lo renderebbero quasi sempre inutile e costoso.
    const laneOffsets = strictLane
      ? [0]
      : prior.length
        ? [0, 0.22, -0.22]
        : [0];
    const routeInHeight = (
      lane: number,
      lowCost?: (elevationM: number) => number,
      extraCost = 0,
    ) => {
      const dx = to.x - from.x,
        dy = to.y - from.y,
        span = Math.hypot(dx, dy) || 1,
        nx = -dy / span,
        ny = dx / span;
      const laneFrom = {
          ...from,
          x: from.x + nx * lane,
          y: from.y + ny * lane,
        },
        laneTo = { ...to, x: to.x + nx * lane, y: to.y + ny * lane };
      const inHeight = layeredPath({
        polygons,
        start: laneFrom,
        end: laneTo,
        spanAt,
        obstacles: volumes.flatMap((body) =>
          "triangles" in body
            ? []
            : [
                {
                  deviceId: body.deviceId,
                  minX: body.bounds.min.x,
                  minY: body.bounds.min.z,
                  minZ: body.bounds.min.y,
                  maxX: body.bounds.max.x,
                  maxY: body.bounds.max.z,
                  maxZ: body.bounds.max.y,
                },
              ],
        ),
        radius: hoseRadius,
        // 10 cm quando i tubi da evitare sono pochi: con 20 cm le corsie
        // possibili erano solo 0,188 o 0,388 e quella da 0,22 non esisteva.
        cell: prior.length <= 2 ? 0.1 : 0.2,
        startIds,
        endIds,
        lowCost,
        tubes: prior.map((hose) => ({
          points: hose.points.map((point) => ({
            x: point.x,
            y: point.y,
            z: point.z,
          })),
          radius: hose.radius,
        })),
      });
      if (!inHeight || inHeight.length < 2) return;
      const shaped = inHeight.map((point) => ({
        x: point.x,
        y: point.y,
        elevationM: inVoid(point.elevationM, point),
      }));
      // La corsia (`lane`) sposta il tracciato in quota di lato: con lane ≠ 0 il
      // percorso non parte né arriva più sulla bocca del collare, e chiudere
      // direttamente sulla bocca faceva entrare il tubo obliquo (collare che
      // sbuca da un lato, tubo «non collegato»). Il raccordo assiale si aggiunge
      // solo quando il tracciato termina davvero fuori asse.
      const offAxis = (point: RoutePoint, collar: RoutePoint) =>
        Math.hypot(
          point.x - collar.x,
          point.y - collar.y,
          point.elevationM - collar.elevationM,
        ) > 1e-3;
      tryPoints(
        withoutRepeats([
          start,
          ...(offAxis(shaped[0], from) ? [leadInVoid(from, sourceSide)] : []),
          ...shaped,
          ...(offAxis(shaped.at(-1)!, to) ? [leadInVoid(to, targetSide)] : []),
          end,
        ]),
        inHeight.map((point) => ({ x: point.x, y: point.y })),
        extraCost,
      );
    };
    // In corsia propria la ricerca in quota non serve: farebbe salire il tubo
    // sopra il gemello per poi ridiscendere obliquo sul collare.
    if (
      !(strictLane && clean.length) &&
      ((voidPartitions && (prior.length || !clean.length)) || looped)
    ) {
      for (const lane of laneOffsets) {
        routeInHeight(lane);
        if (clean.length && !looped) break;
      }
    }
    // Corsia a terra: ultima risorsa, con sovrapprezzo. Il pavimento non è un
    // ostacolo modellato (gli arredi non lo sono), quindi la banda bassa tiene
    // il tubo dentro la stanza e la salita al terminale resta sull'ultimo
    // tratto; se il vuoto offre un percorso pulito questo non viene nemmeno
    // calcolato, così il pavimento non vince mai per pochi centimetri.
    if (!clean.length) {
      const floorTop = hoseRadius + 0.12;
      for (const lane of laneOffsets)
        routeInHeight(lane, (z) => (z <= floorTop ? 0.9 : 0), 1.2);
    }
    const bestClean = clean.toSorted((a, b) => a.score - b.score)[0];
    const bestTurn = cleanTurn.toSorted((a, b) => a.score - b.score)[0];
    const bestCandidate = candidates.toSorted((a, b) => a.cost - b.cost)[0];
    if (
      bestClean &&
      (!bestRouteClean || bestClean.score < bestRouteClean.score)
    )
      bestRouteClean = {
        points: bestClean.points,
        cost: bestClean.cost,
        score: bestClean.score,
        length: bestClean.length,
        span: straightSpan,
      };
    if (bestTurn && (!bestRouteTurn || bestTurn.score < bestRouteTurn.score))
      bestRouteTurn = {
        points: bestTurn.points,
        cost: bestTurn.cost,
        score: bestTurn.score,
        length: bestTurn.length,
        span: straightSpan,
      };
    if (bestCandidate && (!fallback || bestCandidate.cost < fallback.cost))
      fallback = bestCandidate;
  }
  // Il ramo diretto "torna indietro" sul collare: si accetta solo se il
  // percorso pulito vero è un cappio (più lungo del diretto di mezzo metro).
  const cleanIsLoop =
    !!bestRouteClean && bestRouteClean.length > bestRouteClean.span + 0.5;
  if (
    bestRouteClean &&
    (!bestRouteTurn ||
      !cleanIsLoop ||
      bestRouteClean.length <= bestRouteTurn.length + 0.3)
  )
    return {
      points: bestRouteClean.points,
      clean: true,
      bodyClear: true,
      cost: bestRouteClean.cost,
    };
  if (bestRouteTurn)
    return {
      points: bestRouteTurn.points,
      clean: true,
      bodyClear: true,
      cost: bestRouteTurn.cost,
    };
  // Senza un percorso pulito: prima si evitano gli incroci fra tubi, poi i corpi.
  const chosen =
    fallbackHoseFree ??
    hoseTouching ??
    fallback ??
    hairpinFallback ??
    relaxedFallback ??
    strippedFallback;
  return {
    points: chosen?.points ?? [],
    clean: false,
    bodyClear: chosen === hoseTouching,
    cost: chosen?.cost ?? Infinity,
    squeezed: squeezedClean?.points,
  };
}

/**
 * Fitta la traccia in pianta: le quote si decidono punto per punto, quindi una
 * rampa lunga deve avere punti anche a metà tratta per rispettare il
 * controsoffitto più basso della stanza che attraversa.
 */
function densifyPlan(points: Point[], step = 0.35): Point[] {
  if (points.length < 2) return points;
  const result: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      length = Math.hypot(b.x - a.x, b.y - a.y),
      count = Math.max(1, Math.ceil(length / step));
    for (let k = 1; k < count; k++)
      result.push({
        x: a.x + ((b.x - a.x) * k) / count,
        y: a.y + ((b.y - a.y) * k) / count,
      });
    result.push(b);
  }
  return result;
}
/** Toglie i punti consecutivi coincidenti: lasciano tratti di lunghezza nulla nel tubo. */
function withoutRepeats(points: RoutePoint[]): RoutePoint[] {
  return points.filter(
    (point, i) =>
      i === 0 ||
      Math.hypot(
        point.x - points[i - 1].x,
        point.y - points[i - 1].y,
        point.elevationM - points[i - 1].elevationM,
      ) > 1e-6,
  );
}

/** Sezione rettangolare equivalente allo stacco circolare, con proporzione 2:1. */
export function rectangularSection(diameterMm: number) {
  const heightMm = Math.max(
    60,
    Math.ceil(
      (Math.sqrt((Math.PI * (diameterMm / 1000) ** 2) / 4 / 2) * 1000) / 10,
    ) * 10,
  );
  return { widthMm: Math.max(100, heightMm * 2), heightMm };
}

export function routeBelowTerminals(
  project: Project,
  floorId: string,
  points: RoutePoint[],
  terminalIds: string[],
  radiusM: number,
): RoutePoint[] {
  if (points.length < 2) return points;
  let elevation = Math.min(...points.map((point) => point.elevationM));
  let crossing = false;
  for (const terminal of project.airTerminals) {
    if (
      terminal.floorId !== floorId ||
      terminalIds.includes(terminal.id) ||
      terminal.elevationM === null ||
      needsTerminalReconfiguration(terminal)
    )
      continue;
    const footprint = footprintCorners(
      terminal.position,
      airTerminalFaceWidthMm(terminal) / 1000 + radiusM * 2,
      (terminal.mounting === "ceiling"
        ? terminal.heightMm
        : (terminal.depthMm ?? 0)) /
        1000 +
        radiusM * 2,
      terminal.rotation,
    );
    const bottom =
      terminal.elevationM -
      (terminal.mounting === "wall" ? terminal.heightMm / 2000 : 0);
    const limit = bottom - radiusM - 0.02;
    if (
      !points.slice(1).some((end, i) => {
        const start = points[i];
        if (Math.max(start.elevationM, end.elevationM) <= limit) return false;
        return (
          pointInPolygon(start, footprint) ||
          pointInPolygon(end, footprint) ||
          footprint.some((corner, j) => {
            const next = footprint[(j + 1) % footprint.length];
            const hit = lineIntersection(start, end, corner, next);
            return hit
              ? onSegment(hit, start, end) && onSegment(hit, corner, next)
              : onSegment(corner, start, end) || onSegment(next, start, end);
          })
        );
      })
    )
      continue;
    crossing = true;
    elevation = Math.min(elevation, limit);
  }
  if (!crossing) return points;
  return [
    points[0],
    ...points.map((point) => ({ ...point, elevationM: elevation })),
    points.at(-1)!,
  ];
}

/**
 * Percorso congelato da un calcolo precedente: `waypoints` è già la sequenza
 * esatta fra le due bocche, raccordi compresi, quindi non va ricostruito.
 */
function frozenRoute(
  duct: Duct,
  start: RoutePoint,
  end: RoutePoint,
): RoutePoint[] | null {
  return duct.decisionOrigin === "calculated" && duct.waypoints.length
    ? [start, ...duct.waypoints, end]
    : null;
}

/**
 * Il percorso congelato arriva dritto nei due collari? Se l'ultimo (o il primo)
 * tratto è obliquo, il tubo entra di traverso nel plenum, tocca il corpo e
 * sembra in collisione. In quel caso il percorso si rifà con i raccordi di
 * collare: un tratto dritto di margine prima di ogni bocca.
 */
function frozenRouteStraight(
  project: Project,
  duct: Duct,
  terminal: Project["airTerminals"][number],
  points: RoutePoint[],
  start: RoutePoint,
  end: RoutePoint,
  targetPortIndex: number,
): boolean {
  if (points.length < 3) return false;
  const leads = flexibleCollarLeads(
    project,
    duct.systemId,
    terminal,
    start,
    end,
    duct.diameterMm ?? 160,
    1.1,
    targetPortIndex,
    1.1,
  );
  if (!leads) return false;
  const straight = (
    fromA: RoutePoint,
    toA: RoutePoint,
    fromB: RoutePoint,
    toB: RoutePoint,
  ) => {
    const ax = toA.x - fromA.x,
      ay = toA.y - fromA.y,
      az = toA.elevationM - fromA.elevationM;
    const bx = toB.x - fromB.x,
      by = toB.y - fromB.y,
      bz = toB.elevationM - fromB.elevationM;
    const la = Math.hypot(ax, ay, az),
      lb = Math.hypot(bx, by, bz);
    return (
      la > 0.05 &&
      lb > 0.05 &&
      (ax * bx + ay * by + az * bz) / (la * lb) > 0.985
    );
  };
  // Il calcolo automatico alza il raccordo alla quota del vuoto: in pianta il
  // punto resta quello del raccordo, anche se in quota la rampa parte subito.
  // La direzione resta però quella del collare (mai un ingresso verticale).
  const atLead = (point: RoutePoint, lead: RoutePoint, anchor: RoutePoint) => {
    if (Math.hypot(point.x - lead.x, point.y - lead.y) > 0.03) return false;
    const ax = point.x - anchor.x,
      ay = point.y - anchor.y,
      az = point.elevationM - anchor.elevationM;
    const bx = lead.x - anchor.x,
      by = lead.y - anchor.y,
      bz = lead.elevationM - anchor.elevationM;
    const la = Math.hypot(ax, ay, az),
      lb = Math.hypot(bx, by, bz);
    return (
      la > 1e-6 && lb > 1e-6 && (ax * bx + ay * by + az * bz) / (la * lb) >= 0.7
    );
  };
  return (
    (straight(start, points[1], start, leads.from) ||
      atLead(points[1], leads.from, start)) &&
    (straight(points[points.length - 2], end, leads.to, end) ||
      atLead(points[points.length - 2], leads.to, end))
  );
}

export function airConnectionRoutes(project: Project, floorId: string) {
  // I tubi salvati e quelli già proposti sono ostacoli per i successivi.
  const prior = priorHoses(project, floorId);
  return project.airTerminals.flatMap((terminal) => {
    if (
      terminal.floorId !== floorId ||
      !terminal.systemId ||
      terminal.elevationM === null ||
      needsTerminalReconfiguration(terminal) ||
      project.ducts?.some((d) => d.terminalId === terminal.id)
    )
      return [];
    const plenum = terminalPlenum(project, terminal);
    if (!plenum) return [];
    return attachedPlenumPorts(project, plenum).flatMap((end, index) => {
      const start = machineDuctStart(
        project,
        terminal.systemId!,
        terminal.id,
        index,
      );
      if (!start) return [];
      const points = flexibleConnectionRoute(
        project,
        terminal.systemId!,
        terminal,
        start,
        end,
        end.diameterMm,
        index,
        undefined,
        prior,
      );
      const below = routeBelowTerminals(
        project,
        floorId,
        points,
        [terminal.id],
        flexibleDuctOuterRadiusM(end.diameterMm),
      );
      const trace = hoseTrace(below, end.diameterMm);
      if (trace) prior.push(trace);
      return [
        {
          terminalId: terminal.id,
          portIndex: index,
          diameterMm: end.diameterMm,
          end,
          points: terminal.use === "return" ? below.reverse() : below,
        },
      ];
    });
  });
}
export function plenumLocalToPlan(
  plenum: Plenum,
  local: [number, number, number],
): RoutePoint {
  const forward = local[2] - plenum.depthMm / 2000;
  return {
    x:
      plenum.position.x +
      local[0] * Math.cos(plenum.rotation) -
      forward * Math.sin(plenum.rotation),
    y:
      plenum.position.y +
      local[0] * Math.sin(plenum.rotation) +
      forward * Math.cos(plenum.rotation),
    elevationM: (plenum.elevationM ?? 2) + local[1],
  };
}

/**
 * Percorsi già calcolati, per versione del progetto. La scena li chiede da nove
 * punti diversi (pannello canali, pianta, 3D, collisioni, controlli, dossier) e
 * senza memoria ogni punto rifaceva tutto: era il blocco di secondi della UI.
 *
 * La chiave comprende i campi del canale che cambiano il percorso senza cambiare
 * l'oggetto: `syncAttachedPlenums` aggiorna `diameterMm` sul canale esistente,
 * quindi con la sola identità dell'oggetto si sarebbe restituito un percorso
 * vecchio con il diametro nuovo.
 */
const routeCache = new WeakMap<Project, Map<string, RoutePoint[]>>();

function routeKey(project: Project, duct: Duct) {
  // La cache è per identità dell'oggetto, ma i campi del canale cambiano sul
  // posto (`syncAttachedPlenums` riscrive diametro e waypoint): la chiave deve
  // coprire tutto ciò che cambia il percorso, waypoint compresi. Array
  // serializzato: un `join` collide se un campo contiene il separatore.
  // shortcut: hash a 32 bit dei waypoint, collisione ~1/2^32 per modifica;
  // passare ai waypoint arrotondati in chiaro se un percorso stantio capita.
  let waypointHash = 0;
  for (const point of duct.waypoints)
    for (const value of [point.x, point.y, point.elevationM])
      waypointHash = (waypointHash * 31 + Math.round(value * 1e6)) | 0;
  // Anche le opzioni di percorso dei plenum entrano nella chiave: lette in
  // `computeDuctRoute` dal plenum del canale e dal plenum macchina che lo
  // serve, cambiano sul posto come il diametro. Risolte come lì.
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find(
    (item) => item.id === duct.terminalId,
  );
  const machineBody =
    plenum?.attachmentId && terminal
      ? machinePlenum(project, duct.systemId, terminal.use)
      : null;
  const plenumKey = (
    body: typeof plenum | typeof machineBody,
  ) =>
    body
      ? [
          body.fanRouting ?? null,
          body.fewestHoles ?? null,
          body.routeRoomIds ?? null,
          body.preferSameRoom ?? null,
          body.roomId ?? null,
        ]
      : null;
  return JSON.stringify([
    duct.id,
    duct.reverseMachinePorts,
    duct.machinePort,
    duct.kind,
    duct.diameterMm,
    duct.routing,
    duct.flexibleProductId,
    duct.branchId,
    duct.terminalId,
    duct.plenumId,
    duct.systemId,
    duct.decisionOrigin,
    duct.locked,
    duct.waypoints.length,
    waypointHash,
    plenumKey(plenum),
    plenumKey(machineBody),
  ]);
}

/**
 * Difficoltà di un ramo: i rami lunghi dalla macchina alle bocchette lontane
 * hanno meno spazio e vanno tracciati per primi. Gli altri li evitano, invece
 * di costringere il ramo lungo a un ripiego già in collisione.
 */
function branchPriority(project: Project, duct: Duct): number {
  const terminal = duct.terminalId
    ? project.airTerminals.find((t) => t.id === duct.terminalId)
    : undefined;
  const plenum = project.plenums.find((p) => p.id === duct.plenumId);
  const unit = project.hvacSystems.find((s) => s.id === duct.systemId)
    ?.indoorUnits[0];
  if (terminal && unit)
    return Math.hypot(
      terminal.position.x - unit.position.x,
      terminal.position.y - unit.position.y,
    );
  if (terminal && plenum) {
    // La macchina può non essere salvata fra le unità interne: vale la
    // distanza dal suo plenum. `attachmentId` è l'id della macchina o della
    // bocchetta, mai quello dell'impianto.
    const source = machinePlenum(project, duct.systemId, terminal.use);
    if (source)
      return Math.hypot(
        terminal.position.x - source.position.x,
        terminal.position.y - source.position.y,
      );
  }
  return 0;
}

/**
 * Distanza in pianta stacco del plenum della bocchetta → macchina.
 * A parità di terminale (stessa priorità) l'indice dello stacco è arbitrario:
 * lo stacco più vicino va tracciato per primo nella corsia bassa, l'altro si
 * impila sopra il suo ingombro invece di scendere addosso al pannello.
 */
function stubMachineDistance(project: Project, duct: Duct): number {
  const terminal = duct.terminalId
    ? project.airTerminals.find((t) => t.id === duct.terminalId)
    : undefined;
  if (!terminal) return 0;
  const body = terminalPlenum(project, terminal);
  if (!body) return 0;
  const index = Number(duct.branchId?.split(":").at(-1) ?? 0);
  let portIndex = index;
  if (duct.plenumId !== body.id) {
    const plenum = project.plenums.find((p) => p.id === duct.plenumId);
    const port = plenum
      ? placedPlenumGeometry(project, plenum)?.ports.find(
          (item) => item.branch.id === duct.branchId,
        )
      : undefined;
    portIndex = port?.branch.terminalPortIndex ?? index;
  }
  const end = attachedPlenumPorts(project, body)[portIndex];
  if (!end) return 0;
  // Senza unità interne `machinePlenum` non ha un corpo da cui partire:
  // vale il plenum macchina salvato (stesso impianto e lato, non agganciato
  // a una bocchetta); senza nessuno dei due la distanza non esiste e i due
  // stacchi restano pari merito (decide il suffisso del branchId).
  const machine =
    project.hvacSystems
      .find((system) => system.id === duct.systemId)
      ?.indoorUnits[0]?.position ??
    project.plenums.find(
      (plenum) =>
        plenum.systemId === duct.systemId &&
        plenum.use === terminal.use &&
        !plenum.directTerminalId &&
        !project.airTerminals.some((t) => t.id === plenum.attachmentId),
    )?.position;
  if (!machine) return 0;
  return Math.hypot(end.x - machine.x, end.y - machine.y);
}

/** Ordine geometrico stabile: non dipende dagli id casuali di un progetto nuovo. */
function branchKey(project: Project, duct: Duct): number[] {
  const terminal = duct.terminalId
    ? project.airTerminals.find((t) => t.id === duct.terminalId)
    : undefined;
  return [
    terminal?.position.x ?? 0,
    terminal?.position.y ?? 0,
    stubMachineDistance(project, duct),
    Number(duct.branchId?.split(":").at(-1) ?? 0),
    duct.waypoints.length,
  ];
}
function compareKeys(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (Math.abs(difference) > 1e-9) return difference;
  }
  return 0;
}

/**
 * Tubi flessibili salvati che sono ostacoli per quello indicato (o per una
 * proposta): prima i rami più difficili, così i lunghi non nascono già contro
 * un ramo corto tracciato per primo.
 */
function priorHoses(
  project: Project,
  floorId: string,
  beforeDuctId?: string,
): HoseTrace[] {
  const current = project.ducts?.find((duct) => duct.id === beforeDuctId);
  // Priorità e chiave costano (stacchi, geometrie plenum): una volta per
  // canale in questa chiamata, riusate da filtro e ordinamento.
  const memo = new Map<string, { priority: number; key: number[] }>();
  const info = (duct: Duct) => {
    let value = memo.get(duct.id);
    if (!value)
      memo.set(
        duct.id,
        (value = {
          priority: branchPriority(project, duct),
          key: branchKey(project, duct),
        }),
      );
    return value;
  };
  const currentInfo = current ? info(current) : null;
  const ordered = (project.ducts ?? [])
    .filter(
      (other) =>
        other.id !== beforeDuctId &&
        other.kind === "flexible" &&
        other.terminalId &&
        project.plenums.find((p) => p.id === other.plenumId)?.floorId ===
          floorId &&
        (!currentInfo ||
          info(other).priority > currentInfo.priority ||
          (info(other).priority === currentInfo.priority &&
            compareKeys(info(other).key, currentInfo.key) < 0)),
    )
    .sort(
      (a, b) =>
        info(b).priority - info(a).priority ||
        compareKeys(info(a).key, info(b).key),
    );
  const list: HoseTrace[] = [];
  for (const other of ordered) {
    const trace = hoseTrace(
      ductRoute(project, other),
      other.diameterMm ?? 160,
      other.flexibleProductId,
    );
    if (trace) list.push(trace);
  }
  return list;
}

/**
 * Il percorso salvato di un flessibile attraversa un corpo o un altro tubo?
 * Usa gli stessi controlli della ricerca automatica (corpi, controsoffitti,
 * altri flessibili) senza ricostruire tutta la scena: serve all'heal dei
 * percorsi manuali rimasti da una posa precedente.
 */
export function ductPathHits(
  project: Project,
  duct: Duct,
  /** Percorso candidato già calcolato (revisione): se assente si usa quello salvato. */
  pointsOverride?: RoutePoint[],
  /** Tubi da evitare al posto dei priori naturali (tutti, per la revisione). */
  priorsOverride?: HoseTrace[],
): boolean {
  if (duct.kind !== "flexible") return false;
  reviewDuctRoutes(project);
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
  if (!plenum || !terminal) return false;
  const points = pointsOverride ?? ductRoute(project, duct);
  if (points.length < 2) return false;
  const diameterMm = duct.diameterMm ?? 160;
  const rounded = flexibleDuctCurve(points, diameterMm, duct.flexibleProductId);
  // Un tracciato manuale che non si riesce nemmeno a curvare è da correggere,
  // non da conservare.
  if (!rounded) return true;
  const radius = flexibleDuctOuterRadiusM(diameterMm, duct.flexibleProductId);
  const length = rounded.curve.getLength();
  const source = machinePlenum(project, duct.systemId, terminal.use);
  const target = terminalPlenum(project, terminal);
  const startIds = [
    source?.id,
    ...(project.hvacSystems
      .find((s) => s.id === duct.systemId)
      ?.indoorUnits.map((u) => u.id) ?? []),
  ].filter((id): id is string => !!id);
  const endIds = [
    target?.id,
    terminal.id,
    terminal.wallId,
    terminal.ceilingBandId,
  ].filter((id): id is string => !!id);
  const volumes = [
    ...routingBodies(project, plenum.floorId, true),
    ...rigidDuctVolumes(project, plenum.floorId, duct.id),
    ...ceilingSurfaces(project, plenum.floorId),
  ];
  const trace = rounded.curve.getSpacedPoints(
    Math.min(4096, Math.max(2, Math.ceil(length / Math.max(0.04, radius / 2)))),
  );
  if (
    crossesBody(
      trace,
      flexibleDuctSquashedRadiusM(diameterMm, duct.flexibleProductId),
      volumes,
      startIds,
      endIds,
    )
  )
    return true;
  return crossesHoses(
    rounded.curve.getSpacedPoints(Math.max(8, Math.ceil(length / 0.06))),
    radius,
    priorsOverride ?? priorHoses(project, plenum.floorId, duct.id),
  );
}

/** Endpoints derive from the shared objects; only operator waypoints are saved. */
export function ductRoute(
  project: Project,
  duct: Duct,
  suppliedGeometry?: ReturnType<typeof placedPlenumGeometry>,
): RoutePoint[] {
  if (suppliedGeometry !== undefined || duct.kind !== "flexible")
    return computeDuctRoute(project, duct, suppliedGeometry);
  let perDuct = routeCache.get(project);
  if (!perDuct) routeCache.set(project, (perDuct = new Map()));
  const key = routeKey(project, duct);
  let route = perDuct.get(key);
  if (!route) {
    route = computeDuctRoute(project, duct);
    // Vuoto non si mette in cache: un oggetto progetto mutato sul posto (stessa
    // identità) deve vedere la route appena comparsa alla chiamata successiva.
    if (route.length) perDuct.set(key, route);
  }
  // Copia dei punti: chi riceve il percorso può modificarlo senza toccare la memoria.
  return route.map((point) => ({ ...point }));
}

type RoutePlenum = Pick<
  Project["plenums"][number],
  "routeRoomIds" | "preferSameRoom" | "roomId" | "fanRouting"
>;

export type DuctEndpoints = {
  start: RoutePoint;
  /** Fine del tratto dritto in uscita dal collare di partenza. */
  from: RoutePoint;
  to: RoutePoint;
  end: RoutePoint;
  startIds: string[];
  endIds: string[];
  /** Percorso salvato, per i canali che non si toccano. */
  saved: RoutePoint[];
};

/** Collari e raccordi di un flessibile, con le stesse regole di `computeDuctRoute`. */
export function ductEndpoints(project: Project, duct: Duct, lead = 1.1): DuctEndpoints | null {
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find((item) => item.id === duct.terminalId);
  if (!plenum || !terminal) return null;
  let start: RoutePoint | null | undefined, end: RoutePoint | null | undefined;
  let index = 0;
  if (plenum.attachmentId && project.airTerminals.some((t) => t.id === plenum.attachmentId)) {
    index = Number(duct.branchId?.split(":").at(-1) ?? 0);
    end = attachedPlenumPorts(project, plenum)[index];
    start = machineDuctStart(project, duct.systemId, terminal.id, index, duct.reverseMachinePorts, duct.machinePort);
  } else {
    const port = placedPlenumGeometry(project, plenum)?.ports.find((p) => p.branch.id === duct.branchId);
    const body = terminalPlenum(project, terminal);
    if (!port || !body) return null;
    index = port.branch.terminalPortIndex ?? 0;
    start = plenumLocalToPlan(plenum, portMouthM(port));
    end = attachedPlenumPorts(project, body)[index];
  }
  if (!start || !end) return null;
  const diameterMm = duct.diameterMm ?? 160;
  const leads = flexibleCollarLeads(project, duct.systemId, terminal, start, end, diameterMm, lead, index);
  if (!leads) return null;
  const point = (p: RoutePoint) => ({ x: p.x, y: p.y, elevationM: p.elevationM });
  return {
    start: point(start),
    from: leads.from,
    to: leads.to,
    end: point(end),
    startIds: [leads.source.id, ...(project.hvacSystems.find((s) => s.id === duct.systemId)?.indoorUnits.map((u) => u.id) ?? [])],
    endIds: [leads.target.id, terminal.id, terminal.wallId, terminal.ceilingBandId].filter((id): id is string => !!id),
    saved: duct.routing === "manual" ? ductRoute(project, duct) : [],
  };
}

/**
 * Stacco macchina occupato da un flessibile, se il router lo può scambiare: solo
 * verso i plenum di bocchetta (lato macchina scelto da `machinePort`), e mai se
 * l'operatore ha fissato l'ordine degli stacchi.
 */
export function ductMachinePort(project: Project, duct: Duct): number | null {
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find((item) => item.id === duct.terminalId);
  if (!plenum?.attachmentId || !terminal) return null;
  if (!project.airTerminals.some((t) => t.id === plenum.attachmentId)) return null;
  if (machinePlenum(project, duct.systemId, terminal.use)?.portOrderManual) return null;
  const start = ductEndpoints(project, duct)?.start;
  if (!start) return null;
  const index = machineStarts(project, duct.systemId, terminal.id).findIndex(
    (p) => Math.hypot(p.x - start.x, p.y - start.y, p.elevationM - start.elevationM) < 1e-6,
  );
  return index < 0 ? null : index;
}

/** Catena di stanze con meno muri, se plenum o macchina chiedono «meno fori». */
export function ductFewestHoleChain(project: Project, duct: Duct): string[] | null {
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find((item) => item.id === duct.terminalId);
  if (!plenum || !terminal?.roomId || plenumRouteRooms(plenum).length) return null;
  const body = machinePlenum(project, duct.systemId, terminal.use);
  if (!(body?.fewestHoles || plenum.fewestHoles) || !body?.roomId) return null;
  return fewestWallRooms(project, plenum.floorId, body.roomId, terminal.roomId);
}

/** Ventaglio chiesto dal plenum del ramo o dal plenum macchina che lo serve. */
export function ductFanRouting(project: Project, duct: Duct): boolean {
  const plenum = project.plenums.find((item) => item.id === duct.plenumId);
  const terminal = project.airTerminals.find((item) => item.id === duct.terminalId);
  if (!plenum || !terminal) return false;
  return plenumFanRouting(machinePlenum(project, duct.systemId, terminal.use)) || plenumFanRouting(plenum);
}

/** Corpi e canali rigidi del piano: la scena che il router negoziato deve evitare. */
export function ductObstacles(project: Project, floorId: string) {
  return { boxes: [...routingBodies(project, floorId, true), ...rigidDuctVolumes(project, floorId)] };
}

/** Il corpo (o il plenum macchina che lo serve) chiede il percorso a ventaglio. */
export function plenumFanRouting(plenum: RoutePlenum | null | undefined) {
  return !!plenum?.fanRouting;
}

/** Stanze richieste da un corpo: selezione esplicita o vecchia "stessa stanza". */
export function plenumRouteRooms(
  plenum: RoutePlenum | null | undefined,
): string[] {
  return plenum?.routeRoomIds?.length
    ? plenum.routeRoomIds
    : plenum?.preferSameRoom && plenum.roomId
      ? [plenum.roomId]
      : [];
}

export function computeDuctRoute(
  project: Project,
  duct: Duct,
  suppliedGeometry?: ReturnType<typeof placedPlenumGeometry>,
  strictLane = false,
  /** Tubi da evitare al posto dei priori naturali: serve alla revisione, che riprova un ramo «da primo» o con l'ostacolo nuovo di un vicino. */
  priorsOverride?: HoseTrace[],
): RoutePoint[] {
  const plenum = project.plenums.find((pl) => pl.id === duct.plenumId);
  if (!plenum) return [];
  // Bocchetta montata sul corpo: collegamento diretto, nessun flessibile.
  if (
    duct.terminalId &&
    project.plenums.some((pl) => pl.directTerminalId === duct.terminalId)
  )
    return [];
  const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
  const restrictRooms = (body: RoutePlenum | null | undefined) =>
    plenumRouteRooms(body);
  // La restrizione impostata sul plenum macchina vale anche per i flessibili
  // che partono dai plenum delle bocchette: il plenum della bocchetta è solo
  // il raccordo di estremità, non il titolare della scelta.
  const machineBody =
    plenum.attachmentId && terminal
      ? machinePlenum(project, duct.systemId, terminal.use)
      : null;
  const selectedRooms = [
    ...new Set([...restrictRooms(plenum), ...restrictRooms(machineBody)]),
  ];
  // Gli estremi sono sempre compresi, come dice la scheda del plenum: senza la
  // stanza della bocchetta il controllo «entrambi dentro» falliva e il vincolo
  // veniva ignorato, lasciando il tubo libero di attraversare le altre stanze.
  const routeRooms = selectedRooms.length
    ? [
        ...new Set([
          ...selectedRooms,
          ...(plenum.roomId ? [plenum.roomId] : []),
          ...(machineBody?.roomId ? [machineBody.roomId] : []),
          ...(terminal?.roomId ? [terminal.roomId] : []),
        ]),
      ]
    : undefined;
  // Una stanza non chiusa (disegno in corso) non ha poligoni: tenerla
  // nell'elenco annullerebbe tutto il vincolo. Restano le altre, estremi
  // compresi, così il tubo non torna libero di girare ovunque.
  const routeRoomIds = routeRooms?.filter((id) =>
    project.rooms.some(
      (room) =>
        room.id === id &&
        room.floorId === plenum.floorId &&
        room.geometryStatus === "closed",
    ),
  );
  // Il ventaglio si imposta sul plenum macchina; vale anche per i rami che
  // finiscono nei plenum delle bocchette.
  const fanRouting = plenumFanRouting(machineBody) || plenumFanRouting(plenum);
  // Meno fori: senza una scelta esplicita di stanze si mira alla catena con
  // meno muri fra la macchina e la bocchetta.
  const holeChain =
    !routeRoomIds?.length &&
    (machineBody?.fewestHoles || plenum.fewestHoles) &&
    machineBody?.roomId &&
    terminal?.roomId
      ? fewestWallRooms(
          project,
          plenum.floorId,
          machineBody.roomId,
          terminal.roomId,
        )
      : null;
  if (duct.terminalId && (!terminal || !terminalPlenum(project, terminal)))
    return [];
  if (
    plenum.attachmentId &&
    project.airTerminals.some((t) => t.id === plenum.attachmentId)
  ) {
    const machine = project.hvacSystems.find((s) => s.id === duct.systemId)
      ?.indoorUnits[0];
    const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
    if (!machine || !terminal) return [];
    const index = Number(duct.branchId?.split(":").at(-1) ?? 0);
    const end = attachedPlenumPorts(project, plenum)[index];
    if (!end) return [];
    const start = machineDuctStart(project, duct.systemId, terminal.id, index, duct.reverseMachinePorts, duct.machinePort);
    if (!start) return [];
    if (duct.routing === "manual") {
      // Percorso congelato: i waypoint sono già il percorso esatto, raccordi di
      // collare compresi (lead e quota scelti dal calcolo). Rifarli con il lead
      // standard cambierebbe la forma del tubo.
      const frozen = frozenRoute(duct, start, end);
      if (
        duct.kind === "flexible" &&
        frozen &&
        frozenRouteStraight(project, duct, terminal, frozen, start, end, index)
      )
        return frozen;
      // Percorso tracciato a mano: tubo da plenum a plenum lungo i punti salvati.
      return duct.kind === "flexible"
        ? manualFlexibleRoute(project, duct, terminal, start, end, index)
        : duct.waypoints.length
          ? [start, ...duct.waypoints, end]
          : [];
    }
    return routeWithFewestHoles(project, plenum.floorId, holeChain, (chain) =>
      flexibleConnectionRoute(
      project,
      duct.systemId,
      terminal,
      start,
      end,
      duct.diameterMm ?? 160,
      index,
      duct.flexibleProductId,
      priorsOverride ?? priorHoses(project, plenum.floorId, duct.id),
      duct.id,
      false,
      strictLane,
      chain ?? routeRoomIds,
      fanRouting,
      ),
    );
  }
  const geometry =
    suppliedGeometry === undefined
      ? placedPlenumGeometry(project, plenum)
      : suppliedGeometry;
  if (duct.terminalId) {
    const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
    const port = geometry?.ports.find((p) => p.branch.id === duct.branchId);
    if (!terminal || !port) return [];
    const start = plenumLocalToPlan(plenum, portMouthM(port));
    const terminalBody = terminalPlenum(project, terminal);
    const targetIndex = port.branch.terminalPortIndex ?? 0;
    const end = terminalBody
      ? attachedPlenumPorts(project, terminalBody)[targetIndex]
      : null;
    if (!end) return [];
    if (duct.kind === "flexible" && duct.routing === "manual") {
      const frozen = frozenRoute(duct, start, end);
      if (
        frozen &&
        frozenRouteStraight(
          project,
          duct,
          terminal,
          frozen,
          start,
          end,
          targetIndex,
        )
      )
        return frozen;
      return manualFlexibleRoute(
        project,
        duct,
        terminal,
        start,
        end,
        targetIndex,
      );
    }
    if (duct.kind === "flexible" && duct.routing !== "manual")
      return routeWithFewestHoles(project, plenum.floorId, holeChain, (chain) =>
        flexibleConnectionRoute(
        project,
        duct.systemId,
        terminal,
        start,
        end,
        duct.diameterMm ?? 160,
        targetIndex,
        duct.flexibleProductId,
        priorsOverride ?? priorHoses(project, plenum.floorId, duct.id),
        duct.id,
        false,
        strictLane,
        chain ?? routeRoomIds,
        fanRouting,
        ),
      );
    const automatic =
      duct.routing === "manual"
        ? []
        : indoorRoute(project, plenum.floorId, start, end).map((p) => ({
            ...p,
            elevationM: start.elevationM,
          }));
    if (duct.routing !== "manual" && !automatic.length) return [];
    const points = [
      start,
      ...(duct.routing === "manual" ? duct.waypoints : automatic),
      end,
    ];
    if (duct.routing === "manual") return points;
    const radius =
      duct.shape === "circle"
        ? (duct.diameterMm ?? 0) / 2000
        : Math.hypot(duct.widthMm ?? 0, duct.heightMm ?? 0) / 2000;
    return routeBelowTerminals(
      project,
      plenum.floorId,
      points,
      linearRunMembers(project, terminal).map((member) => member.id),
      radius,
    );
  }
  const machine = project.hvacSystems.find((s) => s.id === duct.systemId)
    ?.indoorUnits[0];
  if (!machine) return [];
  // Mandata davanti alla macchina, ripresa dietro: stesso percorso, lato giusto.
  const rear = plenum.use === "return";
  // La stanza della macchina può mancare (elemento importato o cancellato): un
  // canale senza quota è meglio di un TypeError opaco dentro la scena.
  const machineRoom = project.rooms.find((r) => r.id === machine.roomId);
  if (!machineRoom) return [];
  const start = {
    x:
      machine.position.x +
      ((rear ? 1 : -1) * Math.sin(machine.rotation) * machine.depthMm) / 2000,
    y:
      machine.position.y -
      ((rear ? 1 : -1) * Math.cos(machine.rotation) * machine.depthMm) / 2000,
    elevationM:
      machineRoom.heightM - machine.heightMm / 2000 - 0.05,
  };
  const end = plenumLocalToPlan(plenum, [0, 0, 0]);
  if (duct.routing === "manual" || duct.waypoints.length)
    return [start, ...duct.waypoints, end];
  const automatic = indoorRoute(project, plenum.floorId, start, end);
  const points = automatic.length
    ? [
        start,
        ...automatic.slice(1).map((p) => ({
          ...p,
          elevationM: start.elevationM,
        })),
        end,
      ]
    : [];
  return routeBelowTerminals(
    project,
    plenum.floorId,
    points,
    [],
    duct.shape === "circle"
      ? (duct.diameterMm ?? 0) / 2000
      : Math.hypot(duct.widthMm ?? 0, duct.heightMm ?? 0) / 2000,
  );
}

/** Un ramo che entra obliquo nel collare o scavalca il gemello è da rifare. */
function routeLooksWrong(route: RoutePoint[]) {
  if (route.length < 2) return false;
  const last = route[route.length - 1],
    before = route[route.length - 2];
  if (Math.abs(last.elevationM - before.elevationM) > 0.03) return true;
  const top = Math.max(route[0].elevationM, last.elevationM);
  return route.some((point) => point.elevationM > top + 0.03);
}

function cacheRoute(project: Project, duct: Duct, route: RoutePoint[]) {
  let perDuct = routeCache.get(project);
  if (!perDuct) routeCache.set(project, (perDuct = new Map()));
  perDuct.set(routeKey(project, duct), route);
}

/**
 * Tutti i flessibili del piano tranne quelli indicati, come ostacoli. A
 * differenza di `priorHoses` non guarda le priorità. Solo lo stesso piano:
 * quote di piani diversi non si compenetrano.
 */
export function hoseTraces(
  project: Project,
  floorId: string,
  exclude: ReadonlySet<string>,
): HoseTrace[] {
  const list: HoseTrace[] = [];
  for (const other of project.ducts ?? []) {
    if (other.kind !== "flexible" || !other.terminalId || exclude.has(other.id))
      continue;
    if (
      project.plenums.find((p) => p.id === other.plenumId)?.floorId !== floorId
    )
      continue;
    const trace = hoseTrace(
      ductRoute(project, other),
      other.diameterMm ?? 160,
      other.flexibleProductId,
    );
    if (trace) list.push(trace);
  }
  return list;
}

/** Un progetto si rivede una volta sola: la riparazione resta nella cache. */
const reviewedProjects = new WeakSet<Project>();

/**
 * Review locale dei flessibili. Se un ramo è strano si ricalcola la sua coppia
 * (stesso terminale) con la corsia propria; se il risultato tocca un vicino,
 * si prova anche il vicino, a catena, senza tornare su un ramo già analizzato.
 * La modifica resta solo se il percorso ricalcolato è pulito.
 */
export function reviewDuctRoutes(project: Project) {
  if (reviewedProjects.has(project)) return;
  reviewedProjects.add(project);
  const ducts = (project.ducts ?? []).filter(
    (duct) => duct.kind === "flexible" && duct.terminalId,
  );
  if (ducts.length < 1) return;
  // La review riscrive solo i canali automatici: un percorso congelato o scelto
  // dall'operatore esce dal ciclo qui sotto senza essere toccato. Quando tutti i
  // canali sono già decisi non c'è nulla da rivedere e si evita il controllo di
  // collisione su ogni tubo: da solo costava più di un secondo a ogni commit e
  // faceva sembrare bloccata la posa di un elemento qualsiasi.
  if (ducts.every((duct) => duct.routing === "manual")) return;
  const groups = new Map<string, Duct[]>();
  for (const duct of ducts) {
    const key = `${duct.terminalId}\u0000${duct.systemId}`;
    const list = groups.get(key) ?? [];
    list.push(duct);
    groups.set(key, list);
  }
  // Prima la coda partiva solo sui gomiti obliqui (`routeLooksWrong`): un
  // percorso che attraversava un corpo o un altro tubo restava com'era se
  // nessun ramo «sembrava» strano. La collisione è già il segnale di ripresa
  // usato per i vicini in coda, quindi vale anche per la prima passata.
  // Solo i canali automatici: i congelati li salterebbe comunque il ciclo, ma
  // prima si pagava per loro il controllo di collisione completo.
  const queue: Duct[] = ducts
    .filter((duct) => duct.routing !== "manual")
    .filter(
      (duct) =>
        routeLooksWrong(ductRoute(project, duct)) ||
        ductPathHits(project, duct),
    );
  if (!queue.length) return;
  const initial = queue.length;
  const visited = new Set<string>();
  for (let index = 0; index < queue.length; index++) {
    const duct = queue[index];
    if (visited.has(duct.id) || duct.routing === "manual") continue;
    visited.add(duct.id);
    // Un vicino entra in coda solo se ora è strano o in collisione.
    if (
      index >= initial &&
      !routeLooksWrong(ductRoute(project, duct)) &&
      !ductPathHits(project, duct)
    )
      continue;
    const group = [
      ...(groups.get(`${duct.terminalId}\u0000${duct.systemId}`) ?? [duct]),
    ].sort((first, second) =>
      compareKeys(branchKey(project, first), branchKey(project, second)),
    );
    const originals = group.map((item) => ductRoute(project, item));
    let kept = true;
    for (const item of group) {
      // Il ramo successivo vede già la corsia nuova del precedente.
      const strict = computeDuctRoute(project, item, undefined, true);
      if (!strict.length || routeLooksWrong(strict)) {
        kept = false;
        break;
      }
      cacheRoute(project, item, strict);
    }
    // L'ultimo ramo della coppia controlla anche il precedente: se è pulito,
    // la coppia è pulita.
    if (kept && ductPathHits(project, group[group.length - 1])) kept = false;
    if (!kept) {
      group.forEach((item, position) =>
        cacheRoute(project, item, originals[position]),
      );
      continue;
    }
    for (const other of ducts)
      if (
        other.systemId === duct.systemId &&
        other.id !== duct.id &&
        !visited.has(other.id)
      )
        queue.push(other);
  }
  // Chi è ancora in collisione riprova «da primo»: senza i tubi priori la
  // corsia pulita esiste quasi sempre, perché il ramo non nasce già intrappolato
  // dai vicini tracciati prima. I rami che il nuovo tracciato tocca si rifanno
  // con l'ostacolo nuovo (tutti gli altri tubi, non solo i priori); se uno
  // solo peggiora, tutto torna com'era. È la stessa regola della riparazione a
  // coppie: la modifica resta solo se il risultato è pulito.
  const allTraces = (floorId: string, exceptId: string) =>
    hoseTraces(project, floorId, new Set([exceptId]));
  for (const duct of ducts) {
    if (duct.routing === "manual") continue;
    if (!ductPathHits(project, duct)) continue;
    // Riprovare «da primo» può sistemare solo gli scontri tubo-tubo: se il
    // ramo tocca un corpo o un soffitto, l'ordine di tracciato non c'entra.
    // Il controllo con i tubi esclusi dice se la collisione resta da sola.
    if (ductPathHits(project, duct, undefined, [])) continue;
    const plenum = project.plenums.find((item) => item.id === duct.plenumId);
    if (!plenum) continue;
    const original = ductRoute(project, duct);
    const asFirst = computeDuctRoute(project, duct, undefined, false, []);
    if (
      asFirst.length < 2 ||
      routeLooksWrong(asFirst) ||
      ductPathHits(project, duct, asFirst, allTraces(plenum.floorId, duct.id))
    )
      continue;
    const newTrace = hoseTrace(
      asFirst,
      duct.diameterMm ?? 160,
      duct.flexibleProductId,
    );
    // La curva è già stata verificata da `ductPathHits`: questo controllo è
    // solo per il tipo, e sta prima della cache così il ramo non resta mai
    // salvato senza la verifica sui vicini toccati.
    if (!newTrace) continue;
    cacheRoute(project, duct, asFirst);
    const touched: { duct: Duct; route: RoutePoint[] }[] = [];
    let kept = true;
    for (const other of ducts) {
      if (other.id === duct.id) continue;
      if (
        project.plenums.find((p) => p.id === other.plenumId)?.floorId !==
        plenum.floorId
      )
        continue;
      const otherRoute = ductRoute(project, other);
      const otherTrace = hoseTrace(
        otherRoute,
        other.diameterMm ?? 160,
        other.flexibleProductId,
      );
      if (!otherTrace) continue;
      // Solo i rami che il nuovo tracciato compenetra vanno ricalcolati.
      if (!crossesHoses(otherTrace.points, otherTrace.radius, [newTrace]))
        continue;
      if (other.routing === "manual") {
        kept = false;
        break;
      }
      const priors = allTraces(plenum.floorId, other.id);
      const fresh = computeDuctRoute(project, other, undefined, false, priors);
      touched.push({ duct: other, route: otherRoute });
      if (
        fresh.length < 2 ||
        routeLooksWrong(fresh) ||
        ductPathHits(project, other, fresh, priors)
      ) {
        kept = false;
        break;
      }
      cacheRoute(project, other, fresh);
    }
    if (!kept) {
      cacheRoute(project, duct, original);
      for (const { duct: other, route } of touched)
        cacheRoute(project, other, route);
    }
  }
  // Ultima passata, tutti i tubi insieme: chi urta ancora si scosta di pochi
  // centimetri rispetto a tutti gli altri. Due giri: un tubo spostato può
  // liberare il posto a quello che non ne aveva.
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const duct of ducts) {
      if (duct.routing === "manual") continue;
      const floorId = project.plenums.find(
        (item) => item.id === duct.plenumId,
      )?.floorId;
      if (!floorId) continue;
      const others = allTraces(floorId, duct.id);
      if (!ductPathHits(project, duct, undefined, others)) continue;
      const fixed = nudgeRoute(
        ductRoute(project, duct),
        (candidate) => !ductPathHits(project, duct, candidate, others),
      );
      if (!fixed) continue;
      cacheRoute(project, duct, fixed);
      moved = true;
    }
    if (!moved) break;
  }
}

export function generateDuctRoutes(
  project: Project,
  systemId: string,
): Project {
  if (project.plenums.some((p) => p.systemId === systemId && p.attachmentId)) {
    const synced = syncAttachedPlenums(project);
    return {
      ...synced,
      ducts: (synced.ducts ?? []).map((duct) =>
        duct.systemId === systemId &&
        duct.kind === "flexible" &&
        !duct.locked &&
        duct.routing === "manual" &&
        duct.decisionOrigin === "calculated"
          ? {
              ...duct,
              routing: "orthogonal",
              decisionOrigin: "suggested",
              waypoints: [],
            }
          : duct,
      ),
    };
  }
  const machine = project.hvacSystems.find((s) => s.id === systemId)
    ?.indoorUnits[0];
  if (!machine) throw new Error("Macchina canalizzata non disponibile.");
  const preserved = (project.ducts ?? []).filter(
    (d) => d.systemId !== systemId || d.decisionOrigin === "manual" || d.locked,
  );
  const ducts: Duct[] = [];
  // Mandata e ripresa con lo stesso algoritmo: un tronco macchina e un ramo
  // per ogni stacco del plenum di quel lato.
  for (const use of ["supply", "return"] as const) {
    const plenum = project.plenums.find(
      (pl) =>
        pl.systemId === systemId &&
        pl.use === use &&
        (pl.attachmentId === undefined || pl.attachmentId === machine.id),
    );
    if (!plenum) {
      if (use === "supply")
        throw new Error(
          "Posizionare il plenum dedicato alla macchina prima di generare i canali.",
        );
      continue;
    }
    const geometry = placedPlenumGeometry(project, plenum);
    if (!geometry?.inlet) throw new Error("Attacco macchina non disponibile.");
    const add = (
      branchId: string | null,
      terminalId: string | null,
      diameterMm: number | null,
    ) => {
      if (
        preserved.some(
          (d) =>
            d.systemId === systemId &&
            d.branchId === branchId &&
            d.terminalId === terminalId,
        )
      )
        return;
      ducts.push({
        id: newId(),
        systemId,
        plenumId: plenum.id,
        terminalId,
        branchId,
        kind: terminalId ? "flexible" : "rigid",
        diameterMm,
        shape: terminalId ? "circle" : "rectangle",
        widthMm: terminalId ? null : geometry.inlet!.connectionWidthMm,
        heightMm: terminalId ? null : geometry.inlet!.connectionHeightMm,
        routing: "orthogonal",
        waypoints: [],
        decisionOrigin: "suggested",
        locked: false,
      });
    };
    add(null, null, null);
    for (const port of geometry.ports)
      for (const terminalId of port.branch.terminalIds) {
        const terminal = project.airTerminals.find(
          (t) => t.id === terminalId && t.plenumId === plenum.id,
        );
        if (terminal) add(port.branch.id, terminalId, port.diameterMm);
      }
  }
  return { ...project, ducts: [...preserved, ...ducts] };
}

/**
 * Salva il percorso tracciato in pianta per il canale di una bocchetta.
 * Flessibile: tubo corrugato tondo dello stacco; rigido: sezione rettangolare.
 */
export function setDuctRoute(
  project: Project,
  terminalId: string,
  points: Point[],
  kind: "rigid" | "flexible" = "flexible",
): Project {
  const terminal = project.airTerminals.find((item) => item.id === terminalId);
  if (!terminal || !terminal.systemId)
    throw new Error("Collegare prima la bocchetta alla macchina.");
  if (!points.length)
    throw new Error("Traccia almeno un punto del canale in pianta.");
  // Il tubo unisce plenum macchina e plenum bocchetta: il corpo della
  // bocchetta deve esistere come elemento separato e collegato.
  const body = terminalPlenum(project, terminal);
  if (!body)
    throw new Error(
      "La bocchetta non ha un plenum collegato: crealo con lo strumento Plenum e collegalo, poi traccia il canale.",
    );
  const linked: Project = project.plenums.some((p) => p.id === body.id)
    ? project
    : {
        ...project,
        plenums: [...project.plenums, { ...body, status: "manual" as const }],
      };
  if (!machinePlenum(linked, terminal.systemId, terminal.use))
    throw new Error(
      "Posizionare il plenum della macchina prima di disegnare il canale.",
    );
  const next = syncAttachedPlenums(linked);
  const plenum = next.plenums.find((p) => p.id === body.id);
  if (!plenum)
    throw new Error("Plenum della bocchetta non disponibile dopo il collegamento.");
  const section = rectangularSection(plenum.portDiameterMm ?? 100);
  const machine = machinePlenum(next, terminal.systemId, terminal.use)!;
  // Il tubo sale dal plenum macchina a quello della bocchetta lungo il
  // percorso tracciato: le quote seguono la distanza, non saltano al collare.
  const from = machine.position;
  const to = plenum.position;
  const segments = [from, ...points, to];
  const lengths = segments
    .slice(1)
    .map((point, i) =>
      Math.hypot(point.x - segments[i].x, point.y - segments[i].y),
    );
  const total = lengths.reduce((sum, length) => sum + length, 0) || 1;
  let travelled = 0;
  const waypoints = points.map((point, i) => {
    travelled += lengths[i];
    return {
      ...point,
      elevationM:
        (machine.elevationM ?? 2) +
        ((plenum.elevationM ?? 2) - (machine.elevationM ?? 2)) *
          (travelled / total),
    };
  });
  const targets = (next.ducts ?? []).filter(
    (duct) => duct.plenumId === plenum.id && duct.terminalId === terminal.id,
  );
  if (!targets.length)
    throw new Error("Il plenum della bocchetta non ha stacchi collegabili.");
  const updated: Project = {
    ...next,
    airTerminals: next.airTerminals.map((item) =>
      item.id === terminal.id ? { ...item, plenumId: plenum.id } : item,
    ),
    ducts: (next.ducts ?? []).map((duct) =>
      targets.some((target) => target.id === duct.id)
        ? {
            ...duct,
            kind,
            shape:
              kind === "flexible"
                ? ("circle" as const)
                : ("rectangle" as const),
            diameterMm: duct.diameterMm ?? plenum.portDiameterMm ?? 160,
            widthMm: kind === "flexible" ? null : section.widthMm,
            heightMm: kind === "flexible" ? null : section.heightMm,
            routing: "manual" as const,
            waypoints,
            decisionOrigin: "manual" as const,
          }
        : duct,
    ),
  };
  const unreachable = (updated.ducts ?? []).some(
    (duct) =>
      targets.some((target) => target.id === duct.id) &&
      ductRoute(updated, duct).length < 2,
  );
  if (unreachable)
    throw new Error("Percorso non realizzabile: sposta curve o plenum.");
  if (kind === "flexible") {
    // Stesso margine di `manualFlexibleRoute`: se ogni punto tracciato finisce
    // dentro il raccordo di un collare, il salvato sarebbe la sola retta coi
    // lead, senza alcun punto dell'operatore. Meglio dirlo che salvarla muta.
    const tooShort = (updated.ducts ?? []).some((duct) => {
      if (!targets.some((target) => target.id === duct.id)) return false;
      const route = ductRoute(updated, duct);
      if (route.length < 2 || !duct.waypoints.length) return false;
      const margin =
        Math.max(0.1, (1.1 * (duct.diameterMm ?? 160)) / 1000) * 1.05;
      const end = route.at(-1)!;
      return duct.waypoints.every(
        (point) =>
          Math.hypot(point.x - route[0].x, point.y - route[0].y, point.elevationM - route[0].elevationM) <= margin ||
          Math.hypot(point.x - end.x, point.y - end.y, point.elevationM - end.elevationM) <= margin,
      );
    });
    if (tooShort)
      throw new Error(
        "Percorso troppo corto: i punti sono dentro il raccordo del plenum, allontanali dai collari e ritraccia il percorso.",
      );
  }
  return updated;
}

/**
 * La bocchetta sceglie anche il proprio plenum: un clic sul plenum vale come
 * un clic sulla bocchetta, non serve cercare il simbolo del terminale.
 */
function terminalForDuctEndpoint(project: Project, id: string) {
  return (
    project.airTerminals.find((terminal) => terminal.id === id) ??
    project.airTerminals.find((terminal) =>
      project.plenums.some(
        (plenum) => plenum.id === id && plenum.attachmentId === terminal.id,
      ),
    ) ??
    null
  );
}

/** Un plenum agganciato a una bocchetta non identifica la macchina. */
function systemForDuctEndpoint(project: Project, id: string) {
  const direct = project.hvacSystems.find(
    (system) =>
      system.type === "ducted" &&
      (system.id === id || system.indoorUnits.some((unit) => unit.id === id)),
  );
  if (direct) return direct;
  const plenum = project.plenums.find((item) => item.id === id);
  if (!plenum?.systemId) return null;
  const system = project.hvacSystems.find(
    (item) => item.type === "ducted" && item.id === plenum.systemId,
  );
  if (!system) return null;
  return plenum.attachmentId === undefined ||
    plenum.attachmentId === null ||
    system.indoorUnits.some((unit) => unit.id === plenum.attachmentId)
    ? system
    : null;
}

/**
 * Percorso predefinito fra lo stacco del plenum e quello della macchina: poche
 * pieghe ortogonali, già trascinabili in 3D. Se la proposta fallisce, conserva
 * un tracciato fra i collari da correggere; `null` solo senza attacchi.
 */
function proposedWaypoints(
  project: Project,
  terminal: Project["airTerminals"][number],
  start: RoutePoint,
  end: RoutePoint,
  diameterMm: number,
  targetPortIndex = 0,
  flexibleProductId?: string,
): RoutePoint[] | null {
  if (!terminal.systemId) return null;
  const body = terminalPlenum(project, terminal);
  const source = machinePlenum(project, terminal.systemId, terminal.use);
  const restrict = (plenum: RoutePlenum | null | undefined) =>
    plenumRouteRooms(plenum);
  const selected = [...restrict(body), ...restrict(source)];
  const routeRooms = selected.length
    ? [
        ...new Set([
          ...(body?.roomId ? [body.roomId] : []),
          ...(source?.roomId ? [source.roomId] : []),
          terminal.roomId,
          ...selected,
        ]),
      ]
    : undefined;
  const route = flexibleConnectionRoute(
    project,
    terminal.systemId!,
    terminal,
    start,
    end,
    diameterMm,
    targetPortIndex,
    flexibleProductId,
    undefined,
    undefined,
    true,
    false,
    routeRooms,
  );
  // Servono waypoint interni da trascinare: una retta a due punti (collari
  // soltanto) non è un percorso editabile, si ricade sul tracciato-lead.
  if (route.length > 2) return route.slice(1, -1);
  // Conserva un tracciato modificabile anche quando la proposta geometrica fallisce.
  const leads = flexibleCollarLeads(
    project,
    terminal.systemId!,
    terminal,
    start,
    end,
    diameterMm,
    1.1,
    targetPortIndex,
  );
  return leads ? [leads.from, leads.to] : null;
}

/**
 * Crea il canale fra gli estremi scelti in pianta: plenum della bocchetta
 * (primo punto già sullo stacco) e macchina o plenum macchina. Il percorso è
 * calcolato una volta e resta modificabile come percorso manuale.
 */
export function createDuctFromEndpoints(
  project: Project,
  firstId: string,
  secondId: string,
) {
  const firstTerminal = terminalForDuctEndpoint(project, firstId);
  const secondTerminal = terminalForDuctEndpoint(project, secondId);
  if (firstTerminal && secondTerminal)
    throw new Error(
      "Il canale collega il plenum della bocchetta alla macchina, non due bocchette.",
    );
  const terminal = firstTerminal ?? secondTerminal;
  if (!terminal)
    throw new Error(
      "Clicca il plenum della bocchetta (o la bocchetta), poi la macchina.",
    );
  const system =
    systemForDuctEndpoint(project, firstTerminal ? secondId : firstId) ??
    systemForDuctEndpoint(project, secondTerminal ? firstId : secondId);
  if (!system)
    throw new Error(
      "Clicca la macchina (o il suo plenum) per chiudere il canale.",
    );
  if (!system.indoorUnits.length)
    throw new Error(
      "Posiziona la macchina sulla planimetria prima del canale.",
    );
  if (terminal.floorId !== system.indoorUnits[0].floorId)
    throw new Error("Bocchetta e macchina devono stare sullo stesso piano.");
  let next =
    terminal.systemId === system.id
      ? project
      : connectTerminalOnPlan(project, terminal.id, system.id);
  const current = next.airTerminals.find((item) => item.id === terminal.id)!;
  const body = terminalPlenum(next, current);
  if (!body)
    throw new Error(
      "La bocchetta non ha un plenum collegato: crealo con lo strumento Plenum e collegalo, poi traccia il canale.",
    );
  if (
    !machinePlenums(next, system.id).some(
      (plenum) => plenum.use === current.use,
    )
  )
    throw new Error(
      `La macchina non ha ancora il plenum di ${current.use === "return" ? "ripresa" : "mandata"}: crealo con lo strumento Plenum, poi traccia il canale.`,
    );
  if (!machinePlenum(next, system.id, current.use))
    throw new Error(
      "La macchina non ha il plenum di questo lato: verifica l'attacco dichiarato.",
    );
  next = next.plenums.some((plenum) => plenum.id === body.id)
    ? next
    : {
        ...next,
        plenums: [...next.plenums, { ...body, status: "manual" as const }],
      };
  next = {
    ...next,
    airTerminals: next.airTerminals.map((item) =>
      item.id === current.id ? { ...item, plenumId: body.id } : item,
    ),
  };
  next = syncAttachedPlenums(next);
  const plenum = next.plenums.find((item) => item.id === body.id);
  if (!plenum)
    throw new Error("Plenum della bocchetta non disponibile sul piano.");
  const targets = (next.ducts ?? []).filter(
    (duct) => duct.plenumId === plenum.id && duct.terminalId === current.id,
  );
  if (!targets.length)
    throw new Error("Il plenum della bocchetta non ha stacchi collegabili.");
  const ports = attachedPlenumPorts(next, plenum);
  const ducts = (next.ducts ?? []).map((duct) => {
    if (!targets.some((target) => target.id === duct.id)) return duct;
    // Un percorso già tracciato dall'operatore non viene riscritto.
    if (duct.routing === "manual" && duct.waypoints.length) return duct;
    const index = Number(duct.branchId?.split(":").at(-1) ?? 0);
    const start = machineDuctStart(next, system.id, current.id, index, duct.reverseMachinePorts, duct.machinePort);
    const end = ports[index];
    if (!start || !end)
      throw new Error(
        "Percorso non realizzabile: verifica gli stacchi dei due plenum.",
      );
    const diameterMm = duct.diameterMm ?? plenum.portDiameterMm ?? 160;
    const waypoints = proposedWaypoints(
      next,
      current,
      start,
      end,
      diameterMm,
      index,
      duct.flexibleProductId,
    );
    if (!waypoints) return duct;
    return {
      ...duct,
      kind: "flexible" as const,
      shape: "circle" as const,
      diameterMm,
      widthMm: null,
      heightMm: null,
      routing: "manual" as const,
      waypoints,
      decisionOrigin: "manual" as const,
    };
  });
  const updated: Project = { ...next, ducts };
  if (
    targets.some((target) => {
      const duct = (updated.ducts ?? []).find((item) => item.id === target.id);
      return !duct || ductRoute(updated, duct).length < 2;
    })
  )
    throw new Error("Percorso non realizzabile: sposta curve o plenum.");
  return {
    project: updated,
    terminalId: current.id,
    systemId: system.id,
    ductIds: targets.map((target) => target.id),
  };
}

/** Cambia rigido/flessibile mantenendo percorso e diametro dello stacco. */
export function setDuctKind(
  project: Project,
  ductId: string,
  kind: "rigid" | "flexible",
): Project {
  return {
    ...project,
    ducts: (project.ducts ?? []).map((duct) => {
      if (duct.id !== ductId) return duct;
      if (kind === "flexible")
        return {
          ...duct,
          kind,
          shape: "circle" as const,
          diameterMm: duct.diameterMm ?? 100,
          widthMm: null,
          heightMm: null,
        };
      const section =
        duct.widthMm && duct.heightMm
          ? { widthMm: duct.widthMm, heightMm: duct.heightMm }
          : rectangularSection(duct.diameterMm ?? 100);
      return {
        ...duct,
        kind,
        flexibleProductId: undefined,
        shape: "rectangle" as const,
        widthMm: section.widthMm,
        heightMm: section.heightMm,
      };
    }),
  };
}

/** Centreline length of the drawn hose; an infeasible route has no measurable length. */
export function ductLength(
  points: RoutePoint[],
  diameterMm?: number,
  flexibleProductId?: string,
): number | null {
  if (points.length < 2) return null;
  if (diameterMm !== undefined)
    return (
      flexibleDuctCurve(
        points,
        diameterMm,
        flexibleProductId,
      )?.curve.getLength() ?? null
    );
  return points
    .slice(1)
    .reduce(
      (sum, p, i) =>
        sum +
        Math.hypot(
          p.x - points[i].x,
          p.y - points[i].y,
          p.elevationM - points[i].elevationM,
        ),
      0,
    );
}

/** Tratto più vicino a un punto richiesto: lì si inserisce la piega. */
function nearestRouteSegment(nodes: RoutePoint[], target: Point | RoutePoint) {
  let segment = 0;
  let point: RoutePoint = nodes[0];
  let distance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i],
      b = nodes[i + 1];
    const vx = b.x - a.x,
      vy = b.y - a.y,
      vz = "elevationM" in target ? b.elevationM - a.elevationM : 0;
    const lengthSquared = vx * vx + vy * vy + vz * vz;
    const t =
      lengthSquared < 1e-12
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((target.x - a.x) * vx +
                (target.y - a.y) * vy +
                ("elevationM" in target
                  ? target.elevationM - a.elevationM
                  : 0) *
                  vz) /
                lengthSquared,
            ),
          );
    const candidate = {
      x: a.x + vx * t,
      y: a.y + vy * t,
      elevationM: a.elevationM + (b.elevationM - a.elevationM) * t,
    };
    const candidateDistance = Math.hypot(
      target.x - candidate.x,
      target.y - candidate.y,
      "elevationM" in target ? target.elevationM - candidate.elevationM : 0,
    );
    if (candidateDistance < distance) {
      distance = candidateDistance;
      segment = i;
      point = candidate;
    }
  }
  return { segment, point };
}

function longestRouteSegment(nodes: RoutePoint[]) {
  let segment = 0;
  let length = -1;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i],
      b = nodes[i + 1];
    const candidate = Math.hypot(
      a.x - b.x,
      a.y - b.y,
      a.elevationM - b.elevationM,
    );
    if (candidate > length) {
      length = candidate;
      segment = i;
    }
  }
  const a = nodes[segment],
    b = nodes[segment + 1];
  return {
    segment,
    point: {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      elevationM: (a.elevationM + b.elevationM) / 2,
    },
  };
}

/**
 * Add one bending point; a requested 2D/3D point snaps to the tube centreline.
 * Il percorso automatico resta la base: si piega la traccia esistente.
 */
export function addDuctWaypoint(
  project: Project,
  ductId: string,
  requested?: Point | RoutePoint,
): { project: Project; index: number } {
  const duct = project.ducts?.find((d) => d.id === ductId);
  if (!duct) return { project, index: -1 };
  if (duct.locked) throw new Error("Sblocca il canale prima di modificarlo.");
  const route = ductRoute(project, duct);
  if (route.length < 2) return { project, index: -1 };
  // Conserva il percorso proposto: semplificarlo può far attraversare il plenum dal retro.
  const interior =
    duct.routing === "manual" ? duct.waypoints : route.slice(1, -1);
  const nodes: RoutePoint[] = [route[0], ...interior, route.at(-1)!];
  const { segment, point } = requested
    ? nearestRouteSegment(nodes, requested)
    : longestRouteSegment(nodes);
  const waypoints = [
    ...interior.slice(0, segment),
    point,
    ...interior.slice(segment),
  ];
  return {
    project: {
      ...project,
      ducts: project.ducts?.map((d) =>
        d.id === ductId
          ? {
              ...d,
              routing: "manual",
              decisionOrigin: "manual",
              waypoints,
            }
          : d,
      ),
    },
    index: segment,
  };
}

export function removeDuctWaypoint(
  project: Project,
  ductId: string,
  index: number,
): Project {
  return {
    ...project,
    ducts: project.ducts?.map((d) =>
      d.id === ductId && index >= 0 && index < d.waypoints.length && !d.locked
        ? {
            ...d,
            routing: "manual",
            decisionOrigin: "manual",
            waypoints: d.waypoints.filter((_, i) => i !== index),
          }
        : d,
    ),
  };
}

/** In pianta cambia solo X/Y; il trascinamento 3D aggiorna anche la quota. */
export function moveDuctWaypoint(
  project: Project,
  ductId: string,
  index: number,
  position: Point | RoutePoint,
): Project {
  return {
    ...project,
    ducts: project.ducts?.map((duct) =>
      duct.id === ductId &&
      !duct.locked &&
      index >= 0 &&
      index < duct.waypoints.length
        ? {
            ...duct,
            routing: "manual",
            decisionOrigin: "manual",
            waypoints: duct.waypoints.map((point, i) =>
              i === index ? { ...point, ...position } : point,
            ),
          }
        : duct,
    ),
  };
}
