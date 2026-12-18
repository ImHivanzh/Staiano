import { Box3, Quaternion, Vector3 } from "three";
import type { Point, Project } from "@/schemas/project";
import {
  projectDeviceEnvelopes,
  type DeviceEnvelope,
} from "../geometry/device-envelope";
import { footprintCorners } from "../geometry/footprint";
import { drywallGeometries } from "../geometry/drywall";
import {
  beamCasingPanels,
  beamRecessedIds,
  casingPanelCenter,
  casingPanels,
  frontOpeningForCasing,
  isBeam,
  isHollowBeam,
  isPanelled,
  pillarNoun,
  pillarSpanM,
} from "../geometry/pillars";
import { projectOutdoorUnits } from "../hydronic/placement";
import {
  architecturalWallHeight,
  liningHeight,
  measuredOpenings,
  wallPanels,
} from "@/configurator/viewer3d/architecture-geometry";

export type Body = DeviceEnvelope & {
  /** Bocchette e plenum incassati nella trave: i loro flessibili possono attraversarla. */
  recessedIds?: string[];
  label: string;
  bounds: Box3;
  center: Vector3;
  axes: Vector3[];
  half: number[];
};

/** Ogni volume fisico che un flessibile non deve attraversare, per piano. */
export function bodies(
  project: Project,
  floors: Set<string>,
  labels: Map<string, string>,
  /** Fra due stanze il vuoto sopra il controsoffitto è unico: i muri divisori si fermano alla sua quota. */
  voidPartitions = false,
): Body[] {
  const result: Body[] = [];
  // Stanze e aperture per piano/muro: muri e pannelli le riusano invece di rifiltrare il progetto.
  const roomsByFloor = new Map<string, Project["rooms"]>();
  const roomsOn = (floorId: string) => {
    let rooms = roomsByFloor.get(floorId);
    if (!rooms)
      roomsByFloor.set(
        floorId,
        (rooms = project.rooms.filter((room) => room.floorId === floorId)),
      );
    return rooms;
  };
  const openingsByWall = new Map<string, Project["openings"]>();
  for (const opening of project.openings) {
    const list = openingsByWall.get(opening.wallId);
    if (list) list.push(opening);
    else openingsByWall.set(opening.wallId, [opening]);
  }
  // Codici originali: `add` riscrive le etichette e il prefisso si accumulerebbe a ogni pannello.
  const codes = new Map(labels);
  const add = (
    id: string,
    floorId: string,
    polygon: Point[],
    minZ: number,
    maxZ: number,
    label: string,
  ) => {
    if (!floors.has(floorId) || maxZ <= minZ || polygon.length !== 4) return;
    labels.set(id, label);
    result.push({
      deviceId: id,
      floorId,
      roomId: "",
      cornersXY: polygon,
      minZ,
      maxZ,
      label,
      center: new Vector3(
        (polygon[0].x + polygon[2].x) / 2,
        (minZ + maxZ) / 2,
        (polygon[0].y + polygon[2].y) / 2,
      ),
      axes: [
        new Vector3(
          polygon[1].x - polygon[0].x,
          0,
          polygon[1].y - polygon[0].y,
        ).normalize(),
        new Vector3(0, 1, 0),
        new Vector3(
          polygon[3].x - polygon[0].x,
          0,
          polygon[3].y - polygon[0].y,
        ).normalize(),
      ],
      half: [
        Math.hypot(polygon[1].x - polygon[0].x, polygon[1].y - polygon[0].y) /
          2,
        (maxZ - minZ) / 2,
        Math.hypot(polygon[3].x - polygon[0].x, polygon[3].y - polygon[0].y) /
          2,
      ],
      bounds: new Box3().setFromPoints(
        polygon.flatMap((p) => [
          new Vector3(p.x, minZ, p.y),
          new Vector3(p.x, maxZ, p.y),
        ]),
      ),
    });
  };
  for (const e of projectDeviceEnvelopes(project))
    add(
      e.deviceId,
      e.floorId,
      e.cornersXY,
      e.minZ,
      e.maxZ,
      `apparecchio ${labels.get(e.deviceId) ?? e.deviceId}`,
    );
  for (const system of project.hvacSystems.filter(
    (s) => s.type === "ducted" && !s.fanCoilId,
  ))
    for (const unit of system.indoorUnits) {
      const room = project.rooms.find((r) => r.id === unit.roomId);
      if (!room) continue;
      const center = room.heightM - unit.heightMm / 2000 - 0.05;
      add(
        unit.id,
        unit.floorId,
        footprintCorners(
          unit.position,
          unit.widthMm / 1000,
          unit.depthMm / 1000,
          unit.rotation,
        ),
        center - unit.heightMm / 2000,
        center + unit.heightMm / 2000,
        `macchina ${labels.get(unit.id) ?? unit.productId}`,
      );
    }
  for (const unit of projectOutdoorUnits(project))
    add(
      unit.id,
      unit.floorId,
      footprintCorners(
        unit.position,
        unit.widthMm / 1000,
        unit.depthMm / 1000,
        unit.rotation,
      ),
      unit.elevationM - unit.heightMm / 2000,
      unit.elevationM + unit.heightMm / 2000,
      `unità esterna ${labels.get(unit.id) ?? ""}`,
    );
  // Solo i plenum salvati hanno un corpo fisico: quelli proposti (macchina o
  // catalogo della bocchetta) non vengono disegnati e quindi non possono
  // nemmeno essere attraversati.
  for (const p of project.plenums)
    add(
      p.id,
      p.floorId,
      footprintCorners(
        p.position,
        p.widthMm / 1000,
        p.depthMm / 1000,
        p.rotation,
      ),
      (p.elevationM ?? 2) - p.heightMm / 2000,
      (p.elevationM ?? 2) + p.heightMm / 2000,
      `plenum ${labels.get(p.id) ?? ""}`,
    );
  for (const p of project.pillars ?? []) {
    const [low, high] = pillarSpanM(project, p);
    const label = `${pillarNoun(p)} ${labels.get(p.id) ?? ""}`;
    const full = () =>
      add(
        p.id,
        p.floorId,
        footprintCorners(
          p.position,
          p.widthMm / 1000,
          p.depthMm / 1000,
          p.rotation,
        ),
        low,
        high,
        label,
      );
    const before = result.length;
    if (isPanelled(p)) {
      // Elemento cavo: soltanto i pannelli sono ostacolo, il centro resta libero.
      const opening = frontOpeningForCasing(project, p);
      const panels = isHollowBeam(p)
        ? beamCasingPanels(
            p,
            low,
            high,
            (project.pillars ?? []).filter(
              (peer) => peer.chainId && peer.chainId === p.chainId,
            ),
            opening,
          )
        : casingPanels(p, project.walls, opening);
      if (panels.length) {
        for (const panel of panels)
          add(
            p.id,
            p.floorId,
            footprintCorners(
              casingPanelCenter(p, panel),
              panel.widthM,
              panel.depthM,
              p.rotation + (panel.rotation ?? 0),
            ),
            panel.lowM ?? low,
            panel.highM ?? high,
            label,
          );
        // Bocchette e plenum serviti dall'interno dell'elemento cavo (falsa
        // trave o finto pilastro): il flessibile può attraversare i pannelli
        // solo per raggiungerli.
        const recessed = beamRecessedIds(project, p);
        if (recessed.length)
          for (let index = before; index < result.length; index++)
            result[index].recessedIds = recessed;
      } else full();
    } else {
      full();
      if (result.length > before && isBeam(p))
        result[before].recessedIds = beamRecessedIds(project, p);
    }
  }
  // Stanze che costeggiano il muro intorno a un punto (il muro sta nello spazio fra i loro poligoni).
  const roomsNear = (wall: Project["walls"][number], mid: Point) =>
    roomsOn(wall.floorId).filter((room) =>
      room.polygon.some((a, i) => {
        const b = room.polygon[(i + 1) % room.polygon.length];
        const dx = b.x - a.x,
          dy = b.y - a.y,
          length2 = dx * dx + dy * dy;
        const t = length2
          ? Math.max(
              0,
              Math.min(1, ((mid.x - a.x) * dx + (mid.y - a.y) * dy) / length2),
            )
          : 0;
        return (
          Math.hypot(a.x + dx * t - mid.x, a.y + dy * t - mid.y) <
          wall.thickness / 2 + 0.15
        );
      }),
    );
  // I muri non hanno codice: li nomina la stanza che li costeggia.
  const wallRooms = (wall: Project["walls"][number]) => {
    const names = roomsNear(wall, {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    }).map((room) => room.name);
    return names.length ? `di ${names.join("/")}` : "";
  };
  const wallBody = (
    wall: Project["walls"][number],
    openings = openingsByWall.get(wall.id) ?? [],
  ) => {
    const dx = wall.end.x - wall.start.x,
      dy = wall.end.y - wall.start.y,
      length = Math.hypot(dx, dy);
    if (!length) return;
    const rooms = roomsOn(wall.floorId);
    const height = architecturalWallHeight(
      wall,
      rooms,
      project.projectSettings.defaultHeightM,
    );
    for (const panel of wallPanels(
      length,
      height,
      measuredOpenings(wall, openings, height),
    )) {
      const along = (panel.left + panel.right) / 2;
      // Fra due stanze il vuoto sopra il controsoffitto è unico: il muro divisorio si ferma alla quota del controsoffitto.
      const ceilings = roomsNear(wall, {
        x: wall.start.x + (dx * along) / length,
        y: wall.start.y + (dy * along) / length,
      });
      const falseCeilings = ceilings
        .map((room) => room.ceilingHeightM)
        .filter(
          (value): value is number => value !== null && value !== undefined,
        );
      const top =
        voidPartitions &&
        wall.drillable !== false &&
        ceilings.length >= 2 &&
        falseCeilings.length
          ? Math.min(panel.top, ...falseCeilings)
          : panel.top;
      add(
        wall.id,
        wall.floorId,
        footprintCorners(
          {
            x: wall.start.x + (dx * along) / length,
            y: wall.start.y + (dy * along) / length,
          },
          panel.right - panel.left,
          wall.thickness,
          Math.atan2(dy, dx),
        ),
        panel.bottom,
        top,
        `parete ${codes.get(wall.id) || wallRooms(wall)}`,
      );
    }
  };
  for (const wall of project.walls.filter((w) => floors.has(w.floorId))) {
    const cavities = drywallGeometries(project, wall);
    if (!cavities.length) {
      wallBody(wall);
      continue;
    }
    // L'intercapedine è vuota: verificare soltanto le due pelli e le chiusure.
    const dx = wall.end.x - wall.start.x,
      dy = wall.end.y - wall.start.y,
      length = Math.hypot(dx, dy);
    for (const [index, cavity] of cavities.entries()) {
      const faces =
        index === 0
          ? ([
              [cavity.front, 0.0125],
              [cavity.back, wall.thickness],
            ] as const)
          : ([[cavity.front, 0.0125]] as const);
      for (const [face, thickness] of faces) {
        const forward =
          (face.end.x - face.start.x) * dx + (face.end.y - face.start.y) * dy >=
          0;
        const start = forward ? face.start : face.end,
          end = forward ? face.end : face.start;
        const copy = {
          ...wall,
          thickness,
          height:
            thickness === wall.thickness
              ? wall.height
              : liningHeight(
                  wall,
                  roomsOn(wall.floorId),
                  cavity.roomId,
                  project.projectSettings.defaultHeightM,
                ),
          start: {
            x: start.x - (cavity.normal.x * thickness) / 2,
            y: start.y - (cavity.normal.y * thickness) / 2,
          },
          end: {
            x: end.x - (cavity.normal.x * thickness) / 2,
            y: end.y - (cavity.normal.y * thickness) / 2,
          },
        };
        const shift =
          ((copy.start.x - wall.start.x) * dx +
            (copy.start.y - wall.start.y) * dy) /
          length;
        wallBody(
          copy,
          (openingsByWall.get(wall.id) ?? []).map((o) => ({
            ...o,
            offsetM: o.offsetM - shift,
          })),
        );
      }
      for (const end of ["start", "end"] as const)
        if (!cavity[end === "start" ? "joinedStart" : "joinedEnd"])
          wallBody(
            {
              ...wall,
              thickness: 0.0125,
              height: liningHeight(
                wall,
                roomsOn(wall.floorId),
                cavity.roomId,
                project.projectSettings.defaultHeightM,
              ),
              start: cavity.back[end],
              end: cavity.front[end],
            },
            [],
          );
    }
  }
  return result;
}

