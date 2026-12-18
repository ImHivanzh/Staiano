import { Box3, Quaternion, Vector3 } from "three";
import type { Duct, Pillar, Point, Project, Room } from "@/schemas/project";
import {
  airConnectionRoutes,
  ductRoute,
  reviewDuctRoutes,
  type RoutePoint,
} from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";
import {
  bodies,
  segmentBodyDistance,
  segmentDistance,
  SOFT_HOSE_CONTACT_M,
  HOSE_COLLAR_CONTACT_M,
} from "./duct-bodies";
import { machinePlenum } from "./placement";
import { terminalPlenum } from "./attached-plenums";
import { pointInPolygon } from "../geometry/primitives";
import {
  casingAt,
  pillarFootprint,
  pillarNoun,
  pillarSpanM,
} from "../geometry/pillars";
import { roofHeightAt } from "../geometry/ceilings";
import {
  ceilingSurfaces,
  segmentHitsCeilingSurface,
  type CeilingSurface,
} from "./ceiling-surfaces";
import { clearanceHint, collarClearance } from "./port-clearance";
import type { Body } from "./duct-bodies";
import {
  flexibleDuctOuterRadiusM,
  flexibleDuctSquashedRadiusM,
} from "@/domain/catalogs/flexible-ducts";
import { deviceCodes } from "@/services/export/device-codes";

export type DuctScenePath = {
  id: string;
  entityId: string;
  floorId: string;
  terminalId: string | null;
  portIndex?: number;
  duct?: Duct;
  points: RoutePoint[];
  fallbackPoint?: RoutePoint;
  flexible: boolean;
  diameterMm: number;
  radiusM: number;
  startIds: string[];
  endIds: string[];
};
export type DuctCollision = {
  entityId: string;
  floorId: string;
  point: RoutePoint;
  withIds: string[];
  message: string;
};

type PlenumOf = ReturnType<typeof terminalPlenum>;

/** Same (project, floor) is asked again by the plan, the viewer and the validators. */
const scenePathCache = new WeakMap<Project, Map<string, DuctScenePath[]>>();

/** The same saved and proposed hoses feed the scene and its physical checks. */
export function ductScenePaths(
  project: Project,
  floorId?: string,
): DuctScenePath[] {
  // Prima la review locale dei rami strani: la scena disegna già i percorsi buoni.
  reviewDuctRoutes(project);
  let byFloor = scenePathCache.get(project);
  if (!byFloor) scenePathCache.set(project, (byFloor = new Map()));
  const cacheKey = floorId ?? "";
  const cached = byFloor.get(cacheKey);
  if (cached) return cached;
  const terminals = new Map(
    project.airTerminals.map((t) => [t.id, t] as const),
  );
  const plenums = new Map(project.plenums.map((p) => [p.id, p] as const));
  const systems = new Map(project.hvacSystems.map((s) => [s.id, s] as const));
  // Una proposta costa un plenum di catalogo: si calcola per terminale, non per percorso.
  const terminalPlenums = new Map<string, PlenumOf>(),
    machinePlenumsBySide = new Map<string, PlenumOf>();
  const plenumFor = (terminal: Project["airTerminals"][number]) => {
    let value = terminalPlenums.get(terminal.id);
    if (value === undefined)
      terminalPlenums.set(
        terminal.id,
        (value = terminalPlenum(project, terminal)),
      );
    return value;
  };
  const machineFor = (systemId: string, use: "supply" | "return") => {
    const key = `${systemId}\u0000${use}`;
    let value = machinePlenumsBySide.get(key);
    if (value === undefined)
      machinePlenumsBySide.set(
        key,
        (value = machinePlenum(project, systemId, use)),
      );
    return value;
  };
  const make = (
    id: string,
    terminalId: string | null,
    systemId: string,
    floor: string,
    points: RoutePoint[],
    diameterMm: number,
    duct?: Duct,
    portIndex?: number,
    fallbackPoint?: RoutePoint,
  ): DuctScenePath => {
    const terminal = terminalId ? terminals.get(terminalId) : undefined;
    const source = terminal && machineFor(systemId, terminal.use);
    const target = terminal && plenumFor(terminal);
    return {
      id,
      entityId: duct?.id ?? terminalId!,
      floorId: floor,
      terminalId,
      portIndex,
      duct,
      points,
      diameterMm,
      flexible: !duct || duct.kind === "flexible",
      radiusM:
        !duct || duct.kind === "flexible"
          ? flexibleDuctOuterRadiusM(diameterMm, duct?.flexibleProductId)
          : duct.shape === "circle"
            ? diameterMm / 2000
            : Math.hypot(duct.widthMm ?? 0, duct.heightMm ?? 0) / 2000,
      fallbackPoint:
        fallbackPoint ??
        (terminal
          ? { ...terminal.position, elevationM: terminal.elevationM ?? 2 }
          : undefined),
      startIds: [
        source?.id,
        ...(systems.get(systemId)?.indoorUnits.map((u) => u.id) ?? []),
      ].filter((id): id is string => !!id),
      endIds: [
        target?.id,
        terminal?.id,
        terminal?.wallId,
        terminal?.ceilingBandId,
      ].filter((id): id is string => !!id),
    };
  };
  const saved = (project.ducts ?? []).flatMap((duct) => {
    const plenum = plenums.get(duct.plenumId);
    const terminal = duct.terminalId
      ? terminals.get(duct.terminalId)
      : undefined;
    if (
      !plenum ||
      (floorId && plenum.floorId !== floorId) ||
      (duct.terminalId && (!terminal || !plenumFor(terminal)))
    )
      return [];
    return [
      make(
        duct.id,
        duct.terminalId,
        duct.systemId,
        plenum.floorId,
        ductRoute(project, duct),
        duct.diameterMm ?? 160,
        duct,
      ),
    ];
  });
  const proposed = project.floors
    .filter((f) => !floorId || f.id === floorId)
    .flatMap((floor) =>
      airConnectionRoutes(project, floor.id).map((connection) => {
        const terminal = terminals.get(connection.terminalId)!;
        return make(
          `air:${terminal.id}:${connection.portIndex}`,
          terminal.id,
          terminal.systemId!,
          floor.id,
          connection.points,
          connection.diameterMm,
          undefined,
          connection.portIndex,
          connection.end,
        );
      }),
    );
  const paths = [...saved, ...proposed];
  byFloor.set(cacheKey, paths);
  return paths;
}

