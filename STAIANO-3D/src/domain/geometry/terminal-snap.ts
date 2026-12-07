import type { Point, Project, Wall } from "@/schemas/project";
import { footprintCorners } from "./footprint";
import {
  add,
  distance,
  pointInPolygon,
  projection,
  scale,
  subtract,
  type SnapOptions,
} from "./primitives";
import {
  positionAlongRoomWall,
  positionWallTerminal,
  roomWallSpan,
} from "./placement";
import { ceilingFrontPose } from "./ceilings";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { isCasing, isHollowBeam } from "./pillars";

export function snapTerminalPose(
  project: Project,
  id: string,
  target: Point,
  options: SnapOptions,
  /** Solo questa struttura: una bocchetta creata dentro il finto pilastro si aggancia alla sua faccia. */
  onlyPillarId?: string,
) {
  const item = project.airTerminals.find((t) => t.id === id);
  if (!item) throw new Error("Bocchetta inesistente.");
  if (item.ceilingBandId) return ceilingFrontPose(project, item, target);
  const room =
    project.rooms.find(
      (r) => r.floorId === item.floorId && pointInPolygon(target, r.polygon),
    ) ?? project.rooms.find((r) => r.id === item.roomId)!;
  const free = {
    roomId: room.id,
    position: target,
    rotation: item.rotation,
    ceilingBandId: undefined,
    ceilingEdge: undefined,
    wallId: item.mounting === "wall" ? item.wallId : null,
    label: "Aggancio disattivato",
  };
  if (!options.enabled && item.mounting !== "wall") return free;
  const depth =
    (item.mounting === "ceiling" ? item.heightMm : (item.depthMm ?? 0)) / 1000;
  const wallCandidates = onlyPillarId
    ? []
    : project.walls
        .filter((w) => w.floorId === item.floorId)
        .flatMap((wall) =>
          project.rooms
            .filter((r) => r.wallIds.includes(wall.id))
            .flatMap((r) => {
              const span = roomWallSpan(r, wall);
              return span
                ? [
                    {
                      wall: wall as Wall | null,
                      room: r,
                      span,
                      nearest: projection(target, span.start, span.end),
                      name: "Parete",
                    },
                  ]
                : [];
            }),
        );
  // Travi e pilastri sono pareti a tutti e gli effetti: ogni faccia è un riferimento.
  // Giro orario, così la normale sinistra (usata per la posizione) esce dal volume.
  const structuralCandidates = (project.pillars ?? [])
    .filter(
      (p) =>
        p.floorId === item.floorId && (!onlyPillarId || p.id === onlyPillarId),
    )
    .flatMap((p) => {
      const c = footprintCorners(
        p.position,
        p.widthMm / 1000,
        p.depthMm / 1000,
        p.rotation,
      );
      return c.map((corner, i) => {
        const start = c[(i + 1) % c.length];
        return {
          wall: null as Wall | null,
          room,
          span: { start, end: corner, lengthM: distance(start, corner) },
          nearest: projection(target, start, corner),
          name: isHollowBeam(p)
            ? "Falsa trave"
            : p.kind === "beam"
              ? "Trave"
              : isCasing(p)
                ? "Finto pilastro"
                : "Pilastro",
        };
      });
    });
  const candidates = [...wallCandidates, ...structuralCandidates].sort(
    (a, b) => distance(target, a.nearest) - distance(target, b.nearest),
  );
  // A wall grille must stay on the room that holds the cursor: a wall shared
  // with the next room (or its thickness) would otherwise win on distance and
  // push the grille to the other side.
  const chosen =
    (item.mounting === "wall"
      ? candidates.find((c) => c.room.id === room.id)
      : undefined) ?? candidates[0];
  if (
    !chosen ||
    (item.mounting !== "wall" &&
      distance(target, chosen.nearest) >
        Math.max(options.toleranceM, depth / 2 + 0.05))
  ) {
    const position = options.grid
      ? {
          x: Math.round(target.x / options.stepM) * options.stepM,
          y: Math.round(target.y / options.stepM) * options.stepM,
        }
      : target;
    return { ...free, position, label: options.grid ? "Griglia" : "Libero" };
  }
  const { span, wall } = chosen;
  const tangent = scale(subtract(span.end, span.start), 1 / span.lengthM);
  const relative = subtract(target, span.start);
  let offset = relative.x * tangent.x + relative.y * tangent.y;
  const itemWidth = airTerminalFaceWidthMm(item);
  // A soffitto la rotazione è libera: con il corpo obliquo rispetto al muro
  // contano le proiezioni del rettangolo, non il solo lato lungo.
  const yaw =
    item.mounting === "ceiling"
      ? item.rotation - Math.atan2(tangent.y, tangent.x)
      : 0;
  const faceWidthM = itemWidth / 1000;
  const half =
    (faceWidthM * Math.abs(Math.cos(yaw)) + depth * Math.abs(Math.sin(yaw))) /
    2;
  const normalHalf =
    (faceWidthM * Math.abs(Math.sin(yaw)) + depth * Math.abs(Math.cos(yaw))) /
    2;
  const safeStart = half + 0.02,
    safeEnd = span.lengthM - half - 0.02;
  const reference: { offset: number; label: string }[] = [
    { offset: span.lengthM / 2, label: "Centro parete" },
    { offset: safeStart, label: "Angolo iniziale" },
    { offset: safeEnd, label: "Angolo finale" },
  ];
  for (const other of project.airTerminals.filter(
    (t) =>
      t.id !== id &&
      t.roomId === chosen.room.id &&
      !!wall &&
      t.wallId === wall.id,
  )) {
    const r = subtract(other.position, span.start);
    const along = r.x * tangent.x + r.y * tangent.y;
    reference.push(
      { offset: along, label: "Allineamento altra bocchetta" },
      {
        offset:
          along +
          (airTerminalFaceWidthMm(other) + itemWidth) / 2000 +
          options.stepM,
        label: "Distanza da altra bocchetta",
      },
      {
        offset:
          along -
          (airTerminalFaceWidthMm(other) + itemWidth) / 2000 -
          options.stepM,
        label: "Distanza da altra bocchetta",
      },
    );
  }
  let label = chosen.name;
  const snapped = reference
    .filter((v) => v.offset >= safeStart && v.offset <= safeEnd)
    .sort(
      (a, b) => Math.abs(a.offset - offset) - Math.abs(b.offset - offset),
    )[0];
  if (snapped && Math.abs(snapped.offset - offset) <= options.toleranceM) {
    offset = snapped.offset;
    label = snapped.label;
  } else if (options.grid) {
    offset = Math.round(offset / options.stepM) * options.stepM;
    label = "Distanza definita";
  }
  offset =
    safeStart <= safeEnd
      ? Math.max(safeStart, Math.min(safeEnd, offset))
      : span.lengthM / 2;
  const position = wall
    ? (item.mounting === "wall" ? positionWallTerminal : positionAlongRoomWall)(
        chosen.room,
        wall,
        offset,
        2 * normalHalf,
      )
    : add(
        add(span.start, scale(tangent, offset)),
        scale({ x: -tangent.y, y: tangent.x }, normalHalf + 0.02),
      );
  return {
    roomId: chosen.room.id,
    ceilingBandId: undefined,
    ceilingEdge: undefined,
    position,
    wallId: item.mounting === "wall" && wall ? wall.id : null,
    // A soffitto la rotazione è una scelta dell'operatore (e del suo plenum):
    // lo snap della posizione non deve rigirarla insieme agli stacchi.
    rotation:
      item.mounting === "ceiling"
        ? item.rotation
        : Math.atan2(tangent.y, tangent.x),
    label: `${wall ? "" : `${chosen.name} · `}${label} ·${Math.max(0, offset - half).toFixed(2)} m / ${Math.max(0, span.lengthM - offset - half).toFixed(2)} m dagli angoli`,
  };
}