/**
 * Corpo orientato di un tratto rettilineo di canale rigido. I flessibili
 * automatici lo trattano come ostacolo esattamente come fa il controllo
 * collisioni, invece di attraversarlo.
 */
export function routeSegmentBody(
  id: string,
  floorId: string,
  label: string,
  start: Vector3,
  end: Vector3,
  widthM: number,
  heightM: number,
): Body | null {
  const direction = end.clone().sub(start),
    length = direction.length();
  if (length < 1e-8 || widthM <= 0 || heightM <= 0) return null;
  const rotation = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    direction.clone().normalize(),
  );
  const axes = [
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
  ].map((axis) => axis.applyQuaternion(rotation));
  const half = [widthM / 2, length / 2, heightM / 2],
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
  return {
    deviceId: id,
    floorId,
    roomId: "",
    cornersXY: [],
    minZ: Math.min(...corners.map((p) => p.y)),
    maxZ: Math.max(...corners.map((p) => p.y)),
    label,
    bounds: new Box3().setFromPoints(corners),
    center,
    axes,
    half,
  };
}

/** Il flessibile è morbido: contro la parete della bocchetta può schiacciarsi di questo tanto (pannello in cartongesso da 12,5 mm). */
export const SOFT_HOSE_CONTACT_M = 0.015;