/** Canali che servono un ambiente: quelli delle sue bocchette (o del suo plenum). */
export function ductPathsForRoom(
  paths: readonly DuctScenePath[],
  project: Project,
  roomId?: string,
): DuctScenePath[] {
  if (!roomId) return [...paths];
  const terminals = new Map(
    project.airTerminals.map((t) => [t.id, t] as const),
  );
  const plenums = new Map(project.plenums.map((p) => [p.id, p] as const));
  return paths.filter((path) => {
    const terminal = path.terminalId
      ? terminals.get(path.terminalId)
      : undefined;
    if (terminal) return terminal.roomId === roomId;
    const plenum = path.duct?.plenumId
      ? plenums.get(path.duct.plenumId)
      : undefined;
    return plenum?.roomId === roomId;
  });
}

/** Stessa numerazione a ogni modifica del progetto: la si ricostruisce una volta sola. */
const deviceCodeCache = new WeakMap<Project, Map<string, string>>();
function deviceCodesFor(project: Project) {
  let codes = deviceCodeCache.get(project);
  if (!codes) deviceCodeCache.set(project, (codes = deviceCodes(project)));
  return codes;
}

/**
 * Collisione col controsoffitto all'ingresso del cavedio: dice se il finto
 * pilastro non arriva alla quota (manca il foro) o di quanto allargarlo verso
 * il bordo che la curva sfiora. Il plenum e la bocchetta restano dove sono.
 */
export function casingCeilingHint(
  project: Project,
  casing: Pillar,
  room: Room,
  radiusM: number,
  point: Point,
  name = "",
): string | null {
  const ceiling = room.ceilingHeightM;
  if (ceiling === null || ceiling === undefined) return null;
  const noun = pillarNoun(casing);
  const label = name ? `${noun} ${name}` : noun;
  const [, top] = pillarSpanM(project, casing);
  if (top < ceiling - 1e-6)
    return `Il ${label} è alto ${top.toFixed(2)} m ma il controsoffitto ${room.name} è a ${ceiling.toFixed(2)} m: senza arrivare alla quota il foro non c'è e il tubo attraversa il pannello. Portalo almeno a ${ceiling.toFixed(2)} m.`;
  // Bordo del foro più vicino: l'ingombro del tubo deve restare dentro l'impronta.
  const footprint = pillarFootprint(casing);
  const center = {
    x: footprint.reduce((sum, p) => sum + p.x, 0) / footprint.length,
    y: footprint.reduce((sum, p) => sum + p.y, 0) / footprint.length,
  };
  let nearest = Infinity;
  let side = "ovest";
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i],
      b = footprint[(i + 1) % footprint.length],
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
        : 0,
      closest = { x: a.x + dx * t, y: a.y + dy * t },
      distance = Math.hypot(closest.x - point.x, closest.y - point.y);
    if (distance >= Math.abs(nearest)) continue;
    // Normale uscente: il verso che allontana dal centro dell'impronta.
    let nx = -dy,
      ny = dx;
    const norm = Math.hypot(nx, ny) || 1;
    nx /= norm;
    ny /= norm;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (nx * (mid.x - center.x) + ny * (mid.y - center.y) < 0) {
      nx = -nx;
      ny = -ny;
    }
    side =
      Math.abs(nx) >= Math.abs(ny)
        ? nx > 0
          ? "est"
          : "ovest"
        : ny > 0
          ? "nord"
          : "sud";
    nearest = pointInPolygon(point, footprint) ? distance : -distance;
  }
  if (!Number.isFinite(nearest)) return null;
  // Punto lontano dal bordo in entrambi i versi: il punto salvato è l'inizio
  // del segmento che colpisce, non l'incrocio col pannello. Fuori di più del
  // raggio o dentro oltre il raggio il millimetrico sarebbe inventato.
  if (nearest < -radiusM - 0.05 || nearest > radiusM + 0.02)
    return `Il flessibile attraversa il controsoffitto all'ingresso del cavedio sul ${label}: sposta il percorso finché scende dentro il cavedio (o allarga il ${noun} finché il foro copre il punto di discesa).`;
  const need = Math.max(1, Math.round((radiusM + 0.02 - nearest) * 1000));
  return `Il flessibile sfiora il bordo del foro del controsoffitto sul ${label}: allarga il ${noun} di circa ${need} mm verso ${side} (o sposta il plenum di altrettanto).`;
}

/** Punto in cui il flessibile si ovalizza contro un ostacolo (coordinate scena). */
export type DuctSqueeze = {
  x: number;
  y: number;
  z: number;
  /** Verso dall'asse all'ostacolo. */
  nx: number;
  ny: number;
  nz: number;
  /** Rientro della parete, in metri. */
  depth: number;
};
const squeezesByResult = new WeakMap<
  Map<string, DuctCollision>,
  Map<string, DuctSqueeze[]>
>();

/** Ovalizzazioni dei flessibili della scena, per id percorso. */
export function findDuctSqueezes(
  project: Project,
  paths: DuctScenePath[],
): Map<string, DuctSqueeze[]> {
  return (
    squeezesByResult.get(findDuctCollisions(project, paths)) ?? new Map()
  );
}

/** Vettore dall'asse verso il punto più vicino dell'ostacolo, con la distanza. */
function towardsBody(p: Vector3, body: Body | CeilingSurface) {
  const towards = new Vector3();
  if ("triangles" in body) {
    const near = new Vector3();
    let best = Infinity;
    for (const { triangle } of body.triangles) {
      const distance = p.distanceTo(triangle.closestPointToPoint(p, near));
      if (distance >= best) continue;
      best = distance;
      towards.copy(near).sub(p);
    }
    return { towards: towards.normalize(), distance: best };
  }
  const at = (q: Vector3) => Math.sqrt(segmentBodyDistance(q, q, body));
  const distance = at(p),
    q = new Vector3();
  for (const axis of ["x", "y", "z"] as const) {
    q.copy(p)[axis] += 1e-4;
    towards[axis] = distance - at(q);
  }
  return { towards: towards.normalize(), distance };
}

// OPT-RT-8: stessa scena (array restituito da ductScenePaths, stessa identità)
// + stesso progetto → stesso esito. La firma sui percorsi intercetta le
// mutazioni sul posto dei punti; il progetto è trattato come immutabile
// (come già fa scenePathCache sopra).
const collisionCache = new WeakMap<
  DuctScenePath[],
  WeakMap<
    Project,
    { signature: string; result: Map<string, DuctCollision> }
  >
>();