/**
 * Zona di raccordo al collare: lì il pannello (o il controsoffitto) è forato per
 * far passare il tubo e la curva che entra nel plenum. Il collare è 60 mm, il
 * tubo esce dritto per un lead di 100-400 mm: il controsoffitto tagliato intorno
 * al plenum va ignorato per tutto il raccordo, ma non oltre.
 */
export const HOSE_COLLAR_CONTACT_M = 0.25;

/** Exact segment-to-box distance: minimise each quadratic interval between face crossings. */
export function segmentBodyDistance(a: Vector3, b: Vector3, body: Body) {
  const { half, axes, center } = body;
  // Assi × (punto − centro) senza allocare un vettore per asse e per estremo.
  const ax = a.x - center.x,
    ay = a.y - center.y,
    az = a.z - center.z,
    bx = b.x - center.x,
    by = b.y - center.y,
    bz = b.z - center.z,
    start = [
      axes[0].x * ax + axes[0].y * ay + axes[0].z * az,
      axes[1].x * ax + axes[1].y * ay + axes[1].z * az,
      axes[2].x * ax + axes[2].y * ay + axes[2].z * az,
    ],
    end = [
      axes[0].x * bx + axes[0].y * by + axes[0].z * bz,
      axes[1].x * bx + axes[1].y * by + axes[1].z * bz,
      axes[2].x * bx + axes[2].y * by + axes[2].z * bz,
    ],
    d = [end[0] - start[0], end[1] - start[1], end[2] - start[2]],
    cuts = [0, 1];
  for (let i = 0; i < 3; i++)
    if (Math.abs(d[i]) > 1e-12)
      for (const face of [-half[i], half[i]]) {
        const t = (face - start[i]) / d[i];
        if (t > 0 && t < 1) cuts.push(t);
      }
  cuts.sort((a, b) => a - b);
  const distance = (t: number) => {
    const v0 = start[0] + d[0] * t,
      v1 = start[1] + d[1] * t,
      v2 = start[2] + d[2] * t;
    return (
      Math.max(0, Math.abs(v0) - half[0]) ** 2 +
      Math.max(0, Math.abs(v1) - half[1]) ** 2 +
      Math.max(0, Math.abs(v2) - half[2]) ** 2
    );
  };
  let best = Infinity;
  for (let j = 1; j < cuts.length; j++) {
    const lo = cuts[j - 1],
      hi = cuts[j],
      mid = (lo + hi) / 2;
    let aa = 0,
      bb = 0;
    for (let i = 0; i < 3; i++) {
      const value = start[i] + d[i] * mid;
      if (Math.abs(value) <= half[i]) continue;
      aa += d[i] ** 2;
      bb += d[i] * (start[i] - Math.sign(value) * half[i]);
    }
    best = Math.min(
      best,
      distance(lo),
      distance(hi),
      distance(aa ? Math.max(lo, Math.min(hi, -bb / aa)) : mid),
    );
  }
  return best;
}

export { segmentDistance } from "../geometry/segment-distance";