function collisionSignature(paths: DuctScenePath[]): string {
  return paths
    .map((p) =>
      [
        p.id,
        p.entityId,
        p.floorId,
        p.terminalId ?? "",
        p.flexible ? 1 : 0,
        p.diameterMm,
        p.radiusM,
        p.duct?.shape ?? "",
        p.duct?.widthMm ?? "",
        p.duct?.heightMm ?? "",
        p.duct?.flexibleProductId ?? "",
        p.duct?.plenumId ?? "",
        p.points.map((pt) => `${pt.x},${pt.y},${pt.elevationM}`).join(";"),
      ].join("|"),
    )
    .join("\n");
}

export function findDuctCollisions(
  project: Project,
  paths: DuctScenePath[],
): Map<string, DuctCollision> {
  if (!paths.some((path) => path.flexible)) return new Map();
  const signature = collisionSignature(paths);
  let byProject = collisionCache.get(paths);
  const cached = byProject?.get(project);
  if (cached?.signature === signature) return copyOf(cached.result);
  const result = computeDuctCollisions(project, paths);
  if (!byProject) collisionCache.set(paths, (byProject = new WeakMap()));
  byProject.set(project, { signature, result });
  return copyOf(result);
}

/** La copia difensiva porta con sé le ovalizzazioni calcolate. */
function copyOf(result: Map<string, DuctCollision>) {
  const copy = new Map(result);
  squeezesByResult.set(copy, squeezesByResult.get(result) ?? new Map());
  return copy;
}

function computeDuctCollisions(
  project: Project,
  paths: DuctScenePath[],
): Map<string, DuctCollision> {
  if (!paths.some((path) => path.flexible)) return new Map();
  const squeezes = new Map<string, DuctSqueeze[]>();
  const result = new Map<string, DuctCollision>(),
    labels = new Map(deviceCodesFor(project));
  const floors = new Set(paths.map((p) => p.floorId));
  // Stanze per piano: prima ogni punto di ogni flessibile filtrava tutte le stanze.
  const roomsByFloor = new Map<string, Project["rooms"]>();
  const roomsOn = (floorId: string) => {
    let rooms = roomsByFloor.get(floorId);
    if (!rooms)
      roomsByFloor.set(
        floorId,
        (rooms = project.rooms.filter((r) => r.floorId === floorId)),
      );
    return rooms;
  };
  const volumes: Array<Body | CeilingSurface> = [
    ...bodies(project, floors, labels, true),
    ...[...floors].flatMap((floor) => ceilingSurfaces(project, floor)),
  ];
  const traces = paths.flatMap((path) => {
    const curve = path.flexible
      ? flexibleDuctCurve(
          path.points,
          path.diameterMm,
          path.duct?.flexibleProductId,
        )?.curve
      : null;
    if (path.points.length < 2 || path.radiusM <= 0) return [];
    const points = curve
      ? curve.getSpacedPoints(
          Math.min(
            4096,
            Math.max(
              2,
              Math.ceil(curve.getLength() / Math.min(0.025, path.radiusM / 2)),
            ),
          ),
        )
      : path.points.map((p) => new Vector3(p.x, p.elevationM, p.y));
    const lengths = [0];
    for (let i = 1; i < points.length; i++)
      lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    labels.set(path.id, `canale ${labels.get(path.entityId) ?? ""}`);
    return [
      {
        path,
        points,
        lengths,
        bounds: new Box3().setFromPoints(points).expandByScalar(path.radiusM),
      },
    ];
  });
  // Primo punto di impatto per corpo colpito: l'hint sul cavedio va calcolato
  // sul punto vero (pannello/soffitto), non sul primo corpo iterato a caso.
  const firstPointByBody = new Map<
    string,
    Map<string, DuctCollision["point"]>
  >();
  const hit = (
    path: DuctScenePath,
    id: string,
    point: Vector3,
    label: string,
  ) => {
    if (!path.flexible) return;
    const value = result.get(path.id) ?? {
      entityId: path.entityId,
      floorId: path.floorId,
      point: { x: point.x, y: point.z, elevationM: point.y },
      withIds: [],
      message: "",
    };
    if (!value.withIds.includes(id)) value.withIds.push(id);
    let byBody = firstPointByBody.get(path.id);
    if (!byBody) firstPointByBody.set(path.id, (byBody = new Map()));
    if (!byBody.has(id))
      byBody.set(id, { x: point.x, y: point.z, elevationM: point.y });
    labels.set(id, label);
    result.set(path.id, value);
  };
  for (const { path, points } of traces.filter(
    (t) => !t.path.flexible && t.path.duct?.shape === "rectangle",
  )) {
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1],
        end = points[i],
        direction = end.clone().sub(start),
        length = direction.length();
      if (length < 1e-8) continue;
      const rotation = new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        direction.normalize(),
      );
      const axes = [
        new Vector3(1, 0, 0),
        new Vector3(0, 1, 0),
        new Vector3(0, 0, 1),
      ].map((axis) => axis.applyQuaternion(rotation));
      const half = [
          (path.duct!.widthMm ?? 0) / 2000,
          length / 2,
          (path.duct!.heightMm ?? 0) / 2000,
        ],
        center = start.clone().lerp(end, 0.5);
      const corners = [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((y) =>
          [-1, 1].map((z) =>
            center
              .clone()
              .addScaledVector(axes[0], x * half[0])
              .addScaledVector(axes[1], y * half[1])
              .addScaledVector(axes[2], z * half[2]),
          ),
        ),
      );
      volumes.push({
        deviceId: path.id,
        floorId: path.floorId,
        roomId: "",
        cornersXY: [],
        minZ: Math.min(...corners.map((p) => p.y)),
        maxZ: Math.max(...corners.map((p) => p.y)),
        label: labels.get(path.id)!,
        bounds: new Box3().setFromPoints(corners),
        center,
        axes,
        half,
      });
    }
  }
  for (const { path, points, lengths, bounds } of traces.filter(
    (t) => t.path.flexible,
  )) {
    const radius = path.radiusM,
      // Contro gli ostacoli conta il semiasse minore: il tubo si ovalizza.
      tight = flexibleDuctSquashedRadiusM(
        path.diameterMm,
        path.duct?.flexibleProductId,
      ),
      squeeze = (p: Vector3, towards: Vector3, distance: number) => {
        const depth = Math.min(radius - distance, radius - tight);
        if (depth < 0.002) return;
        let list = squeezes.get(path.id);
        if (!list) squeezes.set(path.id, (list = []));
        list.push({
          x: p.x,
          y: p.y,
          z: p.z,
          nx: towards.x,
          ny: towards.y,
          nz: towards.z,
          depth,
        });
      },
      total = lengths.at(-1)!,
      startIds = new Set(path.startIds),
      endIds = new Set(path.endIds),
      // Due vettori riusati: la distanza copia i valori, il segmento non resta.
      a = new Vector3(),
      b = new Vector3();
    for (const body of volumes) {
      if (body.floorId !== path.floorId || !bounds.intersectsBox(body.bounds))
        continue;
      // Il flessibile di una bocchetta o di un plenum incassato attraversa la
      // trave solo nella zona del collare: a metà tratta il pannello è un
      // ostacolo come gli altri (la curva non deve morderne lo spigolo).
      const recessedAtStart =
        "recessedIds" in body &&
        body.recessedIds?.some((id) => startIds.has(id));
      const recessedAtEnd =
        "recessedIds" in body &&
        body.recessedIds?.some((id) => endIds.has(id));
      // Non dipendono dal segmento: si calcolano una volta per corpo.
      const onCeiling = body.deviceId.startsWith("ceiling:"),
        atStart = onCeiling || startIds.has(body.deviceId) || recessedAtStart,
        atEnd = onCeiling || endIds.has(body.deviceId) || recessedAtEnd,
        soften = endIds.has(body.deviceId);
      for (let i = 1; i < points.length; i++) {
        let lo = lengths[i - 1],
          hi = lengths[i];
        // Ignora soltanto il contatto del collare, mai il resto del corpo collegato.
        // Anche il controsoffitto: il collare poggia sulla sua quota, il tubo si stacca subito dopo.
        if (atStart) lo = Math.max(lo, radius + HOSE_COLLAR_CONTACT_M);
        if (atEnd) hi = Math.min(hi, total - radius - HOSE_COLLAR_CONTACT_M);
        if (hi <= lo) continue;
        const span = lengths[i] - lengths[i - 1];
        a.copy(points[i - 1]).lerp(
          points[i],
          span ? (lo - lengths[i - 1]) / span : 0,
        );
        b.copy(points[i - 1]).lerp(
          points[i],
          span ? (hi - lengths[i - 1]) / span : 1,
        );
        const hits = (r: number) =>
          "triangles" in body
            ? segmentHitsCeilingSurface(a, b, r, body)
            : segmentBodyDistance(a, b, body) <
              (r - 1e-5 - (soften ? SOFT_HOSE_CONTACT_M : 0)) ** 2;
        if (!hits(radius)) continue;
        if (hits(tight)) {
          hit(path, body.deviceId, a, body.label);
          break;
        }
        const { towards, distance } = towardsBody(a, body);
        squeeze(a, towards, distance);
      }
    }
    for (const point of points) {
      if (point.y < tight - 1e-5)
        hit(path, `floor:${path.floorId}`, point, "pavimento");
      else if (point.y < radius)
        squeeze(point, new Vector3(0, -1, 0), point.y);
      for (const room of roomsOn(path.floorId)) {
        if (!pointInPolygon({ x: point.x, y: point.z }, room.polygon)) continue;
        // Senza tetto inclinato la quota è quella della stanza: niente ricerca del muro di colmo.
        const roof = room.roof
          ? roofHeightAt(project, room, { x: point.x, y: point.z })
          : room.heightM;
        if (point.y + tight > roof + 1e-5)
          hit(path, `roof:${room.id}`, point, `soffitto ${room.name}`);
        else if (point.y + radius > roof)
          squeeze(point, new Vector3(0, 1, 0), roof - point.y);
      }
    }
  }
  for (let a = 0; a < traces.length; a++)
    for (let b = a + 1; b < traces.length; b++) {
      const first = traces[a],
        second = traces[b];
      if (
        (!first.path.flexible && first.path.duct?.shape === "rectangle") ||
        (!second.path.flexible && second.path.duct?.shape === "rectangle") ||
        (!first.path.flexible && !second.path.flexible) ||
        first.path.floorId !== second.path.floorId ||
        !first.bounds.intersectsBox(second.bounds)
      )
        continue;
      // I flessibili sono morbidi: si toccano e si schiacciano di 5 mm. Oltre,
      // le due superfici si compenetrano e il percorso è in collisione.
      const radius = first.path.radiusM + second.path.radiusM - 0.005 - 1e-5;
      let intersects = false;
      for (let i = 1; i < first.points.length && !intersects; i++)
        for (let j = 1; j < second.points.length; j++) {
          const p = first.points[i - 1],
            q = first.points[i],
            r = second.points[j - 1],
            s = second.points[j];
          if (
            Math.max(p.x, q.x) + radius < Math.min(r.x, s.x) ||
            Math.max(r.x, s.x) + radius < Math.min(p.x, q.x) ||
            Math.max(p.y, q.y) + radius < Math.min(r.y, s.y) ||
            Math.max(r.y, s.y) + radius < Math.min(p.y, q.y) ||
            Math.max(p.z, q.z) + radius < Math.min(r.z, s.z) ||
            Math.max(r.z, s.z) + radius < Math.min(p.z, q.z)
          )
            continue;
          if (segmentDistance(p, q, r, s) < radius ** 2) {
            hit(first.path, second.path.id, p, labels.get(second.path.id)!);
            hit(second.path, first.path.id, r, labels.get(first.path.id)!);
            intersects = true;
            break;
          }
        }
    }
  const portHint = (path: DuctScenePath, withIds: string[]) => {
    if (!path.flexible) return null;
    const needM = path.radiusM * 2;
    const forward = path.points.map(
      (p) => new Vector3(p.x, p.elevationM, p.y),
    );
    for (const [points, ids] of [
      [forward, path.startIds],
      [[...forward].reverse(), path.endIds],
    ] as const) {
      const found = collarClearance(
        points,
        needM,
        volumes.filter(
          (body) =>
            body.floorId === path.floorId && body.deviceId !== path.id,
        ),
        new Set(ids),
      );
      if (found) return clearanceHint(found, needM, path.diameterMm);
      for (const other of traces) {
        if (!other.path.flexible || !withIds.includes(other.path.id)) continue;
        const need = path.radiusM + other.path.radiusM - 0.005;
        const gap = Math.min(
          points[0].distanceTo(other.points[0]),
          points[0].distanceTo(other.points.at(-1)!),
        );
        if (gap < need)
          return `Due stacchi distano ${Math.round(gap * 100)} cm: per questi tubi ne servono ${Math.round(need * 100)}. Usa un plenum più largo o un diametro minore.`;
      }
    }
    return null;
  };
  const pathByEntity = new Map<string, DuctScenePath>();
  for (const path of paths)
    if (!pathByEntity.has(path.entityId)) pathByEntity.set(path.entityId, path);
  for (const value of result.values()) {
    // Più pannelli dello stesso muro hanno la stessa etichetta: si elencano una volta.
    const names = [
      ...new Set(value.withIds.map((id) => (labels.get(id) ?? id).trim())),
    ];
    // Tubo che tocca il controsoffitto: il percorso da solo non lo risolve.
    const path = pathByEntity.get(value.entityId);
    const tightRadiusM = path
      ? flexibleDuctSquashedRadiusM(
          path.diameterMm,
          path.duct?.flexibleProductId,
        )
      : 0;
    const hitIds = new Set(value.withIds);
    const room = project.rooms.find((r) => hitIds.has(`ceiling:${r.id}`));
    const clearance =
      path && room && room.ceilingHeightM !== null
        ? value.point.elevationM - tightRadiusM - room.ceilingHeightM
        : 0;
    const terminal = path?.terminalId
      ? project.airTerminals.find((t) => t.id === path.terminalId)
      : undefined;
    const plenum = path
      ? path.duct?.plenumId
        ? project.plenums.find((p) => p.id === path.duct!.plenumId)
        : terminal
          ? terminalPlenum(project, terminal)
          : null
      : null;
    // Nel cavedio di un finto pilastro il plenum non si alza: si allunga.
    const casing = plenum
      ? casingAt(project, plenum.floorId, plenum.position, plenum.elevationM)
      : undefined;
    const inCasing = !!casing;
    // Solo il pannello colpito (niente controsoffitto): la stanza è quella del
    // terminale servito dal cavedio, così l'avviso dice di quanto allargare
    // il finto pilastro invece del generico «sposta il percorso».
    const casingRoom =
      room ??
      project.rooms.find((r) => r.id === terminal?.roomId) ??
      project.rooms.find((r) => r.id === plenum?.roomId);
    // Punto d'impatto col pannello del cavedio (o col suo soffitto): senza,
    // l'hint millimetrico non ha un punto vero su cui calcolarlo.
    const casingHitPoint =
      path && casing && casingRoom
        ? [
            casing.id,
            `ceiling:${casingRoom.id}`,
            ...value.withIds.filter((id) => id.startsWith("ceiling:")),
          ]
            .map((id) => firstPointByBody.get(path.id)?.get(id))
            .find((candidate) => candidate !== undefined)
        : undefined;
    // Il deficit in millimetri: con due decimali «2.82 m, serve 2.82 m» sembra
    // un falso positivo e nasconde i pochi millimetri da recuperare.
    const deficit = Math.max(1, Math.round(-clearance * 1000));
    const hint =
      path && room && room.ceilingHeightM !== null && clearance < 0
        ? `Il flessibile (ingombro schiacciato ${Math.round(tightRadiusM * 2000)} mm) ha l'asse a ${value.point.elevationM.toFixed(3)} m ma il controsoffitto è a ${room.ceilingHeightM.toFixed(3)} m: mancano ${deficit} mm (asse minimo ${(room.ceilingHeightM + tightRadiusM).toFixed(3)} m). ${
            inCasing
              ? "Il tubo esce dal cavedio del finto pilastro: allunga il plenum nel cavedio o scegli un tubo più piccolo."
              : terminal?.mounting === "wall"
                ? "Scegli un tubo più piccolo o sposta il plenum."
                : "Alza il plenum o scegli un tubo più piccolo."
          }`
        : path &&
            casing &&
            casingRoom &&
            casingHitPoint &&
            casingRoom.ceilingHeightM !== null &&
            casingRoom.ceilingHeightM !== undefined
          ? (casingCeilingHint(
              project,
              casing,
              casingRoom,
              tightRadiusM,
              casingHitPoint,
              deviceCodesFor(project).get(casing.id) ?? "",
            ) ?? "Sposta il percorso.")
          : "Sposta il percorso.";
    // Uno stacco senza spazio davanti non lo risolve nessun percorso: viene
    // prima di ogni altro consiglio.
    const port = path ? portHint(path, value.withIds) : null;
    value.message = `Collisione con ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` e altri ${names.length - 3} elementi` : ""}. ${port ?? hint}`;
  }
  squeezesByResult.set(result, squeezes);
  return result;
}
